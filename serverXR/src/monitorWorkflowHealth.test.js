// @vitest-environment node

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { sanitizeWorkflowHealth, readWorkflowHealth } = require('./monitorWorkflowHealth.js')
const { createReportStore, createHub } = require('./monitorHub.js')
const { createMonitorStore } = require('./monitorStore.js')

// the shape the weekly check writes (tools/workflow-health/di-workflow-health), cut to three of its eight numbers
const file = (over = {}) => ({
  generated: '2026-11-29T02:37:11+04:00',
  days: 7,
  status: 'red',
  red: ['avg_ctx_k', 'quality_prompts'],
  rows: [
    { name: 'avg_ctx_k', this: 145.8, last: 117.4, verdict: 'RED' },
    { name: 'compactions', this: 112, last: 255, verdict: 'better' },
    { name: 'quality_prompts', this: 155, last: 30, verdict: 'RED' }
  ],
  calls: { this: 18545, last: 26068 },
  real_chats: { this: 44, last: 40 },
  method: 'an extra field that must not travel',
  ...over
})
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wfh-'))
const writeHealth = (home, value) => {
  const dir = path.join(home, 'di-health', 'workflow-health')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'latest.json'), typeof value === 'string' ? value : JSON.stringify(value))
}

describe('workflow health: the file as the page shows it', () => {
  it('keeps only the known numbers with their label and verdict; the RED ones are listed', () => {
    const p = sanitizeWorkflowHealth(file())
    expect(p).toMatchObject({ configured: 1, days: 7, generated: '2026-11-28T22:37:11.000Z', red: ['avg_ctx_k', 'quality_prompts'], calls: { this: 18545, last: 26068 }, realChats: { this: 44, last: 40 } })
    expect(p.rows[0]).toEqual({ id: 'avg_ctx_k', name: 'avg_ctx_k', label: 'Context per call (k tokens)', this: 145.8, last: 117.4, verdict: 'RED' })
    expect(JSON.stringify(p)).not.toMatch(/must not travel|method/)
  })

  it('drops an unknown name, a duplicate, a non-number or an unknown verdict; nothing left is not the shape', () => {
    const p = sanitizeWorkflowHealth(file({ rows: [
      { name: 'avg_ctx_k', this: 1, last: 2, verdict: 'better' },
      { name: 'avg_ctx_k', this: 9, last: 9, verdict: 'RED' },
      { name: 'rm -rf', this: 1, last: 1, verdict: 'RED' },
      { name: 'compactions', this: '3', last: 1, verdict: 'RED' },
      { name: 'forced_rounds', this: 3, last: 1, verdict: 'maybe' }
    ] }))
    expect(p.rows.map((r) => r.name)).toEqual(['avg_ctx_k'])
    expect(sanitizeWorkflowHealth({ rows: [{ name: 'x' }] })).toBeNull()
    expect(sanitizeWorkflowHealth({ rows: 'no' })).toBeNull()
    expect(sanitizeWorkflowHealth(null)).toBeNull()
  })

  it('reads the file: missing = "no data yet" (ok, configured 0); not JSON or the wrong shape throws its reason', async () => {
    const home = tmp()
    expect(await readWorkflowHealth(null, home)).toEqual({ ok: true, configured: 0, rows: [], red: [] })
    writeHealth(home, '{ not json')
    await expect(readWorkflowHealth(null, home)).rejects.toThrow('not JSON')
    writeHealth(home, { rows: [] })
    await expect(readWorkflowHealth(null, home)).rejects.toThrow('expected shape')
    writeHealth(home, file())
    expect(await readWorkflowHealth(null, home)).toMatchObject({ ok: true, configured: 1, red: ['avg_ctx_k', 'quality_prompts'] })
  })

  it('the store scans it as the workflowHealth panel (personal layer); a missing file never fails the scan', async () => {
    const runCommand = async () => { throw new Error('no commands here') }
    const none = createMonitorStore({ home: tmp(), runCommand, fetchImpl: null })
    expect((await none.getMonitor()).panels.workflowHealth).toMatchObject({ ok: true, configured: 0, rows: [], layer: 'personal' })
    const home = tmp()
    writeHealth(home, file())
    const store = createMonitorStore({ home, runCommand, fetchImpl: null })
    expect((await store.getMonitor()).panels.workflowHealth).toMatchObject({ ok: true, configured: 1, rows: [{ name: 'avg_ctx_k' }, { name: 'compactions' }, { name: 'quality_prompts' }] })
  })

  it('a feed { panel: workflowHealth, kind: file, path } in the config moves where it is read', async () => {
    const home = tmp()
    fs.mkdirSync(path.join(home, '.di'))
    fs.writeFileSync(path.join(home, 'elsewhere.json'), JSON.stringify(file()))
    fs.writeFileSync(path.join(home, '.di', 'monitor.json'), JSON.stringify({ feeds: [{ panel: 'workflowHealth', kind: 'file', path: '~/elsewhere.json' }] }))
    const store = createMonitorStore({ home, runCommand: async () => { throw new Error('no') }, fetchImpl: null })
    expect((await store.getMonitor()).panels.workflowHealth).toMatchObject({ ok: true, configured: 1 })
  })
})

