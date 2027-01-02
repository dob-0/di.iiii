import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STATUS_WORDS } from './OrderRow.jsx'
import SpaceOrders from './SpaceOrders.jsx'
import { WIKI_ARTICLES } from '../../wiki/wikiContent.js'
import { deleteSpaceOrder, getSpaceOrder, listSpaceOrders, setSpaceOrderStatus, switchSpaceOrders } from '../../services/spaceOrdersApi.js'

vi.mock('../../services/spaceOrdersApi.js', () => ({
    deleteSpaceOrder: vi.fn(),
    getSpaceOrder: vi.fn(),
    listSpaceOrders: vi.fn(),
    setSpaceOrderStatus: vi.fn(),
    switchSpaceOrders: vi.fn()
}))

// The words of the page, each in one place.
const WORDS = {
    readers: /Only people who can edit this space and the admins of this di can read it/,
    note: /only a note/,
    none: 'No orders yet.',
    all: /^All/,
    switch: 'Visitors can send orders',
    off: /^Switched off/,
    private: /^This space is private/,
    remove: 'Delete',
    removeForGood: 'Delete for good',
    older: 'Older orders'
}

const PIC = 'data:image/png;base64,iVBORw0KGgo='
const fox = { name: 'Fox', count: 2, price: 20000, colors: ['#cc3333', '#f2c14e'], pictureCount: 0 }
const order = (number, change = {}) => ({
    id: `id-${number}`, number, code: `FOX-${number}`, items: [fox], total: 40000, currency: 'AMD',
    status: 'new', createdAt: Date.parse('2026-12-25T10:00:00Z'), updatedAt: 1, ...change
})
const answer = (orders, change = {}) => ({
    orders: [...orders],
    before: null,
    counts: Object.fromEntries(Object.keys(STATUS_WORDS).map((status) => [status, orders.filter((one) => one.status === status).length])),
    open: true,
    space: { label: 'Sample Shop', isPublic: true },
    canManage: false,
    ...change
})
const refusal = (status, message) => Object.assign(new Error(message), { status })

const show = async (...answers) => {
    for (const one of answers) listSpaceOrders.mockResolvedValueOnce(one)
    listSpaceOrders.mockResolvedValue(answers.at(-1))
    render(<SpaceOrders spaceId="sample-shop" />)
    await screen.findByText(WORDS.note)
}
const row = (number) => screen.getByRole('heading', { name: `FOX-${number}` }).closest('li')
const button = (name, inside = screen) => inside.getByRole('button', { name })
const click = (element) => act(async () => { fireEvent.click(element) })
const readAgain = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')) })

// Rows come into sight when a test says so. Like a browser, this tells every row
// once at the start that it is not.
const watched = new Map()
const comesIntoSight = (number) => act(async () => { watched.get(row(number))?.([{ isIntersecting: true }]) })

