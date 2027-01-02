import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PhoneBar, { STRO_LINK } from './PhoneBar.jsx'
import SurfaceBar from './SurfaceBar.jsx'
import NotFoundExits from './NotFoundExits.jsx'
import { useOfferAccount } from './accountDoor.js'
import { addSpace, phoneParts } from './phoneParts.js'
import { PHONE_QUERY } from '../hooks/usePhone.js'
import { appNavigate } from '../utils/appNavigate.js'

vi.mock('../utils/appNavigate.js', () => ({ appNavigate: vi.fn(), setAppNavigate: () => {} }))
const session = vi.hoisted(() => ({ loading: false, error: null, canCreateSpace: true }))
vi.mock('../hooks/useAuthSession.js', () => ({ default: () => session }))
vi.mock('../hooks/useLocalInstall.js', () => ({ default: () => ({ isLocal: true }) }))

const words = (name) => [...screen.getByRole('navigation', { name }).children].map((part) => part.textContent)
const more = () => screen.getByRole('button', { name: 'More' })
const asApp = (agent) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent)

let asked
const beWide = (wide) => {
    asked = new Set()
    let matches = !wide
    window.matchMedia = (query) => ({
        get matches() { return query === PHONE_QUERY && matches },
        addEventListener: (_, tell) => asked.add(tell),
        removeEventListener: (_, tell) => asked.delete(tell)
    })
    return (now) => { matches = now; asked.forEach((tell) => tell()) }
}

beforeEach(() => appNavigate.mockClear())
afterEach(() => {
    delete window.matchMedia
    vi.restoreAllMocks()
})

describe('the phone\'s one bar', () => {
    it('tells the page it is there only while it is drawn', () => {
        const root = document.documentElement
        const { unmount } = render(<PhoneBar items={[addSpace]} over />)
        expect([...root.classList]).toEqual(expect.arrayContaining(['has-phone-bar', 'phone-bar-over']))
        unmount()
        expect(root.className).not.toMatch(/phone-bar/)
    })

    it('opens More, and closes it on a choice, on Escape and on a press beside it', () => {
        const onPress = vi.fn()
        render(<PhoneBar items={[]} more={[{ key: 'help', label: 'Help', onPress }]} facts="di.iiii v1" />)
        fireEvent.click(more())
        expect(words('More')).toEqual(['Help', 'di.iiii v1'])
        fireEvent.click(screen.getByRole('button', { name: 'Help' }))
        expect(onPress).toHaveBeenCalledTimes(1)
        expect(more()).toHaveAttribute('aria-expanded', 'false')
        for (const away of [() => fireEvent.keyDown(window, { key: 'Escape' }), () => fireEvent.pointerDown(document.body)]) {
            fireEvent.click(more())
            expect(more()).toHaveAttribute('aria-expanded', 'true')
            away()
            expect(more()).toHaveAttribute('aria-expanded', 'false')
        }
    })

    it('closes More on a phone\'s own back, and asks for it only while More is open', () => {
        const open = new Set()
        vi.stubGlobal('CloseWatcher', class { constructor() { open.add(this) } destroy() { open.delete(this) } })
        render(<PhoneBar items={[]} more={[{ key: 'help', label: 'Help' }]} />)
        expect(open.size).toBe(0)
        fireEvent.click(more())
        act(() => [...open][0].onclose())
        expect(more()).toHaveAttribute('aria-expanded', 'false')
        expect(open.size).toBe(0)
        vi.unstubAllGlobals()
    })

    it('a place inside di.iiii opens without leaving the page; any other is an ordinary link', () => {
        render(<PhoneBar items={[{ key: 'a', label: 'Spaces', href: '/spaces', inApp: true }, { key: 'b', label: 'Light', href: '/light/' }]} />)
        fireEvent.click(screen.getByText('Spaces'))
        expect(appNavigate).toHaveBeenCalledWith('/spaces')
        const stay = (event) => event.preventDefault()
        document.addEventListener('click', stay)
        fireEvent.click(screen.getByText('Light'))
        document.removeEventListener('click', stay)
        expect(appNavigate).toHaveBeenCalledTimes(1)
    })

    it('shows a page\'s row over the bar from the start, and its word folds it', () => {
        render(<PhoneBar items={[{ key: 'move', label: 'Move', row: <button type="button">Walk</button> }]} more={[addSpace]} />)
        const move = screen.getByRole('button', { name: 'Move' })
        expect(move).toHaveAttribute('aria-expanded', 'true')
        expect(screen.getByRole('button', { name: 'Walk' })).toBeInTheDocument()
        fireEvent.click(move)
        expect(screen.queryByRole('button', { name: 'Walk' })).toBeNull()
    })

    it('with nothing behind it there is no More, and a bare one is the row alone', () => {
        render(<PhoneBar bare items={[{ key: 'move', label: 'Move', row: 'Walk' }]} />)
        expect(screen.queryByRole('navigation')).toBeNull()
        expect(screen.getByRole('group', { name: 'Move' })).toHaveTextContent('Walk')
    })

    it('has no + for a person who may not make a space, and keeps the last answer while the next page asks', () => {
        const bar = () => render(<PhoneBar items={[addSpace]} more={[{ key: 'help', label: 'Help' }]} />)
        session.canCreateSpace = false
        bar().unmount()
        session.loading = true
        const { unmount } = bar()
        expect(words('Phone bar')).toEqual(['More'])
        unmount()
        Object.assign(session, { loading: false, canCreateSpace: true })
        bar()
        expect(words('Phone bar')).toEqual(['+', 'More'])
    })

    it('opens with More open when the app\'s own strip asks for it', () => {
        window.history.replaceState(null, '', '#more')
        render(<PhoneBar items={[addSpace]} more={[{ key: 'help', label: 'Help' }]} />)
        window.history.replaceState(null, '', window.location.pathname)
        expect(more()).toHaveAttribute('aria-expanded', 'true')
        fireEvent.keyDown(window, { key: 'Escape' })
        expect(more()).toHaveAttribute('aria-expanded', 'false')
    })

    it('keeps the account button behind More while a page has one', () => {
        const open = vi.fn()
        const Account = () => { useOfferAccount(open); return null }
        const { rerender } = render(<><Account /><PhoneBar more={[addSpace]} /></>)
        fireEvent.click(more())
        fireEvent.click(screen.getByRole('button', { name: 'Account' }))
        expect(open).toHaveBeenCalledTimes(1)
        rerender(<PhoneBar more={[addSpace]} />)
        fireEvent.click(more())
        expect(screen.queryByRole('button', { name: 'Account' })).toBeNull()
    })

    it('has di.stro as its last word only inside the iiii app', () => {
        const { rerender } = render(<PhoneBar items={[addSpace]} more={[addSpace]} />)
        expect(words('Phone bar')).toEqual(['+', 'More'])
        asApp('Mozilla/5.0 (Linux; Android 14) Chrome/130 iiii-app/0.2.0')
        rerender(<PhoneBar items={[addSpace]} more={[addSpace]} />)
        expect(words('Phone bar')).toEqual(['+', 'More', 'di.stro'])
        expect(screen.getByText('di.stro')).toHaveAttribute('href', STRO_LINK)
    })
})

