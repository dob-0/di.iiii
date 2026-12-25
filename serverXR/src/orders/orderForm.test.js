// @vitest-environment node

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const sharp = require('sharp')
const { checkPictures, readOrder } = require('./orderForm.js')

const PIC = 'data:image/webp;base64,UklGRg=='
const fox = { name: 'Fox', count: 1 }
const order = (change = {}) => ({ code: 'FOX-1234', items: [fox], ...change })
const withItem = (change) => order({ items: [{ ...fox, ...change }] })

const refusalOf = (body) => {
  try { readOrder(body) } catch (error) { return { status: error.status, code: error.code, message: error.message } }
  return null
}
const codeOf = (body) => refusalOf(body)?.code ?? null

describe('what an order may hold', () => {
  it('is a code and what was ordered', () => {
    const item = { name: 'Fox', count: 99, price: 3000.5, colors: ['#cc3333', '#00FF00'], pictures: [PIC, PIC, PIC, PIC] }
    const read = readOrder({ code: 'FOX-1234', items: [item, fox], total: 0, currency: 'AMD' })
    expect({ ...read, payload: JSON.parse(read.payload) }).toEqual({
      code: 'FOX-1234',
      payload: { items: [item, { name: 'Fox', count: 1, price: null, colors: [], pictures: [] }], total: 0, currency: 'AMD' },
      pictures: [PIC, PIC, PIC, PIC]
    })
    expect(JSON.parse(readOrder(order()).payload)).toMatchObject({ total: null, currency: '' })
  })

  it('has no field for a person or a note: any other field is refused and named, also an empty one, also in an item', () => {
    for (const field of ['name', 'email', 'phone', 'telegram', 'note', 'key', 'Code', '__proto__']) {
      for (const value of ['Ani Example', '', null]) {
        const sent = JSON.stringify(order()).replace('{', `{"${field}":${JSON.stringify(value)},`)
        expect(refusalOf(JSON.parse(sent))).toEqual({ status: 400, code: 'unknown_field', message: `An order cannot have the field "${field}", only code, items, total, currency.` })
      }
    }
    for (const field of ['label', 'email', 'Count', '__proto__']) {
      const sent = JSON.stringify(order()).replace('[{', `[{"${field}":"Ani Example",`)
      expect(refusalOf(JSON.parse(sent))).toEqual({ status: 400, code: 'unknown_field', message: `An item cannot have the field "${field}", only name, count, price, colors, pictures.` })
    }
    expect(refusalOf(order({ ['x'.repeat(5000)]: 1 })).message.length).toBeLessThan(130)
  })

  it('must be a JSON object', () => {
    for (const body of [undefined, null, 'order', 7, [order()]]) expect(codeOf(body)).toBe('bad_request')
  })

  it('needs a code of 3 to 20 capital letters, digits or -', () => {
    for (const code of ['A1B', '7-X', 'UT-2K9PX', 'A'.repeat(20)]) expect(codeOf(order({ code })), code).toBeNull()
    for (const code of [undefined, '', 'AB', 'A'.repeat(21), '-AB', 'fox-1234', 'FOX 1234', 'FOX_1234', 'FOX-1234\n', '\u0554\u0531\u0532', 1234, null, ['FOX-1234'], {}]) {
      expect(codeOf(order({ code })), JSON.stringify(code)).toBe('bad_code')
    }
  })

  it.each([
    ['name', [undefined, '', ' ', 'x'.repeat(81), 'Fox\nAni', 5, null, ['Fox'], { of: 'Fox' }]],
    ['count', [undefined, 0, 100, 1.5, -1, '1', null, true, [1]]],
    ['price', [-1, '3000', Infinity, true, [1], {}]],
    ['colors', [null, '#cc3333', ['red'], ['#c33'], ['#cc33334'], ['url(//evil.example)'], [['#cc3333']], [7], Array(13).fill('#cc3333')]],
    ['pictures', [null, PIC, ['https://evil.example/x.png'], ['data:image/svg+xml;base64,PHN2Zz4='], ['data:image/gif;base64,R0lGODlh'], [[PIC]], Array(5).fill(PIC)]]
  ])('refuses an item with a wrong %s, and names it', (field, values) => {
    for (const value of values) {
      const no = refusalOf(withItem({ [field]: value }))
      expect(no, JSON.stringify(value)).toMatchObject({ status: 400, code: 'bad_items' })
      expect(no.message).toMatch(new RegExp(`^The ${field} of an item must`))
    }
  })

  it('takes a product name in any script, up to 80 characters', () => {
    const words = ['Նապո', 'Лисёнок, 2', 'Crème brûlée', 'Phở Việt', '<b>Fox</b>', 'x'.repeat(80)]
    // The same words with every accent as a mark of its own, as some programs send them.
    const inParts = words.map((word) => word.normalize('NFD'))
    // Hebrew with its points, Burmese with 4 marks on one letter, a family, a key.
    const others = ['\u05e9\u05c1\u05b8\u05dc\u05d5\u05b9\u05dd', '\u1019\u103c\u102d\u102f\u1037', '\u{1f469}\u200d\u{1f467}\u200d\u{1f466}', '1\ufe0f\u20e3']
    for (const name of [...words, ...inParts, ...others]) {
      expect(JSON.parse(readOrder(withItem({ name })).payload).items[0].name).toBe(name)
    }
  })

  it('refuses a name that turns the text around it or climbs out of its line', () => {
    const tower = (height) => `Fo${'\u0301'.repeat(height)}x`
    expect(codeOf(withItem({ name: tower(4) }))).toBeNull()
    for (const name of ['Fox \u202e0003', '\u2067Fox', 'Fox\u200f', '\u061cFox', 'Fox\u2028Ani', tower(5), `Fo${'\u0301\u200d'.repeat(3)}x`]) {
      expect(refusalOf(withItem({ name })), JSON.stringify(name)).toEqual({ status: 400, code: 'bad_items', message: 'The name of an item must be plain text of 1 to 80 characters, on one line.' })
    }
  })

  it('needs 1 to 30 items, a total that is a number or null, a currency of 3 capital letters', () => {
    for (const items of [undefined, null, [], {}, 'Fox', ['Fox'], [null], [[fox]], Array(31).fill(fox)]) expect(codeOf(order({ items })), JSON.stringify(items)).toBe('bad_items')
    expect(codeOf(order({ items: Array(30).fill(fox) }))).toBeNull()
    for (const total of ['3000', -1, Infinity, {}]) expect(codeOf(order({ total }))).toBe('bad_total')
    for (const total of [null, 0, 10500]) expect(codeOf(order({ total }))).toBeNull()
    for (const currency of ['', 'amd', 'AM', 'DRAM', null, ['AMD']]) expect(codeOf(order({ currency })), JSON.stringify(currency)).toBe('bad_currency')
  })

  it('has room for 60000 characters', () => {
    const start = 'data:image/webp;base64,UklGR'
    const room = 60000 - readOrder(withItem({ pictures: [start] })).payload.length
    expect(codeOf(withItem({ pictures: [start + 'A'.repeat(room)] }))).toBeNull()
    expect(refusalOf(withItem({ pictures: [start + 'A'.repeat(room + 1)] }))).toMatchObject({ status: 413, code: 'too_large' })
  })
})

