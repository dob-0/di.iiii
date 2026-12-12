// @vitest-environment node

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { chatsBlock, sanitizeChats, CHATS_MAX, CHATS_STALE_MS } = require('./monitorChats.js')

const NOW = 1_800_000_000_000
const sec = (agoMs = 0) => (NOW - agoMs) / 1000
const chat = (n, over = {}) => ({ title: `chat ${n}`, name: `c${n}`, sessionId: `sid-${n}`, status: 'idle', group: 'idle', idleMinutes: n, you: { time: 1, text: 'PRIVATE OWNER WORDS' }, says: { first: `says ${n}` }, asks: [], error: null, ...over })
const live = (chats, host = 'main-desk', agoMs = 5000) => [{ host, source: { v: 2, generatedAt: sec(agoMs), chats } }]

describe('chats block', () => {
  it('groups ask > working > idle and counts all of them', () => {
    const b = chatsBlock(live([
      chat(1), chat(2, { group: 'working', status: 'busy' }),
      chat(3, { group: 'ask', asks: ['!! Say done.'] }), chat(4, { group: 'idle', idleMinutes: 0 })
    ]), { now: NOW })
    expect(b.state).toBe('live')
    expect(b.rows.map((r) => r.group)).toEqual(['ask', 'working', 'idle', 'idle'])
    expect(b.rows[2].idleMinutes).toBe(0)
    expect(b.counts).toEqual({ ask: 1, working: 1, idle: 2, left: 0, total: 4 })
  })

  it('never carries the owner message text or session paths', () => {
    const b = chatsBlock(live([chat(1, { cwd: '/home/x', you: { text: 'secret' } })]), { now: NOW })
    expect(JSON.stringify(b)).not.toMatch(/PRIVATE OWNER|secret|\/home\/x/)
    expect(JSON.stringify(sanitizeChats({ generatedAt: 1, chats: [chat(1)] }))).not.toMatch(/PRIVATE OWNER/)
  })

  it('caps rows at 60 but still counts every chat', () => {
    const b = chatsBlock(live(Array.from({ length: 80 }, (_, i) => chat(i + 1))), { now: NOW })
    expect(b.rows).toHaveLength(CHATS_MAX)
    expect(b.counts.total).toBe(80)
    expect(b.truncated).toBe(20)
  })

  it('a missing group falls back to the asks, then the status', () => {
    const b = chatsBlock(live([chat(1, { group: undefined, asks: ['?? yes or no'] }), chat(2, { group: undefined, status: 'busy' }), chat(3, { group: 'weird' })]), { now: NOW })
    expect(Object.fromEntries(b.rows.map((r) => [r.id, r.group]))).toEqual({ 'sid-1': 'ask', 'sid-2': 'working', 'sid-3': 'idle' })
  })

  it('an old source is stale (rows kept, flagged), never live and never empty-well', () => {
    const b = chatsBlock(live([chat(1)], 'main-desk', CHATS_STALE_MS + 1000), { now: NOW })
    expect(b).toMatchObject({ state: 'stale', ok: false })
    expect(b.rows).toHaveLength(1)
    expect(b.heardSecondsAgo).toBeGreaterThan(120)
  })

  it('no source at all is "none"; a failed read is "failed"; neither has rows', () => {
    expect(chatsBlock([], { now: NOW })).toMatchObject({ state: 'none', ok: false, rows: [], counts: { total: 0 } })
    expect(chatsBlock(undefined, { now: NOW }).state).toBe('none')
    expect(chatsBlock([{ host: 'a', source: null, error: 'timed out' }], { now: NOW })).toMatchObject({ state: 'failed', error: 'timed out' })
    expect(chatsBlock([{ host: 'a', source: { nope: true } }], { now: NOW }).state).toBe('none')
  })

  it('a fresh machine wins over a stale one; the same chat on two machines shows once', () => {
    const b = chatsBlock([...live([chat(1)], 'old', 600000), ...live([chat(2), chat(2)], 'new', 1000)], { now: NOW })
    expect(b.state).toBe('live')
    expect(b.rows.map((r) => r.id)).toEqual(['sid-2'])
  })

  it('cleaning twice keeps everything (a report is cleaned on arrival and again on the way out)', () => {
    const once = sanitizeChats({ generatedAt: sec(), chats: [chat(1, { group: 'ask', asks: ['!! Say done.'], error: 'x' })] }, 'main-desk')
    expect(sanitizeChats(once, 'main-desk')).toEqual(once)
    const b = chatsBlock([{ host: 'main-desk', source: once }], { now: NOW })
    expect(b.rows[0]).toMatchObject({ says: 'says 1', asks: ['!! Say done.'], failed: true, idleMinutes: 1 })
  })

  it('text is capped and control characters are dropped', () => {
    const b = chatsBlock(live([chat(1, { says: { first: `a${'x'.repeat(500)}${String.fromCharCode(7)}` } })]), { now: NOW })
    expect(b.rows[0].says.length).toBe(240)
    expect(b.rows[0].says.includes(String.fromCharCode(7))).toBe(false)
  })

  it('keeps a chat\'s step counts and open titles, and flags work left behind only when the chat is quiet for a day', () => {
    const steps = { done: 2, total: 5, open: ['One', 'Two', 'Three', 'Four', 'Five', 'Six'] }
    const block = chatsBlock(live([
      chat(1, { idleMinutes: 2000, steps }),
      chat(2, { idleMinutes: 2000, steps: { done: 5, total: 5, open: [] } }),
      chat(3, { idleMinutes: 30, steps }),
      chat(4, { status: 'busy', group: 'working', idleMinutes: 3000, steps }),
      chat(5, { idleMinutes: 3000 })
    ]), NOW)
    const by = Object.fromEntries(block.rows.map((r) => [r.id, r]))
    expect(by['sid-1'].steps).toEqual({ done: 2, total: 5, open: ['One', 'Two', 'Three', 'Four', 'Five'] })
    expect(by['sid-1'].leftBehind).toBe(true)
    expect(by['sid-2'].leftBehind).toBe(false) // all done
    expect(by['sid-3'].leftBehind).toBe(false) // quiet for 30 minutes only
    expect(by['sid-4'].leftBehind).toBe(false) // still working
    expect(by['sid-5'].steps).toBe(null)
    expect(by['sid-5'].leftBehind).toBe(false)
    expect(block.counts.left).toBe(1)
  })

  it('drops a step list that is not in the expected shape', () => {
    for (const steps of ['x', { done: 'a', total: 3 }, { done: 1, total: 0 }, { done: 1, total: 9999 }, [1, 2]]) {
      const b = chatsBlock(live([chat(1, { idleMinutes: 2000, steps })]), NOW)
      expect(b.rows[0].steps).toBe(null)
      expect(b.rows[0].leftBehind).toBe(false)
    }
  })
})

describe('the Chats tab fields', () => {
  it('keeps lead, ask with picks, an http(s) page, context and pane; drops the rest', () => {
    const out = sanitizeChats({ chats: [
      { sessionId: 's1', title: 'Job A', lead: 'Lead chat', ask: { question: '?? Merge it now?', picks: ['Yes', 'No', '', 'Later', 'Never', 'Five'] }, page: 'http://tree.diiii.localhost/yes', context: 91234.4, pane: true },
      { sessionId: 's2', title: 'Job B', ask: { question: '?? One pick only', picks: ['Yes'] }, page: 'javascript:alert(1)', context: 'x', pane: 'yes' }
    ] }, 'host-a')
    const [a, b] = out.chats
    expect(a).toMatchObject({ lead: 'Lead chat', ask: { question: '?? Merge it now?', picks: ['Yes', 'No', 'Later', 'Never'] }, page: 'http://tree.diiii.localhost/yes', context: 91234, pane: true })
    expect(b).toMatchObject({ lead: null, ask: { question: '?? One pick only', picks: [] }, page: null, context: null, pane: false })
    // cleaning twice keeps them
    expect(sanitizeChats(out, 'host-a').chats[0]).toMatchObject({ ask: a.ask, page: a.page, pane: true })
  })
})
