import { describe, expect, it } from 'vitest'
import { buildFileList, countByKind, filterFiles, formatSize } from './spaceFiles.js'
import { kindOf, saveMimeFor } from './fileKinds.js'

const asset = (id, name, createdAt, extra = {}) => ({ id, name, createdAt, size: 10, mimeType: 'text/plain', url: `/u/${id}`, ...extra })

describe('fileKinds: the name first, the stored type second', () => {
    it.each([
        ['notes.md', 'text/plain', 'reports'],
        ['list.tsv', 'text/plain', 'tables'],
        ['list.csv', 'application/octet-stream', 'tables'],
        ['index.html', 'text/html', 'pages'],
        ['data.json', 'application/json', 'data'],
        ['run.log', 'text/plain', 'text'],
        ['job.err', 'text/plain', 'text'],
        ['tool.py', 'text/plain', 'text'],
        ['photo.JPG', 'image/jpeg', 'pictures'],
        ['clip.mp4', 'video/mp4', 'video'],
        ['take.wav', 'audio/wav', 'sound'],
        ['deck.pdf', 'application/pdf', 'pdf'],
        ['scan', 'application/pdf', 'pdf'],
        ['room.glb', 'application/octet-stream', '3d'],
        ['bundle.zip', 'application/zip', 'other'],
        ['README', 'text/plain', 'text'],
        ['blob.bin', 'application/octet-stream', 'other']
    ])('%s (%s) is %s', (name, mimeType, kind) => {
        expect(kindOf({ name, mimeType }).key).toBe(kind)
    })

    it('saves text kinds as types the server takes', () => {
        expect(saveMimeFor('a.md')).toBe('text/plain')
        expect(saveMimeFor('a.tsv')).toBe('text/plain')
        expect(saveMimeFor('a.json')).toBe('application/json')
        expect(saveMimeFor('a.html')).toBe('text/html')
    })
})

describe('buildFileList: one row per name, newest on top', () => {
    it('groups uploads of one name when there is no record (newest upload first)', () => {
        const files = buildFileList([asset('a1', 'n.md', 10), asset('a2', 'n.md', 30), asset('b1', 'x.tsv', 20)])
        expect(files.map((f) => f.name).sort()).toEqual(['n.md', 'x.tsv'])
        const n = files.find((f) => f.name === 'n.md')
        expect(n.assetId).toBe('a2')
        expect(n.versions.map((v) => v.assetId)).toEqual(['a2', 'a1'])
        expect(n.kind).toBe('reports')
    })

    it('the record decides the order, also when an older upload is newest again (restore)', () => {
        const assets = [asset('a1', 'n.md', 10), asset('a2', 'n.md', 30)]
        const record = { files: [{ name: 'n.md', versions: [{ assetId: 'a1', savedAt: 50 }, { assetId: 'a2', savedAt: 40 }, { assetId: 'a1', savedAt: 10 }] }] }
        const [n] = buildFileList(assets, record)
        expect(n.assetId).toBe('a1')
        expect(n.savedAt).toBe(50)
        expect(n.versions).toHaveLength(3)
    })

    it('skips record versions whose bytes are gone, and a name with none left', () => {
        const record = { files: [{ name: 'gone.md', versions: [{ assetId: 'zz' }] }, { name: 'n.md', versions: [{ assetId: 'zz' }, { assetId: 'a1' }] }] }
        const files = buildFileList([asset('a1', 'n.md', 10)], record)
        expect(files).toHaveLength(1)
        expect(files[0].versions.map((v) => v.assetId)).toEqual(['a1'])
    })

    it('an upload of a recorded name made outside the editor does not show twice', () => {
        const record = { files: [{ name: 'n.md', versions: [{ assetId: 'a1', savedAt: 10 }] }] }
        const files = buildFileList([asset('a1', 'n.md', 10), asset('a9', 'n.md', 99)], record)
        expect(files.filter((f) => f.name === 'n.md')).toHaveLength(1)
    })

    it('a newer upload under a recorded name is the newest version', () => {
        const record = { files: [{ name: 'n.md', versions: [{ assetId: 'a2', savedAt: 50 }, { assetId: 'a1', savedAt: 10 }] }] }
        const [n] = buildFileList([asset('a1', 'n.md', 10), asset('a2', 'n.md', 45), asset('a9', 'n.md', 99), asset('a0', 'n.md', 30)], record)
        expect(n.assetId).toBe('a9')
        expect(n.savedAt).toBe(99)
        // a9 on top; a0 (stored before the record's newest, never recorded) is not a version
        expect(n.versions.map((v) => v.assetId)).toEqual(['a9', 'a2', 'a1'])
    })

    it('the bytes of a save refused with a 409 are never taken for a newer upload', () => {
        const record = { files: [{ name: 'n.md', versions: [{ assetId: 'a2', savedAt: 50 }], refused: ['a9'] }] }
        const files = buildFileList([asset('a2', 'n.md', 45), asset('a9', 'n.md', 99)], record)
        expect(files).toHaveLength(1)
        expect(files[0].assetId).toBe('a2')
    })
})

describe('filterFiles and counts', () => {
    const files = buildFileList([
        asset('1', 'Report one.md', 30, { size: 300 }),
        asset('2', 'report two.md', 10, { size: 100 }),
        asset('3', 'table.tsv', 20, { size: 5000 }),
        asset('4', 'pic.png', 40, { size: 1, mimeType: 'image/png' })
    ])

    it('counts by kind', () => {
        expect(countByKind(files)).toEqual({ reports: 2, tables: 1, pictures: 1 })
    })

    it('kind, words in any case, and the sorts', () => {
        expect(filterFiles(files, { kind: 'reports', query: 'REPORT' }).map((f) => f.name)).toEqual(['Report one.md', 'report two.md'])
        expect(filterFiles(files, { query: 'two report' }).map((f) => f.name)).toEqual(['report two.md'])
        expect(filterFiles(files, { sort: 'oldest' }).map((f) => f.assetId)).toEqual(['2', '3', '1', '4'])
        expect(filterFiles(files, { sort: 'largest' }).map((f) => f.assetId)).toEqual(['3', '1', '2', '4'])
        expect(filterFiles(files, { sort: 'name' }).map((f) => f.assetId)).toEqual(['4', '1', '2', '3'])
    })

    it('sizes read like a person writes them', () => {
        expect(formatSize(512)).toBe('512 B')
        expect(formatSize(1536)).toBe('1.5 KB')
        expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB')
    })
})
