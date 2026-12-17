import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SurfaceBar, { fitDestinations, surfaceDestinations } from './SurfaceBar.jsx'
import { appNavigate } from '../utils/appNavigate.js'
import { ALL_TOOLS_KEY, saveAllTools } from '../studio/utils/jamMode.js'

vi.mock('../utils/appNavigate.js', () => ({
    appNavigate: vi.fn(),
    setAppNavigate: () => {}
}))

const links = () => [...document.querySelectorAll('.sbar-link')].map(a => a.textContent)
// jsdom cannot leave the page; a click the bar leaves to the browser is
// stopped after the bar has had its say, so the test reads only the bar.
const clickAsBrowser = (el, init) => {
    const stay = (event) => event.preventDefault()
    document.addEventListener('click', stay)
    fireEvent.click(el, init)
    document.removeEventListener('click', stay)
}
const hrefFor = (label) => [...document.querySelectorAll('.sbar-link')]
    .find(a => a.textContent === label)?.getAttribute('href')

describe('SurfaceBar', () => {
    beforeEach(() => {
        appNavigate.mockClear()
    })

    it('is the way out of wherever you are — every surface, one list, one order', () => {
        render(<SurfaceBar here="wiki" />)
        expect(links()).toEqual(['Spaces', 'Studio', 'Nodes', 'Tools', 'Light', 'Wiki'])
    })

    it('opens the lighting desk itself where di.iiii is actually running', () => {
        render(<SurfaceBar isLocalInstall />)
        expect(links()).toContain('Light')
        expect(hrefFor('Light')).toBe('/light/')   // the trailing slash is load-bearing
    })

    it('shows Light on a hosted tier too, and opens the page that says where the desk lives — without a page load', () => {
        render(<SurfaceBar space="lab" project="p1" />)
        const light = [...document.querySelectorAll('.sbar-link')].find(a => a.textContent === 'Light')
        expect(light.getAttribute('href')).toBe('/light')
        fireEvent.click(light)
        // A full load of /light can reach a server that refuses the address;
        // the app's own navigation lands on the card every time.
        expect(appNavigate).toHaveBeenCalledWith('/light')
    })

    it('leaves a new-tab click on hosted Light to the browser', () => {
        render(<SurfaceBar />)
        const light = [...document.querySelectorAll('.sbar-link')].find(a => a.textContent === 'Light')
        clickAsBrowser(light, { ctrlKey: true })
        expect(appNavigate).not.toHaveBeenCalled()
    })

    it('never takes a local Light click out of the browser\'s hands — the desk is not an app page', () => {
        render(<SurfaceBar isLocalInstall space="lab" project="p1" />)
        const light = [...document.querySelectorAll('.sbar-link')].find(a => a.textContent === 'Light')
        clickAsBrowser(light)
        expect(appNavigate).not.toHaveBeenCalled()
    })

    it('says which surface you are on, and does not offer it as a destination', () => {
        render(<SurfaceBar here="tools" />)
        const current = document.querySelector('.sbar-link.is-here')
        expect(current.textContent).toBe('Tools')
        expect(current.getAttribute('aria-current')).toBe('page')
    })

    it('keeps the space you are standing in — Studio and Nodes mean THIS space', () => {
        render(<SurfaceBar space="camp" spaceLabel="Camp" here="studio" />)
        expect(hrefFor('Studio')).toBe('/camp/studio')
        expect(hrefFor('Nodes')).toBe('/camp/raw/projects')
        const where = document.querySelector('.sbar-where')
        expect(where.textContent).toBe('Camp')
        expect(where.getAttribute('href')).toBe('/camp')
    })

    it('falls back to the space id when a space was never named', () => {
        render(<SurfaceBar space="queerlab" />)
        expect(document.querySelector('.sbar-where').textContent).toBe('queerlab')
    })

    // One name per space (owner, 2026-09-14; docs/ai/vocabulary.md). The bar was fed a different word by each surface: the
    // id, the segment that was typed, or a carve-out — so the platform's own space read "di.iiii · main", "di.iiii · di-iiii"
    // and "di.iiii · di.iiii" depending on the page, and the space link went to the id on some of them.
    describe('one name per space', () => {
        // What the bar says on its left: the brand, then the space when it says one, then the project when there is one.
        const barLeft = () => [...document.querySelector('nav.sbar').children]
            .filter(el => /\bsbar-(home|sep|where)\b/.test(el.className))
            .map(el => el.textContent)
            .join(' ')
        const spaceWord = () => document.querySelector('.sbar-where:not(.sbar-where--project)')

        it('says the platform\'s own space by its name and links to its address, like any space', () => {
            for (const typed of ['main', 'di-iiii']) {
                const { unmount } = render(<SurfaceBar space={typed} spaceLabel="Home" spaceAddress="di-iiii" />)
                // no "main", no "di-iiii", no second "di.iiii"
                expect(barLeft()).toBe('di.iiii · Home')
                expect(spaceWord().getAttribute('href')).toBe('/di-iiii')
                expect(document.querySelectorAll('.sbar-sep')).toHaveLength(1)
                unmount()
            }
        })

        it('leads on to the project after the space: di.iiii · Home · project', () => {
            render(<SurfaceBar space="main" spaceLabel="Home" spaceAddress="di-iiii" project="p1" projectLabel="Everything made here" here="studio" />)
            expect(barLeft()).toBe('di.iiii · Home · Everything made here')
            expect(document.querySelectorAll('.sbar-sep')).toHaveLength(2)
        })

        it('says a named space\'s name and links to its address, whichever address was typed', () => {
            for (const typed of ['camp', 'sample-camp']) {
                const { unmount } = render(<SurfaceBar space={typed} spaceLabel="Sample Camp As A Screen" spaceAddress="sample-camp" here="studio" />)
                expect(barLeft()).toBe('di.iiii · Sample Camp As A Screen')
                expect(spaceWord().getAttribute('href')).toBe('/sample-camp')
                // only the space link moved: the tools still open from the space as the surface was reached
                expect(hrefFor('Studio')).toBe(`/${typed}/studio`)
                unmount()
            }
        })

        it('says the address for a space that has no name — never its id', () => {
            render(<SurfaceBar space="queerlab" spaceLabel={null} spaceAddress="queer-lab" />)
            expect(spaceWord().textContent).toBe('queer-lab')
            expect(spaceWord().getAttribute('href')).toBe('/queer-lab')
        })

        it('reads a blank name as no name', () => {
            render(<SurfaceBar space="queerlab" spaceLabel="   " spaceAddress="queer-lab" />)
            expect(spaceWord().textContent).toBe('queer-lab')
        })

        it('links to what it was reached by while the address is not known yet', () => {
            render(<SurfaceBar space="queerlab" />)
            expect(spaceWord().textContent).toBe('queerlab')
            expect(spaceWord().getAttribute('href')).toBe('/queerlab')
        })

        it('leaves the project link as it was — built from the space the surface was reached by', () => {
            render(<SurfaceBar space="main" spaceLabel="di.iiii" spaceAddress="di-iiii" project="p1" projectLabel="First room" />)
            expect(document.querySelector('.sbar-where--project').getAttribute('href')).toBe('/main/studio/projects/p1')
        })
    })

    it('gets out of the way of a presentation', () => {
        const { container } = render(<SurfaceBar hidden />)
        expect(container.querySelector('.sbar')).toBeNull()
    })

    it('always leads home to one screen under one name', () => {
        render(<SurfaceBar />)
        const home = document.querySelector('.sbar-home')
        expect(home.getAttribute('href')).toBe('/spaces')
        expect(screen.getByText('di.iiii')).toBeTruthy()
        // "back to spaces" / "← Spaces" / "Spaces" / "← Home" were four names for
        // this one destination. There is one now.
        expect(links().filter(l => /home|back/i.test(l))).toEqual([])
    })

    it('carries the project — every tool opens THE SAME project', () => {
        render(<SurfaceBar space="lab" spaceLabel="Lab" project="p1" projectLabel="First room" here="studio" isLocalInstall />)
        expect(links()).toEqual(['Spaces', 'Studio', 'Nodes', 'Projection', 'Tools', 'Light', 'Wiki'])
        expect(hrefFor('Studio')).toBe('/lab/studio/projects/p1')
        expect(hrefFor('Nodes')).toBe('/lab/raw/projects/p1')
        expect(hrefFor('Projection')).toBe('/lab/map/p1')
        expect(hrefFor('Light')).toBe('/light/?space=lab&project=p1&label=First+room')
    })

    it('tells the desk the project by id, and by title only when the title says more', () => {
        expect(surfaceDestinations({ isLocalInstall: true, space: 'lab', project: 'p1' }).find(d => d.key === 'light').href)
            .toBe('/light/?space=lab&project=p1')
        expect(surfaceDestinations({ isLocalInstall: true, space: 'lab', project: 'p1', projectLabel: ' p1 ' }).find(d => d.key === 'light').href)
            .toBe('/light/?space=lab&project=p1')
    })

    it('reads space · project, and the project leads back to its Studio editor', () => {
        render(<SurfaceBar space="lab" spaceLabel="Lab" project="p1" projectLabel="First room" here="raw" />)
        const [where, what] = document.querySelectorAll('.sbar-where')
        expect(where.textContent).toBe('Lab')
        expect(where.getAttribute('href')).toBe('/lab')
        expect(what.textContent).toBe('First room')
        expect(what.getAttribute('href')).toBe('/lab/studio/projects/p1')
        expect(document.querySelectorAll('.sbar-sep')).toHaveLength(2)
    })

    it('names an untitled project by its id rather than leaving a gap', () => {
        render(<SurfaceBar space="lab" project="p1" />)
        expect(document.querySelectorAll('.sbar-where')[1].textContent).toBe('p1')
    })

    it('marks Projection as where you are on the projection tool', () => {
        render(<SurfaceBar space="lab" project="p1" here="map" />)
        const current = document.querySelector('.sbar-link.is-here')
        expect(current.textContent).toBe('Projection')
        expect(current.getAttribute('aria-current')).toBe('page')
    })

    it('offers Projection only for a project — it has no page of its own', () => {
        render(<SurfaceBar space="lab" />)
        expect(links()).not.toContain('Projection')
        expect(document.querySelectorAll('.sbar-where')).toHaveLength(1)
    })

    it('exports the same destinations the bar renders, for surfaces that draw their own', () => {
        expect(surfaceDestinations({ isLocalInstall: true }).map(d => d.key))
            .toEqual(['spaces', 'studio', 'raw', 'tools', 'light', 'wiki'])
        expect(surfaceDestinations({ space: 'main' }).find(d => d.key === 'raw').href)
            .toBe('/main/raw/projects')
        expect(surfaceDestinations({ space: 'main', project: 'p' }).map(d => d.key))
            .toEqual(['spaces', 'studio', 'raw', 'map', 'tools', 'light', 'wiki'])
        // A project with no space has no address to build, so nothing claims one.
        expect(surfaceDestinations({ project: 'p' }).map(d => d.key))
            .toEqual(['spaces', 'studio', 'raw', 'tools', 'light', 'wiki'])
    })

    // The layers decision, 2026-09-23, unit 3: inside a project the bar grows
    // with it; outside a project every name stays.
    describe('grows with the project', () => {
        const at = (open) => ({ space: true, things: true, connections: false, wall: false, lamps: false, handover: false, ...open })
        const inLab = { space: 'lab', spaceLabel: 'Lab', project: 'p1', projectLabel: 'first piece', isLocalInstall: true }

        afterEach(() => {
            window.localStorage.removeItem(ALL_TOOLS_KEY)
        })

        it('a new project: Spaces · Studio · Tools · Wiki', () => {
            render(<SurfaceBar {...inLab} here="studio" layers={at({})} />)
            expect(links()).toEqual(['Spaces', 'Studio', 'Tools', 'Wiki'])
        })

        it('one thing in the room: Nodes; a connection: Projection; a lamp: Light — at their own places, their own addresses', () => {
            const { rerender } = render(<SurfaceBar {...inLab} here="studio" layers={at({ connections: true })} />)
            expect(links()).toEqual(['Spaces', 'Studio', 'Nodes', 'Tools', 'Wiki'])
            rerender(<SurfaceBar {...inLab} here="studio" layers={at({ connections: true, wall: true })} />)
            expect(links()).toEqual(['Spaces', 'Studio', 'Nodes', 'Projection', 'Tools', 'Wiki'])
            rerender(<SurfaceBar {...inLab} here="studio" layers={at({ connections: true, wall: true, lamps: true })} />)
            expect(links()).toEqual(['Spaces', 'Studio', 'Nodes', 'Projection', 'Tools', 'Light', 'Wiki'])
            expect(hrefFor('Nodes')).toBe('/lab/raw/projects/p1')
            expect(hrefFor('Projection')).toBe('/lab/map/p1')
            expect(hrefFor('Light')).toBe('/light/?space=lab&project=p1&label=first+piece')
        })

        it('never takes the surface you stand on off the bar', () => {
            const { rerender } = render(<SurfaceBar {...inLab} here="raw" layers={at({})} />)
            expect(links()).toContain('Nodes')
            rerender(<SurfaceBar {...inLab} here="map" layers={at({})} />)
            expect(links()).toContain('Projection')
        })

        it('hides nothing before the project has loaded', () => {
            render(<SurfaceBar {...inLab} here="studio" layers={null} />)
            expect(links()).toEqual(['Spaces', 'Studio', 'Nodes', 'Projection', 'Tools', 'Light', 'Wiki'])
        })

        it('outside a project every name stays, whatever it is handed, and a space adds Create', () => {
            render(<SurfaceBar space="lab" here="studio" layers={at({})} />)
            expect(links()).toEqual(['Spaces', 'Studio', 'Create', 'Nodes', 'Tools', 'Light', 'Wiki'])
        })

        it('Create opens the space\'s own create page', () => {
            render(<SurfaceBar space="lab" here="studio" />)
            expect(screen.getByRole('link', { name: 'Create' }).getAttribute('href')).toBe('/lab/create')
        })

        it('"All tools" brings every name back, and reaches a bar already on screen', () => {
            render(<SurfaceBar {...inLab} here="studio" layers={at({})} />)
            expect(links()).toEqual(['Spaces', 'Studio', 'Tools', 'Wiki'])
            act(() => saveAllTools(true))
            expect(links()).toEqual(['Spaces', 'Studio', 'Nodes', 'Projection', 'Tools', 'Light', 'Wiki'])
        })
    })
})

