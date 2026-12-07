// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../components/SurfaceBar.jsx', () => ({ default: () => null }))
vi.mock('../hooks/useLocalInstall.js', () => ({ default: () => ({ isLocal: false }) }))
const navigate = vi.fn()
vi.mock('../utils/appNavigate.js', () => ({ appNavigate: (...args) => navigate(...args) }))
vi.mock('./filesApi.js', () => ({
    loadSpaceFiles: vi.fn(),
    readFileText: vi.fn(),
    readPreviewText: vi.fn(),
    readFileBlob: vi.fn(),
    saveFileText: vi.fn(),
    restoreFileVersion: vi.fn(),
    fileUrl: (space, id, o) => `/api/spaces/${space}/assets/${id}${o?.width ? `?w=${o.width}` : ''}`
}))

import * as api from './filesApi.js'
import FilesSurface from './FilesSurface.jsx'
import { buildFileList, formatWhen } from './spaceFiles.js'

const asset = (id, name, size, createdAt, mimeType = '') => ({ id, name, size, createdAt, mimeType })
const ASSETS = [
    asset('a1', 'notes.md', 120, 3000),
    asset('a2', 'counts.tsv', 40, 2000),
    asset('a3', 'setup.json', 30, 1000),
    asset('a4', 'run.log', 500, 4000),
    asset('a5', 'photo.png', 9000, 500, 'image/png'),
    asset('a6', 'model.glb', 70000, 400),
    asset('a7', 'notes.md', 100, 100)
]
const FILES = buildFileList(ASSETS, null)
const TEXTS = {
    a1: '# Notes\n\n| a | b |\n|---|---|\n| 1 | 2 |\n',
    a2: 'name\tcount\npear\t3\napple\t10\n',
    a3: '{"a": 1}\n',
    a4: 'line one\nline two\n',
    a7: '# Old notes\n'
}

const renderAt = (search = '') => render(
    <MemoryRouter initialEntries={[`/demo/files${search}`]}>
        <FilesSurface spaceId="demo" initialFiles={FILES} />
    </MemoryRouter>
)

beforeEach(() => {
    navigate.mockReset()
    api.loadSpaceFiles.mockResolvedValue({ files: FILES })
    api.readPreviewText.mockImplementation(async (s, id) => ({ text: TEXTS[id] ?? '', cut: false }))
    api.readFileText.mockImplementation(async (s, id) => ({ text: TEXTS[id] ?? '', cut: false }))
    globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0)
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('FilesSurface — browse', () => {
    it('lists one row per name with every kind counted', () => {
        renderAt()
        const list = screen.getByTestId('file-list')
        expect(within(list).getAllByRole('row')).toHaveLength(1 + 6)
        expect(screen.getByRole('button', { name: /Reports\s*1/ })).toBeTruthy()
        expect(screen.getByRole('button', { name: /3D\s*1/ })).toBeTruthy()
        expect(screen.queryByRole('button', { name: /^Video/ })).toBeNull()
    })

    it('never shows an empty kind: a search counts and lists only kinds it finds', () => {
        renderAt()
        fireEvent.change(screen.getByLabelText('Find by name'), { target: { value: 'notes' } })
        const kinds = within(screen.getByRole('navigation', { name: 'Kinds' })).getAllByRole('button').map((b) => b.textContent)
        expect(kinds).toEqual(['All1', 'Reports1'])
        fireEvent.change(screen.getByLabelText('Find by name'), { target: { value: 'zzz' } })
        expect(screen.queryByTestId('file-list')).toBeNull()
        expect(screen.getByText('No file matches.')).toBeTruthy()
        expect(within(screen.getByRole('navigation', { name: 'Kinds' })).queryAllByRole('button')).toHaveLength(0)
        expect(screen.getByText('No kind holds “zzz”.')).toBeTruthy()
    })

    it('filters by kind and by words in the name', () => {
        renderAt()
        fireEvent.click(screen.getByRole('button', { name: /Tables\s*1/ }))
        expect(within(screen.getByTestId('file-list')).getAllByRole('row')).toHaveLength(2)
        fireEvent.click(screen.getByRole('button', { name: /^All/ }))
        fireEvent.change(screen.getByLabelText('Find by name'), { target: { value: 'NOTES' } })
        const rows = within(screen.getByTestId('file-list')).getAllByRole('row')
        expect(rows).toHaveLength(2)
        expect(rows[1].textContent).toContain('notes.md')
    })

    it('previews a report as its page and offers Edit', async () => {
        renderAt()
        fireEvent.click(screen.getByText('notes.md'))
        const preview = await screen.findByTestId('preview-report')
        expect(preview.querySelector('h1').textContent).toBe('Notes')
        expect(preview.querySelector('table')).toBeTruthy()
        expect(screen.getByText('2 versions')).toBeTruthy()
        fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
        expect(navigate).toHaveBeenCalledWith('/demo/files?file=notes.md')
    })

    it('a 3D model offers Studio, not an editor', () => {
        renderAt()
        fireEvent.click(screen.getByText('model.glb'))
        expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Open Studio' }))
        expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/demo/))
    })

    it('on a wide screen the first file is shown until one is chosen; a phone keeps the list', () => {
        const matchMedia = window.matchMedia
        window.matchMedia = (q) => ({ matches: q === '(min-width: 761px)', addEventListener() {}, removeEventListener() {} })
        try {
            renderAt()
            expect(screen.getByTestId('file-preview').textContent).toContain('run.log')
            cleanup()
            window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
            renderAt()
            expect(screen.queryByTestId('file-preview')).toBeNull()
        } finally {
            window.matchMedia = matchMedia
        }
    })

    it('a picture is shown resized, never edited in phase 1', () => {
        renderAt()
        fireEvent.click(screen.getByText('photo.png'))
        expect(screen.getByRole('img', { name: 'photo.png' }).getAttribute('src')).toBe('/api/spaces/demo/assets/a5?w=1200')
        expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    })
})