describe('what stands on it', () => {
    const destinations = ['Spaces', 'Studio', 'Tools', 'Wiki'].map((label) => ({ key: label.toLowerCase(), label, href: `/${label.toLowerCase()}` }))
    const labels = ({ items, more: behind }) => [items.map((item) => item.label), behind.map((item) => item.label)]

    it('Spaces, Tools and + when a page says nothing of its own; each place once', () => {
        expect(labels(phoneParts({ destinations }))).toEqual([['Spaces', 'Tools', '+'], ['Studio', 'Wiki']])
    })

    it('a page\'s own two, its own + or none', () => {
        const edit = { key: 'edit', label: 'Edit' }
        expect(labels(phoneParts({ destinations, own: { items: [edit], more: [{ key: 'chat', label: 'Chat' }] } })))
            .toEqual([['Spaces', 'Edit'], ['Chat', 'Studio', 'Tools', 'Wiki']])
        expect(labels(phoneParts({ destinations, own: { add: null } }))[0]).toEqual(['Spaces', 'Tools'])
    })

    it('a tool that fills the bar sends Spaces behind More, first of the places', () => {
        const own = { full: true, items: ['Create', 'Objects', 'Scene'].map((label) => ({ key: label, label })) }
        expect(labels(phoneParts({ destinations, own }))).toEqual([['Create', 'Objects', 'Scene'], ['Spaces', 'Studio', 'Tools', 'Wiki']])
    })

    it('a machine of your own adds its wifi, joining, settings and the tour', () => {
        expect(labels(phoneParts({ destinations, isLocalInstall: true }))[1]).toEqual(['Studio', 'Wiki', 'Wifi', 'Join', 'Admin', 'What is di.iiii?'])
    })
})

describe('the top bar on a phone', () => {
    it('gives its places to the thumb and takes them back on a wide screen', () => {
        const turn = beWide(false)
        render(<SurfaceBar here="wiki" />)
        expect(document.querySelector('.sbar-links .sbar-link')).toBeNull()
        expect(words('Phone bar')).toEqual(['Spaces', 'Tools', '+', 'More'])
        act(() => turn(false))
        expect(screen.queryByRole('navigation', { name: 'Phone bar' })).toBeNull()
        expect(document.querySelector('.sbar-links .sbar-link')).toBeTruthy()
    })

    it('names the project alone; its space is the first place behind More', () => {
        beWide(false)
        render(<SurfaceBar space="jam" project="A long name of a project" />)
        expect(screen.getByRole('navigation', { name: 'di.iiii' })).not.toHaveTextContent('jam')
        fireEvent.click(more())
        expect(words('More')[0]).toBe('jam')
    })

    it('a page with a head of its own gets the bar alone, and nothing at all on a wide screen', () => {
        const turn = beWide(false)
        render(<SurfaceBar phoneOnly here="admin" />)
        expect(screen.queryByRole('navigation', { name: 'di.iiii' })).toBeNull()
        expect(words('Phone bar')).toContain('Spaces')
        act(() => turn(false))
        expect(document.querySelector('nav')).toBeNull()
    })

    it('stays on a lost address', () => {
        beWide(false)
        render(<NotFoundExits />)
        expect(words('Phone bar')).toEqual(['Spaces', 'Tools', '+', 'More'])
    })

    it('a page shown inside another page is not a phone, however narrow', () => {
        beWide(false)
        vi.spyOn(window, 'top', 'get').mockReturnValue({})
        render(<SurfaceBar here="wiki" />)
        expect(screen.queryByRole('navigation', { name: 'Phone bar' })).toBeNull()
    })
})