beforeEach(() => {
    vi.resetAllMocks()
    watched.clear()
    vi.stubGlobal('IntersectionObserver', class {
        constructor(tell) { this.tell = tell }
        observe(element) { this.element = element; watched.set(element, this.tell); this.tell([{ isIntersecting: false }]) }
        disconnect() { if (watched.get(this.element) === this.tell) watched.delete(this.element) }
    })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

describe('the orders of a space', () => {
    it('says whose they are, who can read them, and that there are none yet', async () => {
        await show(answer([]))
        expect(screen.getByRole('heading', { level: 1, name: 'Orders' })).toBeTruthy()
        expect(screen.getByText('Space: Sample Shop')).toBeTruthy()
        expect(screen.getByText(WORDS.readers)).toBeTruthy()
        expect(screen.getByText(WORDS.none)).toBeTruthy()
        // The article the link leads to is really there.
        const [, article] = screen.getByRole('link').getAttribute('href').match(/^\/wiki\/(.+)$/)
        expect(WIKI_ARTICLES.map(({ id }) => id)).toContain(article)
    })

    it('shows everything of an order at once: code, status, time, total, items and colours', async () => {
        await show(answer([order(1, { items: [fox, { ...fox, name: 'Bear', count: 1, colors: [] }] })]))
        const { getByText, getByRole, getAllByRole } = within(row(1))
        expect(getByText(STATUS_WORDS.new)).toBeTruthy()
        expect(row(1).querySelector('time').dateTime).toBe('2026-12-25T10:00:00.000Z')
        expect(getByText(/^Total/).textContent).toMatch(/^Total 40\D?000 AMD$/)
        expect(getByText('2 × Fox')).toBeTruthy()
        expect(getByText('1 × Bear')).toBeTruthy()
        // Colours are squares, and words for somebody who does not see them.
        expect(getByRole('img').getAttribute('aria-label')).toContain('#cc3333, #f2c14e')
        expect([...getByRole('img').children].map((square) => square.style.backgroundColor)).toEqual(['rgb(204, 51, 51)', 'rgb(242, 193, 78)'])
        expect(getAllByRole('img')).toHaveLength(1)
        cleanup()
        await show(answer([order(2, { total: null, currency: '' })]))
        expect(within(row(2)).queryByText(/^Total/)).toBeNull()
    })

    it('shows what a page sent as text', async () => {
        const nasty = '<img src=x onerror=alert(1)><b>Fox</b>'
        await show(answer([order(1, { items: [{ ...fox, name: nasty }] })]))
        expect(screen.getByText(`2 × ${nasty}`)).toBeTruthy()
        expect(row(1).querySelector('img, b')).toBeNull()
    })

    it('reads the pictures of an order when its row comes into sight, once, and a click makes one large', async () => {
        const items = [{ ...fox, pictureCount: 2 }, { ...fox, name: 'Bear', pictureCount: 1 }]
        await show(answer([order(2, { items }), order(1)]))
        expect(getSpaceOrder).not.toHaveBeenCalled()
        expect(row(2).querySelectorAll('.order-picture')).toHaveLength(3) // their places are there at once
        getSpaceOrder.mockResolvedValue({ items: [{ pictures: [PIC, PIC] }, { pictures: [PIC] }] })
        await comesIntoSight(1) // has no pictures
        await comesIntoSight(2)
        expect(getSpaceOrder.mock.calls).toEqual([['sample-shop', 'id-2']])
        expect([...row(2).querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual([PIC, PIC, PIC])
        const [first, second] = ['Fox (1 of 2)', 'Fox (2 of 2)'].map((name) => button(name, within(row(2))))
        await click(first)
        expect([first, second].map((one) => one.getAttribute('aria-expanded'))).toEqual(['true', 'false'])
        await click(second)
        expect([first, second].map((one) => one.getAttribute('aria-expanded'))).toEqual(['false', 'true'])
        await click(second)
        expect(second.getAttribute('aria-expanded')).toBe('false')
        await readAgain()
        await comesIntoSight(2)
        expect(getSpaceOrder).toHaveBeenCalledTimes(1)
    })

    it('asks once while the pictures are on their way, and again after a try that failed', async () => {
        await show(answer([order(1, { items: [{ ...fox, pictureCount: 1 }] })]))
        let fail
        getSpaceOrder.mockReturnValueOnce(new Promise((_resolve, reject) => { fail = reject }))
        await comesIntoSight(1)
        await comesIntoSight(1)
        expect(getSpaceOrder).toHaveBeenCalledTimes(1)
        await act(async () => { fail(new Error('no network')) })
        getSpaceOrder.mockResolvedValue({ items: [{ pictures: [PIC] }] })
        await readAgain()
        await comesIntoSight(1)
        expect(row(1).querySelectorAll('img')).toHaveLength(1)
    })

    it('lets an editor set every other status, also back again; the switch and Delete are not theirs', async () => {
        await show(answer([order(1)]), answer([order(1, { status: 'working' })]))
        expect(screen.queryByRole('switch')).toBeNull()
        expect(screen.getByText(new RegExp(`^${WORDS.switch}`))).toBeTruthy()
        expect(screen.queryByRole('button', { name: WORDS.remove })).toBeNull()
        const offered = () => within(row(1)).getAllByRole('button').map((one) => one.textContent)
        expect(offered()).toEqual([STATUS_WORDS.working, STATUS_WORDS.done, STATUS_WORDS.cancelled])
        await click(button(STATUS_WORDS.working, within(row(1))))
        expect(setSpaceOrderStatus.mock.calls).toEqual([['sample-shop', 'id-1', 'working']])
        expect(within(row(1)).getByText(STATUS_WORDS.working).tagName).toBe('P')
        expect(offered()).toEqual([STATUS_WORDS.new, STATUS_WORDS.done, STATUS_WORDS.cancelled])
    })

    it('says what went wrong with a change, and the row can be pressed again', async () => {
        await show(answer([order(1)]))
        setSpaceOrderStatus.mockRejectedValue(new Error('This order is not here any more.'))
        await click(button(STATUS_WORDS.done, within(row(1))))
        expect(screen.getByRole('alert').textContent).toBe('This order is not here any more.')
        expect(button(STATUS_WORDS.done, within(row(1))).disabled).toBe(false)
    })

    it('gives the owner the switch, and says when no order can come in', async () => {
        const shop = { canManage: true, open: false, space: { label: 'Sample Shop', isPublic: false } }
        await show(answer([order(1)], shop), answer([order(1)], { ...shop, open: true }))
        const toggle = screen.getByRole('switch', { name: WORDS.switch })
        expect(toggle.getAttribute('aria-checked')).toBe('false')
        expect(screen.getByText(WORDS.off)).toBeTruthy()
        expect(row(1)).toBeTruthy()
        await click(toggle)
        expect(switchSpaceOrders.mock.calls).toEqual([['sample-shop', true]])
        await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'))
        expect(screen.getByText(WORDS.private)).toBeTruthy()
        expect(screen.queryByText(WORDS.off)).toBeNull()
    })

    it('asks the owner before an order is deleted for good', async () => {
        await show(answer([order(7)], { canManage: true }), answer([], { canManage: true }))
        const question = async () => {
            await click(button(WORDS.remove, within(row(7))))
            return within(await screen.findByRole('alertdialog'))
        }
        const first = await question()
        expect(first.getByText(/FOX-7/)).toBeTruthy()
        await click(first.getAllByRole('button').find((one) => one.textContent !== WORDS.removeForGood))
        expect(deleteSpaceOrder).not.toHaveBeenCalled()
        await click(button(WORDS.removeForGood, await question()))
        expect(deleteSpaceOrder.mock.calls).toEqual([['sample-shop', 'id-7']])
        expect(screen.getByText(WORDS.none)).toBeTruthy()
    })

    it('filters by status, and reads older orders page by page', async () => {
        const counts = { new: 2, working: 0, done: 1, cancelled: 0 }
        const newest = [order(3), order(2, { status: 'done' })]
        listSpaceOrders.mockImplementation(async (_space, { before, status }) => (before
            ? answer([order(1)], { counts })
            : answer(newest.filter((one) => !status || one.status === status), { before: status ? null : 2, counts })))
        render(<SpaceOrders spaceId="sample-shop" />)
        expect((await screen.findByRole('button', { name: WORDS.all })).textContent).toContain('(3)')
        await click(button(WORDS.older))
        expect([3, 2, 1].map((number) => row(number).textContent.includes(`FOX-${number}`))).toEqual([true, true, true])
        expect(screen.queryByRole('button', { name: WORDS.older })).toBeNull()
        // Both pages again with every reading, so nothing gets lost between them.
        listSpaceOrders.mockClear()
        await readAgain()
        expect(listSpaceOrders.mock.calls.map(([, query]) => query)).toEqual([{ status: '' }, { status: '', before: 2 }])
        await click(button(`${STATUS_WORDS.done} (1)`))
        expect(listSpaceOrders).toHaveBeenLastCalledWith('sample-shop', { status: 'done' })
        expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['FOX-2'])
    })

    it('reads the list again every 30 s, not while the tab is hidden', async () => {
        vi.useFakeTimers()
        listSpaceOrders.mockResolvedValue(answer([order(1)]))
        await act(async () => { render(<SpaceOrders spaceId="sample-shop" />) })
        listSpaceOrders.mockResolvedValue(answer([order(2), order(1)]))
        await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
        expect(listSpaceOrders).toHaveBeenCalledTimes(2)
        expect(row(2)).toBeTruthy()
        const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
        await act(async () => { await vi.advanceTimersByTimeAsync(90_000) })
        expect(listSpaceOrders).toHaveBeenCalledTimes(2)
        hidden.mockRestore()
    })

    it('never puts an older answer over a newer one', async () => {
        await show(answer([order(1)]))
        const slow = Promise.withResolvers()
        listSpaceOrders.mockReturnValueOnce(slow.promise)
        await readAgain()
        listSpaceOrders.mockResolvedValue(answer([order(2), order(1)]))
        await readAgain()
        await act(async () => { slow.resolve(answer([order(1)])) })
        expect(row(2)).toBeTruthy()
    })

    it('takes the list off the screen when the right to read it is gone, and keeps it when only the network is', async () => {
        await show(answer([order(1)]))
        listSpaceOrders.mockRejectedValue(new Error('no network'))
        await readAgain()
        expect(screen.getByRole('alert').textContent).toBe('no network')
        expect(row(1)).toBeTruthy()
        for (const status of [401, 403, 404]) {
            listSpaceOrders.mockResolvedValue(answer([order(1)]))
            await readAgain()
            expect(row(1)).toBeTruthy()
            listSpaceOrders.mockRejectedValue(refusal(status, 'Not for you.'))
            await readAgain()
            expect(screen.getByRole('alert').textContent).toBe('Not for you.')
            expect(document.body.textContent).not.toContain('FOX-')
        }
    })
})
