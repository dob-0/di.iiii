// An app update lays its di into versions/.app-<version>. Here it takes its place by di's own update steps: never back
// to an older one than the person has, and with a copy of the work first when the new one changes how work is stored.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const packedAt = (dir) => Date.parse(JSON.parse(fs.readFileSync(path.join(dir, 'release.json'), 'utf8')).packedAt) || 0

const sizeOf = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .reduce((sum, f) => sum + (f.isFile() ? fs.statSync(path.join(f.parentPath, f.name)).size : 0), 0)

/** A copy of the work is called "half-…" until it is whole. One that was cut off goes at the next start, never a whole one. */
const clearHalf = (home) => {
    const copies = path.join(home, 'snapshots')
    for (const name of fs.existsSync(copies) ? fs.readdirSync(copies) : []) if (name.startsWith('half-')) fs.rmSync(path.join(copies, name), { recursive: true })
}

const copyWork = async (di, home, label) => {
    const [needs, { bavail, bsize }] = [sizeOf(path.join(home, 'data')) + 200 * 2 ** 20, fs.statfsSync(home)]
    const gb = (n) => `${(n / 1e9).toFixed(1)} GB`
    if (bavail * bsize < needs) throw new Error(`a copy of your work needs ${gb(needs)}, and ${gb(bavail * bsize)} are free`)
    try {
        const half = await di.snapshotData({ home, label: `half-${label}` })
        if (half) fs.renameSync(half, path.join(path.dirname(half), path.basename(half).slice('half-'.length)))
    } catch (e) { clearHalf(home); throw e }
}

/** Answers the version that is dealt with, in place or left out for good. */
export const takeBrought = async (home) => {
    clearHalf(home)
    const versions = path.join(home, 'versions')
    const name = fs.readdirSync(versions).find((n) => n.startsWith('.app-') && !n.endsWith('.partial'))
    if (!name) return null
    const [brought, version] = [path.join(versions, name), name.slice('.app-'.length)]
    const its = (file) => import(pathToFileURL(path.join(brought, 'cli', file)).href)
    const di = await its('install.mjs')
    const now = (await its('state.mjs')).currentVersionDir(home)
    const [stored, reads] = [di.dataSchemaVersion(home), di.buildSchemaVersion(brought)]
    if (now && (packedAt(brought) <= packedAt(now) || (stored !== null && reads !== null && reads < stored))) {
        fs.rmSync(brought, { recursive: true })
        console.log(`[iiii] di ${path.basename(now)} stays: the app's own ${version} is not newer`)
        return version
    }
    if (now && stored !== null && reads > stored) await copyWork(di, home, `before-${version}`)
    await di.activate({ home, partialDir: brought, finalDir: path.join(versions, version), version, mode: 'node' })
    await di.pruneVersions({ home, keep: [version, now && path.basename(now)].filter(Boolean) })
    console.log(`[iiii] di ${version} is in`)
    return version
}