describe('workflow health: one account, every machine', () => {
  const hubWith = (mine) => {
    const reports = createReportStore()
    const hub = createHub({
      store: { getMonitor: async () => ({ generatedAt: 'now', host: 'studio', configured: true, panels: mine ? { workflowHealth: mine } : {} }) },
      reports,
      asks: { list: () => [] },
      releaseInfo: () => ({ deployEnv: 'staging', gitCommit: 'aaaaaaa1' }),
      listSpaces: async () => [],
      fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
      git: async () => '0\n',
      hostname: () => 'studio'
    })
    return { hub, reports }
  }
  const noFile = { ok: true, configured: 0, rows: [], red: [] }

  it('a report is cleaned when it comes in: only known numbers, no extra field', () => {
    const { reports } = hubWith(noFile)
    reports.put({ host: 'laptop', panels: { workflowHealth: { ok: true, ...sanitizeWorkflowHealth(file()), secret: 'x', rows: [...sanitizeWorkflowHealth(file()).rows, { name: 'x', this: 1, last: 1, verdict: 'RED' }] } } })
    const w = reports.list()[0].panels.workflowHealth
    expect(w.rows.map((r) => r.name)).toEqual(['avg_ctx_k', 'compactions', 'quality_prompts'])
    expect(w).not.toHaveProperty('secret')
  })

  it('a machine without the file shows the newest one another machine reported, marked from', async () => {
    const { hub, reports } = hubWith(noFile)
    reports.put({ host: 'laptop.tail', panels: { workflowHealth: { ok: true, ...sanitizeWorkflowHealth(file()) } } })
    const w = (await hub.getSnapshot()).panels.workflowHealth
    expect(w).toMatchObject({ ok: true, configured: 1, from: 'laptop', red: ['avg_ctx_k', 'quality_prompts'], layer: 'personal' })
  })

  it('its own file always wins; a machine with nothing anywhere keeps "no data yet"', async () => {
    const own = { ok: true, ...sanitizeWorkflowHealth(file({ rows: [{ name: 'compactions', this: 1, last: 2, verdict: 'better' }] })) }
    const a = hubWith(own)
    a.reports.put({ host: 'laptop', panels: { workflowHealth: { ok: true, ...sanitizeWorkflowHealth(file()) } } })
    const w = (await a.hub.getSnapshot()).panels.workflowHealth
    expect(w.rows.map((r) => r.name)).toEqual(['compactions'])
    expect(w).not.toHaveProperty('from')
    const b = hubWith(noFile)
    expect((await b.hub.getSnapshot()).panels.workflowHealth).toMatchObject({ ok: true, configured: 0 })
  })

  it('a stale or failing donor is not lent', async () => {
    const { hub } = hubWith(noFile)
    const reportedAt = new Date().toISOString()
    const snap = await hub.getSnapshot({ account: { state: 'ok', name: null, reports: [
      { host: 'lab-pc', reportedAt, stale: true, panels: { workflowHealth: { ok: true, ...sanitizeWorkflowHealth(file()) } } },
      { host: 'lab-pc2', reportedAt, stale: false, panels: { workflowHealth: { ok: false, error: 'boom', rows: [] } } }
    ] } })
    expect(snap.panels.workflowHealth).toMatchObject({ configured: 0 })
    expect(snap.panels.workflowHealth).not.toHaveProperty('from')
  })
})
