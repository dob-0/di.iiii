// @vitest-environment node
//
// The buyer's page, run as a browser would run it: where the claim secret is
// kept, when it leaves the address, and what is said without it.

import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const { RECEIPT_HTML } = createRequire(import.meta.url)('./editions/receiptPage.js')
const ID = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const CLAIM = 'k'.repeat(43)
const ADDRESS = `http://di.example/serverXR/api/editions/orders/${ID}/receipt`
const ORDER = { orderId: ID, state: 'waiting', title: 'Test Cube', editionSize: 50, copyNumber: null, priceUsdc: 12_500_000, payUrl: 'https://pay.example/charge/1' }

const pages = []
afterEach(() => { for (const page of pages.splice(0)) page.window.close() })

// `storage`: what this browser kept before; null = it refuses storage.
const open = async (address, { storage = {}, order = ORDER } = {}) => {
    const asked = []
    const copied = []
    const page = new JSDOM(RECEIPT_HTML, { url: address, runScripts: 'dangerously', pretendToBeVisual: true, beforeParse: (window) => {
        if (storage) for (const [key, value] of Object.entries(storage)) window.localStorage.setItem(key, value)
        else Object.defineProperty(window, 'localStorage', { get() { throw new window.DOMException('no', 'SecurityError') } })
        Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: async (text) => { copied.push(text) } } })
        window.fetch = async (_url, { headers }) => {
            asked.push(headers['X-Edition-Claim'])
            return headers['X-Edition-Claim'] === CLAIM ? { ok: true, status: 200, json: async () => order } : { ok: false, status: 404 }
        }
    } })
    pages.push(page)
    const $ = (id) => page.window.document.getElementById(id)
    await vi.waitFor(() => expect($('name').textContent).not.toBe('One moment'))
    return {
        $, asked, copied, window: page.window,
        shown: () => ['pay', 'file', 'copy', 'contact', 'price'].filter((id) => !$(id).hidden),
        kept: () => ({ ...page.window.localStorage })
    }
}

describe('the receipt page', () => {
    it('first visit: title, price and one button; the secret is kept, and stays in the address until paid', async () => {
        const page = await open(`${ADDRESS}#${CLAIM}`)
        expect(page.$('name').textContent).toBe('Test Cube')
        expect(page.$('price').textContent).toBe('12.50 USDC')
        expect(page.shown()).toEqual(['pay', 'price'])
        expect(page.$('pay').textContent).toBe('Go to payment')
        expect(page.$('pay').target).toBe('')
        expect(page.kept()).toEqual({ [`di-edition:${ID}`]: CLAIM })
        expect(page.window.location.hash).toBe(`#${CLAIM}`)
    })

    it('back from MoonPay without the secret in the address: it is taken from storage', async () => {
        const page = await open(ADDRESS, { storage: { [`di-edition:${ID}`]: CLAIM, [`di-edition:${ID}:paying`]: '1' } })
        expect(page.asked).toEqual([CLAIM])
        expect(page.$('label').textContent).toBe('Waiting for payment')
        expect(page.$('text').textContent).toContain('do not pay again')
    })

    it('back in another browser: says to open the first address, asks nothing and tells nothing', async () => {
        const other = { 'di-edition:bbbbbbbbbbbbbbbbbbbbbbbb': 'z'.repeat(43) }
        const page = await open(ADDRESS, { storage: other })
        expect(page.$('name').textContent).toBe('Open the address you started from')
        expect(page.asked).toEqual([])
        expect(page.shown()).toEqual([])
        const said = ['label', 'name', 'price', 'text', 'note', 'order'].map((id) => page.$(id).textContent).join(' ')
        expect(said).not.toMatch(/Test Cube|USDC|aaaa|paid|sold/i)
        expect(page.kept()).toEqual(other)
    })

    it('a wrong secret says the same and is not kept; one this browser knows is used instead', async () => {
        const wrong = 'w'.repeat(43)
        const page = await open(`${ADDRESS}#${wrong}`)
        expect(page.$('name').textContent).toBe('Open the address you started from')
        expect(page.$('order').textContent).toBe('')
        expect(page.kept()).toEqual({})
        const known = await open(`${ADDRESS}#${wrong}`, { storage: { [`di-edition:${ID}`]: CLAIM } })
        expect(known.asked).toEqual([wrong, CLAIM])
        expect(known.$('name').textContent).toBe('Test Cube')
    })

    it('paid: the address is cleaned, and Copy my receipt link gives the whole one', async () => {
        const page = await open(`${ADDRESS}#${CLAIM}`, { order: { ...ORDER, state: 'paid', copyNumber: 3 } })
        expect(page.$('name').textContent).toBe('Test Cube, 3 of 50')
        expect(page.shown()).toEqual(['file', 'copy'])
        expect(page.window.location.href).toBe(ADDRESS)
        expect(page.$('claim').value).toBe(CLAIM)
        page.$('copy').click()
        await vi.waitFor(() => expect(page.copied).toEqual([`${ADDRESS}#${CLAIM}`]))
    })

    const SAID = { refund: 'Sold out', review: 'Payment does not match', refunded: 'Refunded', expired: 'Payment page closed' }
    it.each(Object.entries(SAID))('%s without a contact: promises nobody, and says what to keep', async (state, label) => {
        const page = await open(`${ADDRESS}#${CLAIM}`, { order: { ...ORDER, state } })
        expect(page.$('label').textContent).toBe(label)
        expect(page.shown()).toEqual(['copy'])
        expect(page.$('text').textContent).toMatch(/Keep your receipt link and order number\.$/)
        expect(page.$('text').textContent).not.toMatch(/person|will refund/)
        expect(page.$('order').textContent).toBe(`Order ${ID}`)
    })

    it.each(Object.keys(SAID))('%s with a contact: one link to it', async (state) => {
        const mail = await open(`${ADDRESS}#${CLAIM}`, { order: { ...ORDER, state, contact: 'shop@example.com' } })
        expect(mail.shown()).toEqual(['copy', 'contact'])
        expect([mail.$('contact').getAttribute('href'), mail.$('contact').textContent]).toEqual(['mailto:shop@example.com', 'Write to shop@example.com'])
        const web = await open(`${ADDRESS}#${CLAIM}`, { order: { ...ORDER, state, contact: 'https://example.com/help' } })
        expect([web.$('contact').getAttribute('href'), web.$('contact').textContent]).toEqual(['https://example.com/help', 'Contact the seller'])
    })

    it('storage refused: the first visit works, warns before paying, and the address keeps the secret', async () => {
        const page = await open(`${ADDRESS}#${CLAIM}`, { storage: null })
        expect(page.shown()).toEqual(['pay', 'copy', 'price'])
        expect(page.$('text').textContent).toContain('copy your receipt link before you pay')
        const paid = await open(`${ADDRESS}#${CLAIM}`, { storage: null, order: { ...ORDER, state: 'paid', copyNumber: 1 } })
        expect(paid.shown()).toEqual(['file', 'copy'])
        expect(paid.window.location.hash).toBe(`#${CLAIM}`)
    })
})
