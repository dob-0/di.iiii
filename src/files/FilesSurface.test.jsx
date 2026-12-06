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
import { buildFileList } from './spaceFiles.js'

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

    it('table: sort, add and remove rows, undo and redo', async () => {
        renderAt('?file=counts.tsv')
        const grid = await screen.findByTestId('table-grid')
        fireEvent.click(within(grid).getByLabelText('Sort by column 2'))
        expect(within(grid).getByLabelText('Row 1, column 1').value).toBe('pear')
        fireEvent.click(within(grid).getByLabelText('Sort by column 1'))
        expect(within(grid).getByLabelText('Row 1, column 1').value).toBe('apple')
        fireEvent.click(screen.getByRole('button', { name: '+ Row' }))
        expect(within(grid).getByLabelText('Row 3, column 1').value).toBe('')
        fireEvent.click(within(grid).getByLabelText('Remove row 1'))
        expect(within(grid).getByLabelText('Row 1, column 1').value).toBe('pear')
        fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
        expect(within(grid).getByLabelText('Row 1, column 1').value).toBe('apple')
        fireEvent.click(screen.getByRole('button', { name: 'Redo' }))
        expect(within(grid).getByLabelText('Row 1, column 1').value).toBe('pear')
    })

    it('History lists versions newest first and restores an older one', async () => {
        api.restoreFileVersion.mockResolvedValue({ saved: true, file: { name: 'notes.md', versions: [{ assetId: 'a7', savedAt: 6000, size: 100 }, { assetId: 'a1', savedAt: 3000, size: 120 }, { assetId: 'a7', savedAt: 100, size: 100 }] } })
        renderAt('?file=notes.md')
        await screen.findByTestId('report-page')
        fireEvent.click(screen.getByRole('button', { name: /History · 2/ }))
        const history = screen.getByRole('complementary', { name: 'History' })
        expect(within(history).getByText('Open now')).toBeTruthy()
        fireEvent.click(within(history).getAllByRole('button', { name: 'View' })[1])
        expect((await screen.findByTestId('version-text')).textContent).toBe('# Old notes\n')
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

    it('back to the list from an editor with nothing changed does not ask', async () => {
        renderAt('?file=run.log')
        await screen.findByTestId('code-editor')
        fireEvent.click(screen.getByRole('button', { name: '← Files' }))
        expect(navigate).toHaveBeenCalledWith('/demo/files')
    })
})
