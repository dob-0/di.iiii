// The weekly workflow health numbers as the Monitor shows them. A machine that runs the weekly health check
// (`di-workflow-health`, a timer on the owner's machine) writes one JSON file: eight numbers, this week against
// the week before, each with a verdict ("RED" = worse by more than 5 %, "better", or "same"). This module reads
// that file (monitorStore) and cleans it again where another machine's report is taken in (monitorHub), so only
// the known numbers, their plain-word label and the verdict ever reach the page. No file = "no data yet", never
// an error; a file that is not the expected shape greys the box with the reason.
const fs = require('node:fs')

const DEFAULT_PATH = '~/di-health/workflow-health/latest.json'

// the eight numbers, in the order the check writes them, with the words the page shows (lower is better for each)
const LABELS = Object.freeze({
  avg_ctx_k: 'Context per call (k tokens)',
  share_over_150k: 'Calls over 150k (%)',
  compactions: 'Compactions',
  forced_rounds: 'Forced rounds (stop-hook)',
  ledger_share: 'Ledger-write context (%)',
  start_load_k: 'New chat start load (k)',
  non_opus_share: 'Calls not on Opus (%)',
  quality_prompts: '"Not what I asked" prompts'
})
const ROWS_MAX = 16
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const verdictOf = (v) => {
  const s = String(v ?? '').toLowerCase()
  return s === 'red' ? 'RED' : s === 'better' ? 'better' : s === 'same' ? 'same' : null
}

/** The panel from the parsed file (or another machine's panel), or null when it is not the expected shape. */
function sanitizeWorkflowHealth(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.rows)) return null
  const rows = []
  for (const r of raw.rows.slice(0, ROWS_MAX)) {
    if (!r || typeof r !== 'object' || typeof r.name !== 'string' || !Object.hasOwn(LABELS, r.name)) continue
    const verdict = verdictOf(r.verdict)
    if (!verdict || num(r.this) === null || num(r.last) === null) continue
    if (rows.some((x) => x.name === r.name)) continue
    rows.push({ id: r.name, name: r.name, label: LABELS[r.name], this: num(r.this), last: num(r.last), verdict })
  }
  if (!rows.length) return null
  const generated = typeof raw.generated === 'string' && !Number.isNaN(Date.parse(raw.generated)) ? new Date(raw.generated).toISOString() : null
  const pair = (p) => (p && typeof p === 'object' && num(p.this) !== null && num(p.last) !== null ? { this: num(p.this), last: num(p.last) } : null)
  const calls = pair(raw.calls)
  const chats = pair(raw.real_chats ?? raw.realChats)
  return {
    configured: 1,
    generated,
    days: Number.isInteger(raw.days) && raw.days > 0 && raw.days < 100 ? raw.days : 7,
    rows,
    red: rows.filter((r) => r.verdict === 'RED').map((r) => r.name),
    ...(calls ? { calls } : {}),
    ...(chats ? { realChats: chats } : {})
  }
}

/** Read the file (a few KB, read in one go like the store's own config, so a snapshot never waits on it); a missing file is { ok, configured: 0 } ("no data yet"); a broken one throws its reason. */
async function readWorkflowHealth(filePath, home) {
  const file = String(filePath || DEFAULT_PATH).replace(/^~(?=\/)/, home)
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (error) {
    if (error && error.code === 'ENOENT') return { ok: true, configured: 0, rows: [], red: [] }
    throw new Error('the workflow health file could not be read', { cause: error })
  }
  let parsed
  try { parsed = JSON.parse(text) } catch { throw new Error('the workflow health file is not JSON') }
  const panel = sanitizeWorkflowHealth(parsed)
  if (!panel) throw new Error('the workflow health file was not in the expected shape')
  return { ok: true, ...panel }
}

module.exports = { sanitizeWorkflowHealth, readWorkflowHealth, WORKFLOW_HEALTH_LABELS: LABELS, WORKFLOW_HEALTH_DEFAULT_PATH: DEFAULT_PATH }
