// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { sweepStaleWorkDirs } = require('./staleWorkDirs')

const DAY_MS = 24 * 60 * 60 * 1000
// A folder's ctime cannot be set back, so the tests move the clock on instead.
const inDays = (days) => ({ now: Date.now() + days * DAY_MS })

describe('sweepStaleWorkDirs', () => {
    let dir
    beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dii-work-dirs-')) })
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

    const make = (name) => {
        const full = path.join(dir, name)
        fs.mkdirSync(full)
        fs.writeFileSync(path.join(full, 'space.diiii'), 'a whole space')
        return name
    }

    it('removes the copies a save, an open or a proposal left more than a day ago', async () => {
        const old = [make('di-bundle-aB3xY9'), make('space-bundle-0Zk4Lm'), make('di-proposal-Qq1Ww2')]
        expect(await sweepStaleWorkDirs(dir, inDays(0.9))).toEqual([])
        expect((await sweepStaleWorkDirs(dir, inDays(1.1))).sort()).toEqual(old.sort())
        expect(fs.readdirSync(dir)).toEqual([])
    })

    it('keeps the folder of an old file that is being opened right now', async () => {
        // What space-bundle.mjs and contentProposals.js do: unpack into a fresh
        // folder. The folder inside the file was last touched five days ago.
        const saved = path.join(dir, 'saved')
        fs.mkdirSync(saved)
        fs.writeFileSync(path.join(saved, 'manifest.json'), '{}')
        const then = new Date(Date.now() - 5 * DAY_MS)
        fs.utimesSync(saved, then, then)
        execFileSync('tar', ['-czf', 'space.tar.gz', '-C', 'saved', '.'], { cwd: dir })
        const opening = path.join(dir, 'space-bundle-Now123')
        fs.mkdirSync(opening)
        execFileSync('tar', ['-xzf', 'space.tar.gz', '-C', 'space-bundle-Now123'], { cwd: dir })
        // bsdtar leaves the folder's own time alone; GNU tar does not. Both must be safe.
        fs.utimesSync(opening, then, then)

        expect(await sweepStaleWorkDirs(dir)).toEqual([])
        expect(fs.readdirSync(opening)).toEqual(['manifest.json'])
        expect(await sweepStaleWorkDirs(dir, inDays(2))).toEqual(['space-bundle-Now123'])
    })

    it('keeps everything it did not make', async () => {
        const kept = [
            make('di-bundle-notes'),
            make('di-bundle-aB3xY9-kept'),
            make('someone-elses-folder')
        ]
        const file = path.join(dir, 'di-bundle-aFile1')
        fs.writeFileSync(file, 'a file, not a folder')
        expect(await sweepStaleWorkDirs(dir, inDays(30))).toEqual([])
        expect(fs.readdirSync(dir).sort()).toEqual([...kept, 'di-bundle-aFile1'].sort())
    })

    it('does not follow a link wearing the name', async () => {
        const target = path.join(dir, make('someone-elses-folder'))
        fs.symlinkSync(target, path.join(dir, 'di-bundle-aLink1'))
        expect(await sweepStaleWorkDirs(dir, inDays(30))).toEqual([])
        expect(fs.existsSync(path.join(target, 'space.diiii'))).toBe(true)
    })

    it('a missing folder is not an error', async () => {
        expect(await sweepStaleWorkDirs(path.join(dir, 'not-there'))).toEqual([])
    })
})
