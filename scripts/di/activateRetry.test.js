// The last step of an update on Windows (2026-12-25): the new version could not be renamed into place because the trial server
// was told to end and not waited for. Two things are held here: the trial is over when smokeTest() answers, and the rename
// asks again when something still holds the folder.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { activate, smokeTest } from './install.mjs'
import { versionLayout } from './paths.mjs'

let home
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'di-activate-')) })
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(home, { recursive: true, force: true }) })

const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const held = (code) => Object.assign(new Error(`${code}: operation not permitted, rename`), { code })

const staged = () => {
    const partialDir = path.join(home, 'versions', '2.0.0.partial')
    fs.mkdirSync(partialDir, { recursive: true })
    fs.writeFileSync(path.join(partialDir, 'marker.txt'), 'new')
    return { partialDir, finalDir: path.join(home, 'versions', '2.0.0') }
}

describe('the trial server', () => {
    it('is gone when the trial answers, so nothing holds the new folder any more', async () => {
        const versionDir = path.join(home, 'versions', '2.0.0.partial')
        const layout = versionLayout(versionDir)
        const dataRoot = path.join(home, 'copy')
        fs.mkdirSync(path.dirname(layout.serverEntry), { recursive: true })
        fs.mkdirSync(dataRoot, { recursive: true })
        fs.writeFileSync(layout.serverEntry, `
            require('fs').writeFileSync(require('path').join(process.env.DATA_ROOT, 'pid'), String(process.pid))
            require('http').createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end('{"ok":true,"status":"ok"}') })
                .listen(Number(process.env.PORT), process.env.HOST)
        `)
        const healthy = await smokeTest({ home, versionDir, nodeBinary: process.execPath, dataRoot })
        const pid = Number(fs.readFileSync(path.join(dataRoot, 'pid'), 'utf8'))
        expect({ healthy, pid: pid > 0, stillRuns: alive(pid) }).toEqual({ healthy: true, pid: true, stillRuns: false })
    }, 40000)
})

describe('putting the new version into place', () => {
    it('asks again while something holds the folder, longer than one file write would', async () => {
        const { partialDir, finalDir } = staged()
        const real = fsp.rename.bind(fsp)
        let refused = 0
        vi.spyOn(fsp, 'rename').mockImplementation(async (from, to) => {
            if (to === finalDir && refused < 9) { refused += 1; throw held(refused % 2 ? 'EPERM' : 'EBUSY') }
            return real(from, to)
        })
        await activate({ home, partialDir, finalDir, version: '2.0.0', mode: 'node' })
        expect(refused).toBe(9)
        expect(fs.readFileSync(path.join(home, 'current', 'marker.txt'), 'utf8')).toBe('new')
        expect(fs.existsSync(partialDir)).toBe(false)
    }, 20000)

    it('does not wait on a fault that waiting cannot heal', async () => {
        const { partialDir, finalDir } = staged()
        const spy = vi.spyOn(fsp, 'rename').mockRejectedValue(held('ENOSPC'))
        await expect(activate({ home, partialDir, finalDir, version: '2.0.0', mode: 'node' })).rejects.toThrow('ENOSPC')
        expect(spy).toHaveBeenCalledTimes(1)
    })
})