describe('FilesSurface — editors', () => {
    it('opens a table as cells and saves the exact text back', async () => {
        api.saveFileText.mockResolvedValue({ saved: true, file: { name: 'counts.tsv', versions: [{ assetId: 'b2', savedAt: 5000, size: 41 }, { assetId: 'a2', savedAt: 2000, size: 40 }] } })
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        expect(screen.queryByText(/Studio/)).toBeNull()
        const cell = within(grid).getByLabelText('Row 1, column 2')
        expect(cell.value).toBe('3')
        fireEvent.change(cell, { target: { value: '4' } })
        await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
        expect(screen.getByText('Unsaved')).toBeTruthy()
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        await waitFor(() => expect(api.saveFileText).toHaveBeenCalledWith('demo', 'counts.tsv', 'name\tcount\npear\t4\napple\t10\n', 'a2'))
        expect(await screen.findByText(/^Saved/)).toBeTruthy()
    })

    it('table: add and remove rows, undo and redo', async () => {
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        fireEvent.click(screen.getByRole('button', { name: '+ Row' }))
        expect(within(grid).getByLabelText('Row 3, column 1').value).toBe('')
        fireEvent.click(within(grid).getByLabelText('Remove row 1'))
        expect(within(grid).getByLabelText('Row 1, column 1').value).toBe('apple')
        fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
        expect(within(grid).getByLabelText('Row 1, column 1').value).toBe('pear')
        fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
        expect(within(grid).getByLabelText('Row 1, column 1').value).toBe('apple')
    })

    it('table: a sort orders the view only — the file is not changed and not Unsaved', async () => {
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        const firstColumn = () => within(grid).getAllByLabelText(/^Row \d+, column 1$/).map((c) => c.value)
        expect(firstColumn()).toEqual(['pear', 'apple'])
        fireEvent.click(within(grid).getByLabelText('Sort by column 1'))
        expect(firstColumn()).toEqual(['apple', 'pear'])
        await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
        expect(screen.queryByText('Unsaved')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        expect(await screen.findByText('No change to save')).toBeTruthy()
        expect(api.saveFileText).not.toHaveBeenCalled()
        // asc → desc → the file's own order
        fireEvent.click(within(grid).getByLabelText('Sort by column 1'))
        expect(firstColumn()).toEqual(['pear', 'apple'])
        fireEvent.click(within(grid).getByLabelText('Sort by column 1'))
        expect(firstColumn()).toEqual(['pear', 'apple'])
        // an edit in the sorted view lands on the right row of the file
        fireEvent.click(within(grid).getByLabelText('Sort by column 1'))
        fireEvent.change(within(grid).getByLabelText('Row 2, column 2'), { target: { value: '11' } })
        api.saveFileText.mockResolvedValue({ saved: true, file: { name: 'counts.tsv', versions: [{ assetId: 'b2', savedAt: 5000, size: 41 }] } })
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        await waitFor(() => expect(api.saveFileText).toHaveBeenCalledWith('demo', 'counts.tsv', 'name\tcount\npear\t3\napple\t11\n', 'a2'))
    })

    it('History → View keeps the unsaved edit: Back to editing shows it, leaving still asks', async () => {
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        fireEvent.change(within(grid).getByLabelText('Row 1, column 2'), { target: { value: '99' } })
        await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
        fireEvent.click(screen.getByRole('button', { name: /History · 1/ }))
        fireEvent.click(within(screen.getByRole('complementary', { name: 'History' })).getByRole('button', { name: 'View' }))
        // an old table reads as cells, like the file itself
        const old = await screen.findByTestId('version-table')
        expect([...old.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.textContent))).toEqual([['name', 'count'], ['pear', '3'], ['apple', '10']])
        fireEvent.click(screen.getByRole('button', { name: 'Back to editing' }))
        expect(within(screen.getByTestId('table-grid')).getByLabelText('Row 1, column 2').value).toBe('99')
        fireEvent.click(screen.getByRole('button', { name: '← Files' }))
        expect(await screen.findByText('Leave without saving?')).toBeTruthy()
        expect(navigate).not.toHaveBeenCalled()
    })

    it('while a version is viewed the editor is still there (leaving asks)', async () => {
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        fireEvent.change(within(grid).getByLabelText('Row 1, column 2'), { target: { value: '99' } })
        fireEvent.click(screen.getByRole('button', { name: /History · 1/ }))
        fireEvent.click(within(screen.getByRole('complementary', { name: 'History' })).getByRole('button', { name: 'View' }))
        await screen.findByTestId('version-table')
        // the page is read only while an old version is shown: Save waits, the viewed card says so
        expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true)
        expect(within(screen.getByRole('complementary', { name: 'History' })).getByText(/· viewing$/)).toBeTruthy()
        // the keyboard does not get past the greyed Save either
        api.saveFileText.mockClear()
        fireEvent.keyDown(window, { key: 's', ctrlKey: true })
        await new Promise((r) => setTimeout(r, 0))
        expect(api.saveFileText).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: '← Files' }))
        expect(await screen.findByText('Leave without saving?')).toBeTruthy()
    })

    it('a 409 reads the list again: History shows theirs, and Save mine on top saves on the newest', async () => {
        const theirs = { assetId: 'b9', asset: { id: 'b9', name: 'counts.tsv', size: 44, createdAt: 9000 }, savedAt: 9000, size: 44 }
        const fresh = FILES.map((f) => (f.name === 'counts.tsv' ? { ...f, assetId: 'b9', savedAt: 9000, versions: [theirs, ...f.versions] } : f))
        api.loadSpaceFiles.mockResolvedValue({ files: fresh })
        api.saveFileText.mockRejectedValueOnce(Object.assign(new Error('Someone saved'), { status: 409, data: { current: 'b9' } }))
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        fireEvent.change(within(grid).getByLabelText('Row 1, column 2'), { target: { value: '4' } })
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        expect(await screen.findByRole('alert')).toBeTruthy()
        expect(await screen.findByRole('button', { name: /History · 2/ })).toBeTruthy()
        const history = screen.getByRole('complementary', { name: 'History' })
        expect(within(history).getByText(/^Newest( ·|$)/)).toBeTruthy()
        // the editor keeps the text; a save on top is deliberate
        expect(within(grid).getByLabelText('Row 1, column 2').value).toBe('4')
        // while an older version is viewed, Save on top waits like Save does
        fireEvent.click(within(history).getAllByRole('button', { name: 'View' })[0])
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save mine on top of theirs' }).disabled).toBe(true))
        fireEvent.click(screen.getByRole('button', { name: 'Back to editing' }))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Save mine on top of theirs' }).disabled).toBe(false))
        api.saveFileText.mockResolvedValueOnce({ saved: true, file: { name: 'counts.tsv', versions: [{ assetId: 'c1', savedAt: 9500, size: 41 }, { assetId: 'b9', savedAt: 9000, size: 44 }, { assetId: 'a2', savedAt: 2000, size: 40 }] } })
        fireEvent.click(screen.getByRole('button', { name: 'Save mine on top of theirs' }))
        // first it names the newest version (time, size) and asks once; nothing is written yet
        const dialog = await screen.findByRole('alertdialog')
        expect(dialog.textContent).toContain(`The newest version is ${formatWhen(9000)} · 44 B.`)
        expect(api.saveFileText).toHaveBeenCalledTimes(1)
        fireEvent.click(within(dialog).getByRole('button', { name: 'Save mine on top' }))
        await waitFor(() => expect(api.saveFileText).toHaveBeenLastCalledWith('demo', 'counts.tsv', 'name\tcount\npear\t4\napple\t10\n', 'b9'))
        expect(await screen.findByRole('button', { name: /History · 3/ })).toBeTruthy()
        expect(screen.queryByRole('alert')).toBeNull()
    })

    it('Save mine on top: the confirm names who saved the newest; Not now writes nothing', async () => {
        api.loadSpaceFiles.mockResolvedValue({ files: FILES })
        api.saveFileText.mockRejectedValueOnce(Object.assign(new Error('Someone saved'), { status: 409, data: { current: 'b9', newest: { assetId: 'b9', savedAt: 9000, size: 44, by: 'Ana' } } }))
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        fireEvent.change(within(grid).getByLabelText('Row 1, column 2'), { target: { value: '4' } })
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        fireEvent.click(await screen.findByRole('button', { name: 'Save mine on top of theirs' }))
        const dialog = await screen.findByRole('alertdialog')
        expect(dialog.textContent).toContain(`The newest version is ${formatWhen(9000)} · 44 B · by Ana.`)
        fireEvent.click(within(dialog).getByRole('button', { name: 'Not now' }))
        await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
        expect(api.saveFileText).toHaveBeenCalledTimes(1)
    })

    it('a Restore clears a pending "Save mine on top" and its old message, whatever the restore answers', async () => {
        const theirs = { assetId: 'b9', asset: { id: 'b9', name: 'counts.tsv', size: 44, createdAt: 9000 }, savedAt: 9000, size: 44 }
        const fresh = FILES.map((f) => (f.name === 'counts.tsv' ? { ...f, assetId: 'b9', savedAt: 9000, versions: [theirs, ...f.versions] } : f))
        api.loadSpaceFiles.mockResolvedValue({ files: fresh })
        api.saveFileText.mockRejectedValueOnce(Object.assign(new Error('Someone saved'), { status: 409, data: { current: 'b9' } }))
        api.restoreFileVersion.mockRejectedValueOnce(Object.assign(new Error('disk full'), { status: 500 }))
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        fireEvent.change(within(grid).getByLabelText('Row 1, column 2'), { target: { value: '4' } })
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        expect(await screen.findByRole('button', { name: 'Save mine on top of theirs' })).toBeTruthy()
        const history = screen.getByRole('complementary', { name: 'History' })
        fireEvent.click(within(history).getAllByRole('button', { name: 'Restore' })[0])
        // the editor has unsaved text, so the restore asks first
        const dialog = await screen.findByRole('alertdialog')
        fireEvent.click(within(dialog).getByRole('button', { name: 'Restore' }))
        await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/^Not restored: disk full/))
        expect(screen.queryByRole('button', { name: 'Save mine on top of theirs' })).toBeNull()
    })

    it('a Restore refused with a 409 never offers "Save mine on top" (it would write the editor text, not the restore)', async () => {
        api.restoreFileVersion.mockRejectedValueOnce(Object.assign(new Error('Someone saved'), { status: 409, data: { current: 'b9' } }))
        renderAt('?file=notes.md')
        await screen.findByTestId('report-page')
        fireEvent.click(screen.getByRole('button', { name: /History · 2/ }))
        const history = screen.getByRole('complementary', { name: 'History' })
        fireEvent.click(within(history).getByRole('button', { name: 'Restore' }))
        expect((await screen.findByRole('alert')).textContent).toMatch(/^Not restored/)
        expect(screen.queryByRole('button', { name: 'Save mine on top of theirs' })).toBeNull()
    })

    it('a file that is not UTF-8 opens read only and cannot be saved', async () => {
        api.readFileText.mockImplementation(async () => ({ text: 'caf\uFFFD\n', cut: false, utf8: false }))
        renderAt('?file=run.log')
        expect((await screen.findByRole('note')).textContent).toBe('This file is not UTF-8 text; editing would change its bytes, so it opens read-only.')
        expect(screen.getByTestId('readonly-text').textContent).toBe('caf\uFFFD\n')
        expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true)
        expect(screen.getByText('Read only')).toBeTruthy()
        fireEvent.keyDown(window, { key: 's', ctrlKey: true })
        expect(api.saveFileText).not.toHaveBeenCalled()
    })

    it('a CRLF file with a BOM is saved with its CRLF and its BOM', async () => {
        api.readFileText.mockImplementation(async () => ({ text: '\uFEFFname\tcount\r\npear\t3\r\n', cut: false }))
        api.saveFileText.mockResolvedValue({ saved: true, file: { name: 'counts.tsv', versions: [{ assetId: 'b2', savedAt: 5000, size: 41 }] } })
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        expect(within(grid).getByLabelText('Header 1').value).toBe('name')
        fireEvent.change(within(grid).getByLabelText('Row 1, column 2'), { target: { value: '4' } })
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        await waitFor(() => expect(api.saveFileText).toHaveBeenCalledWith('demo', 'counts.tsv', '\uFEFFname\tcount\r\npear\t4\r\n', 'a2'))
    })

    it('History lists versions newest first and restores an older one', async () => {
        api.restoreFileVersion.mockResolvedValue({ saved: true, file: { name: 'notes.md', versions: [{ assetId: 'a7', savedAt: 6000, size: 100 }, { assetId: 'a1', savedAt: 3000, size: 120 }, { assetId: 'a7', savedAt: 100, size: 100 }] } })
        renderAt('?file=notes.md')
        await screen.findByTestId('report-page')
        fireEvent.click(screen.getByRole('button', { name: /History · 2/ }))
        const history = screen.getByRole('complementary', { name: 'History' })
        expect(within(history).getByText(/^Open now( ·|$)/)).toBeTruthy()
        fireEvent.click(within(history).getAllByRole('button', { name: 'View' })[1])
        // an old report reads as its page
        expect((await screen.findByTestId('version-report')).querySelector('h1').textContent).toBe('Old notes')
        fireEvent.click(within(history).getByRole('button', { name: 'Restore' }))
        await waitFor(() => expect(api.restoreFileVersion).toHaveBeenCalledWith('demo', 'notes.md', 'a7', 'a1'))
        await waitFor(() => expect(screen.getByTestId('report-page').querySelector('h1').textContent).toBe('Old notes'))
    })

    it('a report shows its written text and its page side by side', async () => {
        renderAt('?file=notes.md')
        const page = await screen.findByTestId('report-page')
        expect(page.querySelector('td').textContent).toBe('1')
        expect(screen.getByTestId('code-editor')).toBeTruthy()
    })

    it('data: a check under the editor says whether the JSON parses', async () => {
        renderAt('?file=setup.json')
        expect((await screen.findByTestId('json-check')).textContent).toBe('Valid JSON')
    })

    it('data: a refused save is said once, in the check line', async () => {
        api.readFileText.mockImplementation(async () => ({ text: '{"a": }\n', cut: false }))
        renderAt('?file=setup.json')
        await screen.findByTestId('json-check')
        fireEvent.click(screen.getByRole('button', { name: 'Save' }))
        await waitFor(() => expect(screen.getByTestId('json-check').textContent).toMatch(/^Not saved · Not valid JSON · /))
        expect(screen.queryByRole('alert')).toBeNull()
        expect(screen.getAllByText(/Not valid JSON/)).toHaveLength(1)
        expect(api.saveFileText).not.toHaveBeenCalled()
    })

    it('back to the list from an editor with nothing changed does not ask', async () => {
        renderAt('?file=run.log')
        await screen.findByTestId('code-editor')
        fireEvent.click(screen.getByRole('button', { name: '← Files' }))
        expect(navigate).toHaveBeenCalledWith('/demo/files')
    })
})
