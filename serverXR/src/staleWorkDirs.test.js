// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { sweepStaleWorkDirs } = require('./staleWorkDirs')

const DAY_MS = 24 * 60 * 60 * 1000

describe('sweepStaleWorkDirs', () => {
    let dir
    beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dii-work-dirs-')) })
    afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

    const make = (name, ageMs = 0) => {
        const full = path.join(dir, name)
        fs.mkdirSync(full)
        fs.writeFileSync(path.join(full, 'space.diiii'), 'a whole space')
        const at = new Date(Date.now() - ageMs)
        fs.utimesSync(full, at, at)
        return name
    }

    it('removes the copies a save, an open or a proposal left more than a day ago', async () => {
        const old = [make('di-bundle-aB3xY9', 2 * DAY_MS), make('space-bundle-0Zk4Lm', 2 * DAY_MS), make('di-proposal-Qq1Ww2', 2 * DAY_MS)]
        expect((await sweepStaleWorkDirs(dir)).sort()).toEqual(old.sort())
        expect(fs.readdirSync(dir)).toEqual([])
    })

    it('keeps one that may still be in use, and everything it did not make', async () => {
        const kept = [
            make('di-bundle-Fresh1', DAY_MS / 2),
            make('di-bundle-notes', 2 * DAY_MS),
            make('di-bundle-aB3xY9-kept', 2 * DAY_MS),
            make('someone-elses-folder', 2 * DAY_MS)
        ]
        const file = path.join(dir, 'di-bundle-aFile1')
        fs.writeFileSync(file, 'a file, not a folder')
        fs.utimesSync(file, new Date(0), new Date(0))
        expect(await sweepStaleWorkDirs(dir)).toEqual([])
        expect(fs.readdirSync(dir).sort()).toEqual([...kept, 'di-bundle-aFile1'].sort())
    })

    it('does not follow a link wearing the name', async () => {
        const target = path.join(dir, make('someone-elses-folder', 2 * DAY_MS))
        fs.symlinkSync(target, path.join(dir, 'di-bundle-aLink1'))
        expect(await sweepStaleWorkDirs(dir, { now: Date.now() + 30 * DAY_MS })).toEqual([])
        expect(fs.existsSync(path.join(target, 'space.diiii'))).toBe(true)
    })

    it('a missing folder is not an error', async () => {
        expect(await sweepStaleWorkDirs(path.join(dir, 'not-there'))).toEqual([])
    })
})
