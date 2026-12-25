'use strict'
// Unit tests of unsaved.js with stand-in pages, no Electron.
const test = require('node:test')
const assert = require('node:assert/strict')
const { hasUnsaved, createLeaveAsk, AGAIN_MS } = require('../src/unsaved')

const frame = (answer) => ({ executeJavaScript: () => (typeof answer === 'function' ? answer() : Promise.resolve(answer)) })
const contents = (...frames) => ({ isDestroyed: () => false, isCrashed: () => false, mainFrame: { framesInSubtree: frames } })
const event = () => { const e = { prevented: false, preventDefault: () => { e.prevented = true } }; return e }

test('hasUnsaved: any frame that holds back counts; a frozen, failing, crashed or gone page never holds a close', async () => {
    assert.equal(await hasUnsaved(contents(frame(false), frame(true)), 50), true)
    assert.equal(await hasUnsaved(contents(frame(false)), 50), false)
    assert.equal(await hasUnsaved(contents(frame('yes')), 50), false, 'only a plain true')
    assert.equal(await hasUnsaved(contents(frame(() => new Promise(() => {}))), 50), false, 'frozen')
    assert.equal(await hasUnsaved(contents(frame(() => { throw new Error('gone') })), 50), false)
    assert.equal(await hasUnsaved(contents(frame(() => Promise.reject(new Error('no')))), 50), false)
    assert.equal(await hasUnsaved({ ...contents(frame(true)), isCrashed: () => true }, 50), false)
    assert.equal(await hasUnsaved({ isDestroyed: () => true }, 50), false)
    assert.equal(await hasUnsaved(null, 50), false)
})

test('createLeaveAsk: Stay keeps the page, Leave does the same action again and passes once', async () => {
    let answer = false
    let done = 0
    const leave = createLeaveAsk({ ask: async () => answer })
    leave.doing(() => { done += 1 })
    const first = event()
    await leave.held(first)
    assert.equal(first.prevented, false, 'held back while the question is open')
    assert.equal(done, 1, 'Stay: not done again')
    answer = true
    leave.doing(() => { done += 1 })
    await leave.held(event())
    await new Promise((resolve) => setTimeout(resolve, AGAIN_MS + 20))
    assert.equal(done, 3, 'Leave: done again')
    const again = event()
    leave.held(again)
    assert.equal(again.prevented, true, 'the page is let go')
    answer = false
    const next = event()
    await leave.held(next)
    assert.equal(next.prevented, false, 'the yes was good for one leaving only')
})

test('createLeaveAsk: a link the page followed goes on after Leave; one question at a time; an old yes is worth nothing', async () => {
    let t = 0
    let asks = 0
    let went = 0
    const leave = createLeaveAsk({ ask: async () => { asks += 1; return true }, linkUnder: () => () => { went += 1 }, now: () => t })
    leave.acted(true)
    const one = leave.held(event())
    leave.acted(true)
    assert.equal(leave.held(event()), null, 'a second try while asking opens no second question')
    await one
    await new Promise((resolve) => setTimeout(resolve, AGAIN_MS + 20))
    assert.deepEqual([asks, went], [1, 1])
    t += 9000
    leave.acted(true)
    const late = event()
    await leave.held(late)
    assert.equal(late.prevented, false)
    assert.equal(asks, 2)
    leave.left()
    leave.acted(true)
    const after = event()
    await leave.held(after)
    assert.equal(after.prevented, false, 'the page left: the yes is used up')
})

test('createLeaveAsk: a question that fails is a Stay', async () => {
    let done = 0
    const leave = createLeaveAsk({ ask: async () => { throw new Error('no window') } })
    leave.doing(() => { done += 1 })
    assert.equal(await leave.held(event()), false)
    assert.equal(done, 1)
})

test('createLeaveAsk: a page that leaves by itself is never asked about; one question for each thing the person did', async () => {
    let asks = 0
    let t = 0
    const again = []
    const leave = createLeaveAsk({ ask: async (more) => { asks += 1; again.push(more); return false }, linkUnder: () => () => {}, now: () => t })
    for (let i = 0; i < 5; i += 1) await leave.held(event())
    assert.equal(asks, 0, 'nobody did anything')
    leave.acted(true)
    for (let i = 0; i < 5; i += 1) await leave.held(event())
    assert.equal(asks, 1)
    leave.acted(false)
    await leave.held(event())
    assert.deepEqual(again, [false, true], 'Enter: the link under the pointer is not what was meant')
    leave.acted(true)
    t += 6000
    await leave.held(event())
    assert.equal(asks, 2, 'an old click is no reason')
    leave.doing(() => {})
    leave.moved()
    await leave.held(event())
    assert.equal(asks, 2, 'a Back inside the page is done: it is not repeated')
    leave.acted(true)
    leave.moved()
    await leave.held(event())
    assert.equal(asks, 3, 'a "#" link moved the page and its script leaves: still the click of the person')
})
