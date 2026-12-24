// staleWorkDirs.js — the folders a save, an open or a proposal works in.
//
// Each of them unpacks or packs a WHOLE space in the temp folder and removes it
// when done. A process killed half way leaves its folder behind, and from
// 2026-08-19 to 2026-12-25 every finished save did too (routes/spaceRoutes.js):
// a copy of the space per save, for good, on the disk the server writes to.
// So a starting server removes the old ones.
const fsp = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

// Exactly what mkdtemp makes from our three prefixes: routes/spaceRoutes.js,
// scripts/space-bundle.mjs, contentProposals.js. The temp folder is shared, so
// nothing else in it is ours to touch.
const WORK_DIR = /^(?:di-bundle|space-bundle|di-proposal)-[A-Za-z0-9]{6}$/
// Longer than any save or open takes, so one still running is never pulled away.
// The age is that of the folder HERE: its ctime counts too. Unpacking gives a
// folder the time stored in the file (GNU tar), so a space saved last week looks
// a week old by its mtime the moment it is opened; nothing can set a ctime back.
const STALE_WORK_DIR_AGE_MS = 24 * 60 * 60 * 1000

const sweepStaleWorkDirs = async (dir = os.tmpdir(), { maxAgeMs = STALE_WORK_DIR_AGE_MS, now = Date.now() } = {}) => {
  const removed = []
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    // isDirectory() is false for a link, so a link wearing the name is left alone.
    if (!entry.isDirectory() || !WORK_DIR.test(entry.name)) continue
    const workDir = path.join(dir, entry.name)
    try {
      const { mtimeMs, ctimeMs } = await fsp.stat(workDir)
      if (now - Math.max(mtimeMs, ctimeMs) <= maxAgeMs) continue
      await fsp.rm(workDir, { recursive: true, force: true })
      removed.push(entry.name)
    } catch { /* gone already, or another account's: not fatal either way */ }
  }
  return removed
}

module.exports = { sweepStaleWorkDirs }
