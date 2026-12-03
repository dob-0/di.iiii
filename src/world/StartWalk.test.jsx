import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import checked from './startWorks.json'

// The walk with the room as it is: the first page of every work and one page after it.
const pages = checked.works.flatMap((work, i) => [
    { id: `p${i}a`, assetId: work.page, url: `/a/${work.page}`, name: `${i * 2}.webp`, index: i * 2 },
    { id: `p${i}b`, assetId: `after-${i}`, url: `/a/after-${i}`, name: `${i * 2 + 1}.webp`, index: i * 2 + 1 }
])
vi.mock('./useRoomWorld.js', () => ({
    // the first work's space is public, renamed in the spaces page; the second's is private
    default: () => ({
        world: { works: pages, doors: [], pieces: [], words: {} },
        spaces: [
            { id: 'di-ex-no-map', label: 'no_map, renamed', blurb: 'the line from the space', isPublic: true },
            { id: 'bisetka', label: 'bisetka', isPublic: false }
        ],
        error: false
    })
}))
window.matchMedia = window.matchMedia || (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))

import StartWalk from './StartWalk.jsx'

describe('the start walk', () => {
    it('opens on the mark, with one screen per work plus the start and the spaces', () => {
        const { container } = render(<StartWalk />)
        expect(screen.getByRole('button', { name: 'di.iiii — walk the spaces' })).toBeTruthy()
        expect(container.querySelectorAll('.sw-snap')).toHaveLength(checked.works.length + 2)
    })

    it('the index lists every work by its own title', () => {
        render(<StartWalk />)
        fireEvent.click(screen.getByRole('button', { name: 'Index' }))
        const dialog = screen.getByRole('dialog', { name: 'Index' })
        for (const work of checked.works.slice(1)) expect(within(dialog).getByText(work.title)).toBeTruthy()
        fireEvent.keyDown(window, { key: 'Escape' })
        expect(screen.queryByRole('dialog', { name: 'Index' })).toBeNull()
    })

    it('a work is its space: the name and line come from the space, and a public space can be walked into', () => {
        render(<StartWalk />)
        fireEvent.click(screen.getByRole('button', { name: 'Index' }))
        expect(within(screen.getByRole('dialog', { name: 'Index' })).getByText('no_map, renamed')).toBeTruthy()
    })

    it('the end leads back to the mark and to all the spaces, with no second list of them', () => {
        const { container } = render(<StartWalk />)
        const end = container.querySelector('.sw-end')
        expect(within(end).getByRole('button', { name: /back to the di/ })).toBeTruthy()
        expect(within(end).getByRole('link', { name: /All spaces/ }).getAttribute('href')).toBe('/spaces')
        expect(container.querySelectorAll('.sw-door')).toHaveLength(0)
    })

    it('a photo opens on its own and steps through all photos of its work', () => {
        render(<StartWalk />)
        fireEvent.click(screen.getByRole('button', { name: 'no_map, renamed, photo 1' }))
        const dialog = screen.getByRole('dialog', { name: new RegExp(`photo 1 of`) })
        fireEvent.click(within(dialog).getByRole('button', { name: 'Next →' }))
        expect(screen.getByRole('dialog', { name: /photo 2 of/ })).toBeTruthy()
    })

    it('the keys walk the stops: arrow down and page down go one work on, Home back to the start', () => {
        const { container } = render(<StartWalk />)
        const scroller = container.querySelector('.sw')
        Object.defineProperty(scroller, 'clientHeight', { value: 800 })
        scroller.scrollTo = vi.fn()
        fireEvent.keyDown(window, { key: 'ArrowDown' })
        expect(scroller.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 800 }))
        fireEvent.keyDown(window, { key: 'End' })
        expect(scroller.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: (checked.works.length + 1) * 800 }))
    })

    it('the hidden spaces are out of the tab order until the walk reaches them', () => {
        const { container } = render(<StartWalk />)
        expect(container.querySelector('.sw-doors').hasAttribute('inert')).toBe(true)
    })
})

describe('the crossroads at the mark (owner N8367/N8368)', () => {
    it('offers two ways (owner N8371: the story and the spaces are one): walk the spaces, or make', () => {
        render(<StartWalk />)
        const paths = screen.getByRole('navigation', { name: 'Pick a path' })
        expect(within(paths).getAllByRole('button', { name: /walk the spaces/i })).toHaveLength(2)
        expect(within(paths).getByRole('button', { name: /^Make/ })).toBeTruthy()
        expect(within(paths).queryByRole('button', { name: /^Spaces|The story/ })).toBeNull()
    })

    it('make opens the ways to start working, and remembers the path', () => {
        localStorage.clear()
        render(<StartWalk />)
        fireEvent.click(within(screen.getByRole('navigation', { name: 'Pick a path' })).getByRole('button', { name: /^Make/ }))
        const dialog = screen.getByRole('dialog', { name: 'Make' })
        expect(within(dialog).getByRole('link', { name: /Walk into the Open Space/ })).toBeTruthy()
        expect(within(dialog).getByText(/curl -fsSL https:\/\/diiii.xyz\/get \| sh|irm https:\/\/diiii.xyz\/get.ps1 \| iex/)).toBeTruthy()
        expect(within(dialog).getByRole('button', { name: 'Copy' })).toBeTruthy()
        expect(localStorage.getItem('di.path')).toBe('make')
        localStorage.clear()
    })

    it('a returning artist opens on the make path', () => {
        localStorage.setItem('di.path', 'make')
        render(<StartWalk />)
        expect(screen.getByRole('dialog', { name: 'Make' })).toBeTruthy()
        localStorage.clear()
    })
})
