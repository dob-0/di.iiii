import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WIKI_ARTICLES } from './wikiContent.js'

const { readOrder } = createRequire(import.meta.url)('../../serverXR/src/orders/orderForm.js')

// The example in "Orders from visitors" is there to be pasted into a page, so it
// has to work as it stands: a clear yes, a clear no, and "not sent" without an answer.
const example = WIKI_ARTICLES.find(({ id }) => id === 'orders').body
    .find((block) => typeof block === 'string' && block.includes('<script>'))

const answer = () => document.getElementById('answer').textContent
const says = (body) => async () => ({ json: async () => body })
const press = async () => {
    document.getElementById('order').click()
    expect(answer()).toBe('Sending…')
    await vi.waitFor(() => expect(answer()).not.toBe('Sending…'))
}
const sent = (n) => JSON.parse(fetch.mock.calls[n][1].body)

beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    document.body.innerHTML = example
    new Function(example.match(/<script>([\s\S]*)<\/script>/)[1])()
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })

describe('the example page of the wiki', () => {
    it('sends an order the server takes, and says the code only after a yes', async () => {
        fetch.mockImplementation(says({ ok: true, number: 12 }))
        await press()
        expect(fetch).toHaveBeenCalledWith('/serverXR/api/spaces/my-space/orders', expect.objectContaining({ method: 'POST' }))
        const { code } = readOrder(sent(0))
        expect(answer()).toBe(`Sent. Now write to us with the code ${code}.`)
    })

    it('says not sent, and why', async () => {
        fetch.mockImplementation(says({ ok: false, code: 'no_orders_here', error: 'Orders cannot be sent here.' }))
        await press()
        expect(answer()).toBe('Not sent. Orders cannot be sent here.')
    })

    it('says not sent without an answer, and sends the same order again', async () => {
        fetch.mockRejectedValue(new TypeError('no network'))
        await press()
        expect(answer()).toBe('Not sent. Please check your connection and press the button again.')
        await press()
        expect(sent(1)).toEqual(sent(0))
    })
})
