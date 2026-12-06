// The file record of a space: which stored bytes are each file name, newest first.
//
// A space's files are content-addressed (assets/<sha256> + assets/<sha256>.json) and
// never overwritten, so a save in the Files view (src/files/) uploads the new bytes as
// a new asset and then says here "this name is now that asset". The older assets stay
// where they are; History lists them from this record and a restore is one more entry
// on top. Nothing in here ever deletes bytes or drops an entry.
//
// Kept as <space>/files.json beside meta.json and settings.json, written atomically
// (jsonStore.writeJson: temp file + rename) under a per-space lock, so two saves at
// once cannot lose one. Shape:
//   { version: 1, files: [ { name, versions: [ { assetId, savedAt, size, by } ], refused: [assetId] } ] }
// An array, not an object keyed by name: a file may be called "__proto__".
//
// A name the record has never seen is seeded, on its first save, from every asset
// stored under that name (newest upload first) — the same rule the browser uses to
// show a name before it has a record (src/files/spaceFiles.js), so the original upload
// is the first entry of History and not lost behind the save.
//
// A name the record HAS seen can still get newer bytes from elsewhere (an upload in
// Studio's Assets under the same name). Such an upload, stored after the record's
// newest version and not one of its versions, IS the newest: the list shows it on
// top, and the next save writes it into the record (and is a 409 when the editor
// opened an older one). A save refused with a 409 has already uploaded its bytes;
// their id is kept in the entry's `refused` list so they are never taken for such
// an upload (the editor can still save them on top, on purpose).
const path = require('node:path')
const fsp = require('node:fs/promises')
const { createKeyedLock } = require('./asyncLock')

const RECORD_FILE = 'files.json'
const MAX_NAME_LENGTH = 255

// Names are flat: no folders, no control characters, not "." or "..".
// eslint-disable-next-line no-control-regex
const BAD_NAME = /[/\\\u0000-\u001f\u007f]/
const isValidFileName = (name) =>
  typeof name === 'string' &&
  name.length > 0 &&
  name.length <= MAX_NAME_LENGTH &&
  name.trim() === name &&
  name !== '.' && name !== '..' &&
  !BAD_NAME.test(name)

// multer reads a multipart file name as latin1, so a stored name may be the
// latin1 reading of the UTF-8 name the editor sends; both are the same name.
const sameName = (stored, name) => {
  if (stored === name) return true
  try { return Buffer.from(String(stored || ''), 'latin1').toString('utf8') === name } catch { return false }
}

class FileRecordError extends Error {
  constructor(status, message, extra = {}) {
    super(message)
    this.status = status
    Object.assign(this, extra)
  }
}

function createFileRecord({ getSpacePaths, readJson, writeJson, now = () => Date.now() }) {
  const withLock = createKeyedLock()
  const recordPath = (spaceId) => path.join(getSpacePaths(spaceId).spaceDir, RECORD_FILE)

  const readRecord = async (spaceId) => {
    const data = await readJson(recordPath(spaceId), null)
    const files = Array.isArray(data?.files) ? data.files.filter((f) => f && isValidFileName(f.name) && Array.isArray(f.versions)) : []
    return { version: 1, files }
  }

  const readAssetMeta = async (spaceId, assetId) => {
    const { assetsDir } = getSpacePaths(spaceId)
    try {
      await fsp.access(path.join(assetsDir, assetId))
      return JSON.parse(await fsp.readFile(path.join(assetsDir, `${assetId}.json`), 'utf-8'))
    } catch {
      return null
    }
  }

  // Every stored asset's meta whose bytes are there, newest upload first.
  const allMetas = async (spaceId) => {
    const { assetsDir } = getSpacePaths(spaceId)
    const entries = await fsp.readdir(assetsDir).catch(() => [])
    const present = new Set(entries)
    const metas = await Promise.all(entries.filter((f) => f.endsWith('.json')).map(async (f) => {
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(assetsDir, f), 'utf-8'))
        return meta?.id && present.has(meta.id) ? meta : null
      } catch { return null }
    }))
    return { present, metas: metas.filter(Boolean).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)) }
  }

  // Assets stored under the entry's name after its newest version that the record
  // does not know (not a version, not a refused save), newest first, as versions.
  const newerUploads = (entry, metas, skip = null) => {
    const known = new Set([...entry.versions.map((v) => v?.assetId), ...(entry.refused || [])])
    const newest = entry.versions[0]?.savedAt || 0
    return metas
      .filter((m) => sameName(m.name, entry.name) && m.id !== skip && !known.has(m.id) && (m.createdAt || 0) > newest)
      .map((m) => ({ assetId: m.id, savedAt: m.createdAt || 0, size: m.size || 0, by: null }))
  }

  // The record as the browser reads it: a newer upload under a recorded name on top,
  // and versions whose bytes are gone (a file deleted in Studio's Assets) left out of
  // the answer, never out of the file.
  const list = async (spaceId) => {
    const record = await readRecord(spaceId)
    const { present, metas } = await allMetas(spaceId)
    return record.files
      .map((file) => ({
        name: file.name,
        versions: [...newerUploads(file, metas), ...file.versions].filter((v) => v && present.has(v.assetId)),
        refused: Array.isArray(file.refused) ? file.refused : []
      }))
      .filter((file) => file.versions.length > 0)
  }

  // Make `assetId` the newest version of `name`. `base` is the asset the editor
  // opened: when someone else saved in between, the save is refused (409) with the
  // asset that is newest now, and nothing is written.
  //
  // Refused (nothing becomes newest): bytes stored under another name (400) unless
  // they already are a version of this name (a restore); and a save with no `base`
  // when the name already has versions (409) — a save must say what it started from.
  const addVersion = (spaceId, { name, assetId, base = null, by = null }) => withLock(spaceId, async () => {
    if (!isValidFileName(name)) throw new FileRecordError(400, 'That is not a file name this space can keep.')
    const meta = await readAssetMeta(spaceId, assetId)
    if (!meta) throw new FileRecordError(404, 'Those bytes are not stored in this space.')

    const record = await readRecord(spaceId)
    const { metas } = await allMetas(spaceId)
    let entry = record.files.find((f) => f.name === name)
    if (!entry) {
      // seeded from every asset of that name, newest upload first
      entry = { name, versions: [] }
      entry.versions = newerUploads(entry, metas, assetId)
      record.files.push(entry)
    } else {
      // an upload under this name, newer than the record knows, is the newest now
      entry.versions.unshift(...newerUploads(entry, metas, assetId))
    }
    const isVersion = entry.versions.some((v) => v?.assetId === assetId)
    if (!isVersion && !sameName(meta.name, name)) {
      throw new FileRecordError(400, 'Those bytes are stored under another name.')
    }
    const current = entry.versions[0]?.assetId || null
    if (current && base !== current) {
      // keep the refused bytes' id, so they are never taken for a newer upload
      if (!isVersion) {
        entry.refused = [...new Set([...(entry.refused || []), assetId])].slice(-50)
        await writeJson(recordPath(spaceId), record)
      }
      throw new FileRecordError(409, base ? 'Someone saved this file after you opened it.' : 'Say which version this save started from.', { current })
    }
    if (current === assetId) return { saved: false, file: entry }
    entry.versions.unshift({ assetId, savedAt: now(), size: meta.size || 0, by: by || null })
    if (entry.refused) entry.refused = entry.refused.filter((id) => id !== assetId)
    await writeJson(recordPath(spaceId), record)
    return { saved: true, file: entry }
  })

  return { list, addVersion, readRecord }
}

module.exports = { createFileRecord, isValidFileName, FileRecordError, RECORD_FILE }