describe('the pictures of an order, before it is taken', () => {
  const picture = async (width, height, type = 'webp', options = { lossless: true, effort: 0 }) => {
    const bytes = await sharp({ create: { width, height, channels: 3, background: '#cc3333' } }).toFormat(type, options).toBuffer()
    return `data:image/${type};base64,${bytes.toString('base64')}`
  }
  const check = async (...pictures) => {
    try { await checkPictures(pictures) } catch (error) { return error.code }
    return null
  }

  it('may be a png, a jpeg or a webp', async () => {
    expect(await check(await picture(400, 400, 'png', {}), await picture(400, 400, 'jpeg', {}), await picture(400, 400))).toBeNull()
    expect(await check()).toBeNull()
  })

  it('cannot open into something that fills a phone, however few characters they have', async () => {
    const huge = await picture(8000, 8000)
    expect(huge.length).toBeLessThan(100)
    expect(await check(huge)).toBe('too_large')
    // Together, not one by one: two of 2000 x 2000 are 8 million pixels.
    const [big, small] = [await picture(2000, 2000), await picture(1, 1)]
    expect(await check(big, big)).toBeNull()
    expect(await check(big, big, small)).toBe('too_large')
  })

  it('may not move: nothing can flash in the list', async () => {
    const frames = await Promise.all(['#000000', '#ffffff'].map((background) => sharp({ create: { width: 40, height: 40, channels: 3, background } }).png().toBuffer()))
    const webp = await sharp(frames, { join: { animated: true } }).webp().toBuffer()
    // The chunk by which a png says that it has 2 frames, after its size (33 bytes).
    const twoFrames = Buffer.from('000000086163544c0000000200000000f38d9370', 'hex')
    const png = Buffer.concat([frames[0].subarray(0, 33), twoFrames, frames[0].subarray(33)])
    for (const [type, bytes] of [['webp', webp], ['png', png]]) {
      const moving = `data:image/${type};base64,${bytes.toString('base64')}`
      await expect(checkPictures([moving]), type).rejects.toMatchObject({ status: 400, code: 'bad_picture', message: 'One of the pictures moves. Please use a still one.' })
    }
  })

  it('must be what they say', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>').toString('base64')
    for (const wrong of [PIC, 'data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,AAAA', `data:image/png;base64,${svg}`]) {
      expect(await check(wrong), wrong).toBe('bad_picture')
    }
  })
})