// Priority+ (2026-09-27): at 390px WIKI was sliced off the right edge and a
// full project's seven names needed twice the phone. jsdom has no layout, so
// the rendered cases are given widths: 110px of room, every name and More
// 30px, and no gap (jsdom reads no stylesheet).
describe('SurfaceBar on a narrow window', () => {
    it('shows every name when all of them fit, and no More', () => {
        expect(fitDestinations({ widths: [30, 30, 30], gap: 10, more: 30, avail: 110 })).toBe(3)
    })

    it('keeps as many as fit beside More, in their order', () => {
        expect(fitDestinations({ widths: [30, 30, 30, 30], gap: 10, more: 30, avail: 100 })).toBe(1)
        expect(fitDestinations({ widths: [30, 30, 30, 30], gap: 10, more: 30, avail: 140 })).toBe(2)
    })

    it('leaves More alone when not even one name fits beside it', () => {
        expect(fitDestinations({ widths: [60, 60], gap: 10, more: 30, avail: 70 })).toBe(0)
    })

    it('reads a negative room as "too full even for More", not as "not measured"', () => {
        // 2026-09-27: -10 used to mean "show everything", so the fullest bar drew
        // every name over the place names on its left.
        expect(fitDestinations({ widths: [30, 30], gap: 10, more: 30, avail: -10 })).toBe(0)
    })

    it('hides nothing before there is a width to measure', () => {
        expect(fitDestinations({ widths: [30, 30], gap: 10, more: 30, avail: 0 })).toBe(2)
    })

    describe('rendered', () => {
        let restore = []
        const stub = (proto, key, get) => {
            const before = Object.getOwnPropertyDescriptor(proto, key)
            Object.defineProperty(proto, key, { configurable: true, get })
            restore.push(() => (before ? Object.defineProperty(proto, key, before) : delete proto[key]))
        }
        beforeEach(() => {
            stub(HTMLElement.prototype, 'offsetWidth', function () { return this.classList.contains('sbar-measure-item') ? 30 : 0 })
            stub(HTMLElement.prototype, 'clientWidth', function () { return this.classList.contains('sbar-links') ? 110 : 0 })
        })
        afterEach(() => {
            restore.forEach(fn => fn())
            restore = []
        })

        const shown = () => [...document.querySelectorAll('.sbar-links > .sbar-link')].map(a => a.textContent)

        it('puts what does not fit behind More, and More opens and closes', () => {
            render(<SurfaceBar here="spaces" />)
            // six names, 110px: More (30) + two names (60) = 90; a third makes 120
            expect(shown()).toEqual(['Spaces', 'Studio', 'More'])
            const more = screen.getByRole('button', { name: 'More' })
            expect(more.getAttribute('aria-expanded')).toBe('false')
            fireEvent.click(more)
            expect([...document.querySelectorAll('.sbar-menu a')].map(a => a.textContent)).toEqual(['Nodes', 'Tools', 'Light', 'Wiki'])
            fireEvent.keyDown(window, { key: 'Escape' })
            expect(document.querySelector('.sbar-menu')).toBeNull()
        })

        it('when the row is too full even for More, shows More alone and holds the row open for it', () => {
            // The surface's own control (Desk | Perform) takes 50px of a 40px row.
            restore.forEach(fn => fn()); restore = []
            stub(HTMLElement.prototype, 'offsetWidth', function () {
                if (this.classList.contains('sbar-measure-item')) return 30
                if (this.classList.contains('sbar-extra')) return 50
                return 0
            })
            stub(HTMLElement.prototype, 'clientWidth', function () { return this.classList.contains('sbar-links') ? 40 : 0 })
            render(<SurfaceBar here="studio"><span>Desk | Perform</span></SurfaceBar>)
            expect(shown()).toEqual(['More'])
            // floor = the control (50) + More (30): the place names give way, not the row
            expect(document.querySelector('.sbar-links').style.minWidth).toBe('80px')
        })

        it('lights More when the surface you stand on is behind it', () => {
            render(<SurfaceBar here="wiki" />)
            expect(screen.getByRole('button', { name: 'More' }).className).toContain('is-here')
        })
    })
    describe('Nodes at space level opens the space\'s last project', () => {
        const nodes = (args) => surfaceDestinations({ space: 'lab', ...args }).find(d => d.key === 'raw').href

        it('opens it when the last project belongs to this space', () => {
            expect(nodes({ lastProject: 'alpha' })).toBe('/lab/raw/projects/alpha')
        })
        it('goes to the list when nothing is remembered for this space (another space\'s memory is not passed in)', () => {
            expect(nodes({ lastProject: null })).toBe('/lab/raw/projects')
            expect(nodes({})).toBe('/lab/raw/projects')
        })
        it('goes to the list when the page knows the space\'s projects and the remembered one is gone', () => {
            expect(nodes({ lastProject: 'alpha', knownProjects: ['beta'] })).toBe('/lab/raw/projects')
            expect(nodes({ lastProject: 'alpha', knownProjects: [] })).toBe('/lab/raw/projects')
        })
        it('opens it when the page knows the projects and it is one of them, or does not know them yet', () => {
            expect(nodes({ lastProject: 'alpha', knownProjects: ['alpha', 'beta'] })).toBe('/lab/raw/projects/alpha')
            expect(nodes({ lastProject: 'alpha', knownProjects: null })).toBe('/lab/raw/projects/alpha')
        })
        it('stays on the list when you are on the Nodes surface itself', () => {
            expect(nodes({ lastProject: 'alpha', here: 'raw' })).toBe('/lab/raw/projects')
        })
        it('does not change inside a project, and never changes Studio', () => {
            expect(nodes({ project: 'p1', lastProject: 'alpha' })).toBe('/lab/raw/projects/p1')
            expect(surfaceDestinations({ space: 'lab', lastProject: 'alpha' }).find(d => d.key === 'studio').href).toBe('/lab/studio')
        })
        it('reads this device\'s memory for the bar\'s own space, and for no other', () => {
            window.localStorage.setItem('dii.lastProjectBySpace', JSON.stringify({ lab: 'alpha', other: 'zed' }))
            try {
                render(<SurfaceBar space="lab" />)
                expect(hrefFor('Nodes')).toBe('/lab/raw/projects/alpha')
                document.body.innerHTML = ''
                render(<SurfaceBar space="fresh" />)
                expect(hrefFor('Nodes')).toBe('/fresh/raw/projects')
                document.body.innerHTML = ''
                render(<SurfaceBar space="lab" knownProjects={['beta']} />)
                expect(hrefFor('Nodes')).toBe('/lab/raw/projects')
            } finally {
                window.localStorage.removeItem('dii.lastProjectBySpace')
            }
        })
        it('leaves Tools and Wiki as they were: they hold a project in the tab, so their Nodes opens it', () => {
            render(<SurfaceBar here="wiki" space="lab" project="p1" />)
            expect(hrefFor('Nodes')).toBe('/lab/raw/projects/p1')
        })
        it('falls back to latestProject when no lastProject is remembered for this space', () => {
            expect(nodes({ lastProject: null, latestProject: 'recent-1', knownProjects: ['recent-1', 'old-2'] }))
                .toBe('/lab/raw/projects/recent-1')
            expect(nodes({ lastProject: 'deleted', latestProject: 'recent-1', knownProjects: ['recent-1'] }))
                .toBe('/lab/raw/projects/recent-1')
            expect(nodes({ lastProject: 'alpha', latestProject: 'recent-1', knownProjects: ['alpha', 'recent-1'] }))
                .toBe('/lab/raw/projects/alpha')
        })
    })
})
