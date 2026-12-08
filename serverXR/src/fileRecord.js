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
//   { version: 1, files: [ { name, versions: [ { assetId, savedAt, size, by } ] } ] }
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
// opened an older one).
//
// A save from the editor is ONE call (saveFile): its bytes are stored and recorded as
// the newest version under the space's lock, so no other save can come between the
// two, and a save refused with a 409 stores nothing (no stray bytes that could pass
// for an upload). If writing the record fails, the bytes it had just stored are
// taken out again.
const path = require('node:path')
const fsp = require('node:fs/promises')
const { createKeyedLock } = require('./asyncLock')
const { hashFileSha256 } = require('./assetHash')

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
  // does not know, newest first, as versions.
  const newerUploads = (entry, metas) => {
    const known = new Set(entry.versions.map((v) => v?.assetId))
    const newest = entry.versions[0]?.savedAt || 0
    return metas
      .filter((m) => sameName(m.name, entry.name) && !known.has(m.id) && (m.createdAt || 0) > newest)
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
        versions: [...newerUploads(file, metas), ...file.versions].filter((v) => v && present.has(v.assetId))
      }))
      .filter((file) => file.versions.length > 0)
  }

  // The record's entry for `name` as it stands now: seeded from every upload of that
  // name when the record has never seen it, any newer upload on top. Not written.
  const entryNow = async (spaceId, record, name) => {
    const { metas } = await allMetas(spaceId)
    let entry = record.files.find((f) => f.name === name)
    if (!entry) {
      entry = { name, versions: [] }
      entry.versions = newerUploads(entry, metas)
      record.files.push(entry)
    } else {
      entry.versions.unshift(...newerUploads(entry, metas))
    }
    return entry
  }

  const conflict = (entry, base) => {
    const newest = entry.versions[0]
    return new FileRecordError(409, base ? 'Someone saved this file after you opened it.' : 'Say which version this save started from.', {
      current: newest.assetId,
      newest: { assetId: newest.assetId, savedAt: newest.savedAt || 0, size: newest.size || 0, by: newest.by || null }
    })
  }

  // A save from the editor: the bytes at `filePath` (multer's temp file) become the
  // newest version of `name`, in one step under the space's lock. `base` is the
  // version the editor opened; when it is not the newest any more the save is a
  // 409 naming the newest, and nothing is stored. The temp file is always gone after.
  const saveFile = (spaceId, { name, filePath, mimeType = 'text/plain', base = null, by = null }) => withLock(spaceId, async () => {
    let stored = null
    try {
      if (!isValidFileName(name)) throw new FileRecordError(400, 'That is not a file name this space can keep.')
      const record = await readRecord(spaceId)
      const entry = await entryNow(spaceId, record, name)
      const current = entry.versions[0]?.assetId || null
      if (current && base !== current) throw conflict(entry, base)

      const assetId = await hashFileSha256(filePath)
      if (current === assetId) return { saved: false, file: entry }
      const { assetsDir } = getSpacePaths(spaceId)
      await fsp.mkdir(assetsDir, { recursive: true })
      const finalPath = path.join(assetsDir, assetId)
      const metaPath = path.join(assetsDir, `${assetId}.json`)
      const savedAt = now()
      const size = (await fsp.stat(filePath)).size
      // content-addressed: the same bytes already stored (an older version, or
      // another file with the same text) are used as they are, their meta untouched
      const existing = await readAssetMeta(spaceId, assetId)
      if (!existing) {
        // bytes may already be stored with their meta missing: then only the meta is ours to take back
        const bytesWereThere = await fsp.access(finalPath).then(() => true, () => false)
        stored = { finalPath: bytesWereThere ? null : finalPath, metaPath }
        await fsp.rename(filePath, finalPath)
        await writeJson(metaPath, { id: assetId, name, mimeType, size, createdAt: savedAt })
      }
      entry.versions.unshift({ assetId, savedAt, size, by: by || null })
      await writeJson(recordPath(spaceId), record)
      stored = null
      return { saved: true, file: entry }
    } finally {
      await fsp.rm(filePath, { force: true }).catch(() => {})
      // the record was not written: the bytes this save stored go too, so nothing
      // stray is left to pass for a newer upload
      if (stored) {
        await fsp.rm(stored.metaPath, { force: true }).catch(() => {})
        if (stored.finalPath) await fsp.rm(stored.finalPath, { force: true }).catch(() => {})
      }
    }
  })

  // A restore: a version of `name` (its bytes already stored) becomes the newest
  // again, as one more entry on top. Refused: bytes not stored here (404), bytes
  // that are not a version of this name (400), and a stale `base` (409, nothing written).
  const restoreVersion = (spaceId, { name, assetId, base = null, by = null }) => withLock(spaceId, async () => {
    if (!isValidFileName(name)) throw new FileRecordError(400, 'That is not a file name this space can keep.')
    const meta = await readAssetMeta(spaceId, assetId)
    if (!meta) throw new FileRecordError(404, 'Those bytes are not stored in this space.')
    const record = await readRecord(spaceId)
    const entry = await entryNow(spaceId, record, name)
    if (!entry.versions.some((v) => v?.assetId === assetId)) {
      throw new FileRecordError(400, 'Those bytes are not a version of this file.')
    }
    const current = entry.versions[0]?.assetId || null
    if (current && base !== current) throw conflict(entry, base)
    if (current === assetId) return { saved: false, file: entry }
    entry.versions.unshift({ assetId, savedAt: now(), size: meta.size || 0, by: by || null })
    await writeJson(recordPath(spaceId), record)
    return { saved: true, file: entry }
  })

  return { list, saveFile, restoreVersion, readRecord }
}

module.exports = { createFileRecord, isValidFileName, FileRecordError, RECORD_FILE }
