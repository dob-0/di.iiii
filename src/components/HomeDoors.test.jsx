// The buttons a person adds to di's home page, on both homes. A page test in jsdom: the server is
// a list in memory. What it guards: nobody who may not see them gets as much as a "+", and a door
// is an ordinary link that leaves in the same tab without telling the other side where it came from.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../studio/components/SpaceHub.jsx', () => ({ default: ({ homeDoors }) => <div data-testid="space-hub">{homeDoors.doors?.map((door) => door.name)}</div> }))
vi.mock('../services/serverSpaces.js', () => ({ listServerSpaces: () => Promise.resolve([]) }))
const apiFetch = vi.hoisted(() => vi.fn())
vi.mock('../services/apiClient.js', () => ({ apiFetch }))

import LocalHome from '../landing/LocalHome.jsx'
import { HomeDoorLinks, HomeDoorsPanel, useHomeDoors } from './HomeDoors.jsx'

const LAMP = { id: 'd1', name: 'Lamp', address: 'http://192.0.2.5:8080/?key=zz-test' }
let doors
const refuse = (status, data) => Object.assign(new Error(data.error), { status, data })

beforeEach(() => {
    doors = [LAMP]
    apiFetch.mockReset()
    apiFetch.mockImplementation(async (path, { method = 'GET', body } = {}) => {
        if (path === '/api/home-doors' && method === 'POST') {
            if (body.name === 'Lamp') throw refuse(409, { error: 'name-taken', message: 'There is already a button with that name.' })
            doors = [...doors, { id: `d${doors.length + 1}`, ...body }]
        } else if (method === 'DELETE') {
            doors = doors.filter((d) => path !== `/api/home-doors/${d.id}`)
        }
        return { doors }
    })
})

function Home({ allowed = true }) {
    const home = useHomeDoors(allowed)
    return <><HomeDoorLinks home={home} className="row-look" /><HomeDoorsPanel home={home} /></>
}
const plus = () => screen.findByRole('button', { name: 'Add a button' })
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('the doors', () => {
    it('each is a plain same-tab link, in the look of its row, and then a "+"', async () => {
        render(<Home />)
        const link = await screen.findByRole('link', { name: 'Lamp' })
        expect(link).toHaveAttribute('href', LAMP.address)
        expect(link).toHaveAttribute('rel', 'noreferrer')
        expect(link).not.toHaveAttribute('target')
        expect(link).toHaveClass('row-look')
        expect(await plus()).toHaveAttribute('title', 'Add a button')
    })

    it.each([
        ['refused', () => Promise.reject(refuse(403, { error: 'owner-only' }))],
        ['not there (an older server)', () => Promise.reject(refuse(404, { error: 'Not found' }))],
        ['something else', () => Promise.resolve({ guest: {} })],
        ['nothing', () => Promise.resolve(undefined)]
    ])('draws nothing at all when the answer is %s', async (_, answer) => {
        apiFetch.mockImplementation(answer)
        const { container } = render(<Home />)
        await act(async () => {})
        expect(container).toBeEmptyDOMElement()
    })

    it('does not even ask for a person who may not see them', async () => {
        const { container } = render(<Home allowed={false} />)
        await act(async () => {})
        expect(apiFetch).not.toHaveBeenCalled()
        expect(container).toBeEmptyDOMElement()
    })

    it('adds one: the form sends name and address, closes, and the button is there', async () => {
        render(<Home />)
        fireEvent.click(await plus())
        expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled()
        type('Name', 'Radio')
        type('Address', 'https://example.com/')
        fireEvent.click(screen.getByRole('button', { name: 'Add' }))
        expect(await screen.findByRole('link', { name: 'Radio' })).toHaveAttribute('href', 'https://example.com/')
        expect(apiFetch).toHaveBeenCalledWith('/api/home-doors', { method: 'POST', body: { name: 'Radio', address: 'https://example.com/' } })
        expect(screen.queryByRole('region', { name: 'Add a button' })).toBeNull()
    })

    it('on a hosted di the form says that every admin sees them; at home it does not', async () => {
        const { unmount } = render(<Home />)
        fireEvent.click(await plus())
        expect(screen.queryByText(/Every admin/)).toBeNull()
        unmount()
        apiFetch.mockImplementation(async () => ({ doors, shared: true }))
        render(<Home />)
        fireEvent.click(await plus())
        expect(screen.getByText('Every admin of this di sees these buttons and their addresses.')).toBeInTheDocument()
    })

    it('a refusal is said in words, and what was typed stays', async () => {
        render(<Home />)
        fireEvent.click(await plus())
        type('Name', 'Lamp')
        type('Address', 'https://example.com/')
        fireEvent.click(screen.getByRole('button', { name: 'Add' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('There is already a button with that name.')
        expect(screen.getByLabelText('Address')).toHaveValue('https://example.com/')
    })

    it('removes one on the second press, and shows its address without the secret part', async () => {
        render(<Home />)
        fireEvent.click(await plus())
        const panel = screen.getByRole('region', { name: 'Add a button' })
        expect(panel).toHaveTextContent('http://192.0.2.5:8080/?…')
        expect(panel.innerHTML).not.toContain('zz-test')
        fireEvent.click(within(panel).getByRole('button', { name: 'Remove Lamp' }))
        expect(doors).toHaveLength(1)
        fireEvent.click(within(panel).getByRole('button', { name: 'Yes, remove Lamp' }))
        await waitFor(() => expect(screen.queryByRole('link', { name: 'Lamp' })).toBeNull())
        expect(doors).toEqual([])
    })
})

describe('on the local home', () => {
    it('the doors stand in the bar, after the built-in ones, and not a second time in Spaces', async () => {
        render(<LocalHome />)
        const link = await screen.findByRole('link', { name: 'Lamp' })
        const bar = document.querySelector('.lh-doors')
        expect(bar).toContainElement(link)
        expect([...bar.children].slice(-3).map((el) => el.textContent)).toEqual(['What is di.iiii?', 'Lamp', '+'])
        // handed over, so Spaces asks for nothing itself and a phone can have them behind More
        expect(screen.getByTestId('space-hub')).toHaveTextContent('Lamp')
    })
})
