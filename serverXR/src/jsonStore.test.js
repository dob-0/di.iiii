import { describe, expect, it, afterEach, vi } from 'vitest'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { readJson, replaceFile, writeJson } from './jsonStore.js'

const tmpDirs = []
async function makeTmpDir() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'jsonstore-test-'))
  tmpDirs.push(dir)
  return dir
}

afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(tmpDirs.splice(0).map((dir) => fsp.rm(dir, { recursive: true, force: true })))
})

describe('readJson corruption recovery', () => {
  // Regression: recovering malformed JSON used to overwrite the original file
  // with the truncated recovery result, with no backup and no log — any
  // content after the corruption point was permanently and silently lost.
  it('backs up the original bytes before overwriting a recovered file', async () => {
    const dir = await makeTmpDir()
    const filePath = path.join(dir, 'scene.json')
    const corrupted = '{"objects":[{"id":"a"}]}\ngarbage-tail-that-breaks-parsing'
    await fsp.writeFile(filePath, corrupted, 'utf8')

    const recovered = await readJson(filePath, null)
    expect(recovered).toEqual({ objects: [{ id: 'a' }] })

    const dirEntries = await fsp.readdir(dir)
    const backupName = dirEntries.find((name) => name.includes('.corrupt-') && name.endsWith('.bak'))
    expect(backupName).toBeTruthy()
    const backedUp = await fsp.readFile(path.join(dir, backupName), 'utf8')
    expect(backedUp).toBe(corrupted)

    const onDisk = JSON.parse(await fsp.readFile(filePath, 'utf8'))
    expect(onDisk).toEqual({ objects: [{ id: 'a' }] })
  })
})

describe('writeJson', () => {
  it('writes the file and leaves no temp file', async () => {
    const dir = await makeTmpDir()
    const filePath = path.join(dir, 'a.json')
    await writeJson(filePath, { n: 1 })
    expect(JSON.parse(await fsp.readFile(filePath, 'utf8'))).toEqual({ n: 1 })
    expect((await fsp.readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  // A write that fails half-way (ENOSPC) must leave the old file whole AND not leave its half-written temp file
  // lying next to it — before this, the temp file stayed, and a full disk got fuller.
  it('a failed write keeps the old file whole and removes its temp file', async () => {
    const dir = await makeTmpDir()
    const filePath = path.join(dir, 'b.json')
    await writeJson(filePath, { keep: 'me' })

    const realWriteFile = fsp.writeFile
    vi.spyOn(fsp, 'writeFile').mockImplementation(async (target, data, options) => {
      await realWriteFile(target, String(data).slice(0, 4), options)
      throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' })
    })
    await expect(writeJson(filePath, { replace: 'with something much longer' })).rejects.toThrow(/ENOSPC/)
    vi.restoreAllMocks()

    expect(JSON.parse(await fsp.readFile(filePath, 'utf8'))).toEqual({ keep: 'me' })
    expect((await fsp.readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })
})

// Regression (2026-12-11, the studio desk on Windows): the last step of a save
// replaces document.json, and Windows refuses that while any other handle is
// open on the file (a GET of the same project, a virus scanner). One refusal
// made the save a 500; the desk retried 4 s later and the wall stood still.
describe('replaceFile', () => {
  const refusal = (code) => Object.assign(new Error(code), { code })

  it('asks again while the file is held open, then puts the new one in place', async () => {
    let calls = 0
    const rename = vi.fn(async () => { calls += 1; if (calls <= 3) throw refusal(['EPERM', 'EACCES', 'EBUSY'][calls - 1]) })
    expect(await replaceFile('a', 'b', { rename, platform: 'win32', waits: [0, 0, 0, 0] })).toBe(3)
    expect(rename).toHaveBeenCalledTimes(4)
  })

  it('throws a refusal that does not go away, and any other error at once', async () => {
    const stuck = vi.fn(async () => { throw refusal('EPERM') })
    await expect(replaceFile('a', 'b', { rename: stuck, platform: 'win32', waits: [0, 0] })).rejects.toThrow('EPERM')
    expect(stuck).toHaveBeenCalledTimes(3)
    const full = vi.fn(async () => { throw refusal('ENOSPC') })
    await expect(replaceFile('a', 'b', { rename: full, platform: 'win32', waits: [0, 0] })).rejects.toThrow('ENOSPC')
    expect(full).toHaveBeenCalledTimes(1)
  })

  it('changes nothing off Windows, where rename(2) does not mind a reader', async () => {
    const rename = vi.fn(async () => { throw refusal('EPERM') })
    await expect(replaceFile('a', 'b', { rename, platform: 'linux', waits: [0] })).rejects.toThrow('EPERM')
    expect(rename).toHaveBeenCalledTimes(1)
  })

  it('lands every write while another reader keeps opening the file', async () => {
    const dir = await makeTmpDir()
    const filePath = path.join(dir, 'document.json')
    await writeJson(filePath, { n: -1 })
    let stop = false
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    // A page, an engine or a virus scanner: holds the file a moment, then lets go.
    const reader = (async () => {
      while (!stop) {
        const handle = await fsp.open(filePath, 'r').catch(() => null)
        await pause(6)
        await handle?.close()
        await pause(6)
      }
    })()
    for (let n = 0; n < 40; n += 1) await writeJson(filePath, { n })
    stop = true
    await reader
    expect(await readJson(filePath)).toEqual({ n: 39 })
    expect((await fsp.readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })
})
