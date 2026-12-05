// This repo is public, so spaces/ holds only PUBLIC spaces.
//
// Three folders sat here whose spaces were private on every tier (a client's camp,
// a kids' room, someone else's photographs): the space's own door said "private"
// while the public repo printed its pages, credits and survey data to anyone.
// A layer and a door that disagree is a leak. A private space's snapshot lives in
// the studio's private layer, never here.
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))

// Folders without a declaration here, each with the reason it is public.
export const PUBLIC_WITHOUT_DECLARATION = {
    'platform-recordar': 'public on every tier; declared in its own repo (see README.md)',
    n000: 'a test scene with no private words; no space of this id on any tier'
}

export const spaceFolders = (dir = HERE) => fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name)

export const declaredPublic = (dir, id) => {
    const file = path.join(dir, id, 'di-space.space.json')
    if (!fs.existsSync(file)) return null
    return JSON.parse(fs.readFileSync(file, 'utf8')).isPublic === true
}

/** Every folder that is not a declared public space; empty means the folder is clean. */
export const notPublic = (dir = HERE) => spaceFolders(dir).filter((id) => {
    const pub = declaredPublic(dir, id)
    if (pub === true) return false
    if (pub === null && id in PUBLIC_WITHOUT_DECLARATION) return false
    return true
})

describe('spaces/ in a public repo', () => {
    it('holds only public spaces', () => {
        expect(notPublic(), 'a private space belongs in the private layer, not this public repo').toEqual([])
    })

    it('catches a private or undeclared space folder', () => {
        const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'spaces-layer-'))
        try {
            fs.mkdirSync(path.join(tmp, 'shown'))
            fs.writeFileSync(path.join(tmp, 'shown', 'di-space.space.json'), JSON.stringify({ spaceId: 'shown', isPublic: true }))
            fs.mkdirSync(path.join(tmp, 'sample-client'))
            fs.writeFileSync(path.join(tmp, 'sample-client', 'di-space.space.json'), JSON.stringify({ spaceId: 'sample-client', isPublic: false }))
            fs.mkdirSync(path.join(tmp, 'sample-camp'))
            fs.writeFileSync(path.join(tmp, 'sample-camp', 'scene.json'), '{}')
            expect(notPublic(tmp).sort()).toEqual(['sample-camp', 'sample-client'])
        } finally {
            fs.rmSync(tmp, { recursive: true, force: true })
        }
    })
})
