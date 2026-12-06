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

  // Every asset stored under `name`, newest upload first.
  const assetsNamed = async (spaceId, name) => {
    const { assetsDir } = getSpacePaths(spaceId)
    const entries = await fsp.readdir(assetsDir).catch(() => [])
    const metas = await Promise.all(entries.filter((f) => f.endsWith('.json')).map(async (f) => {
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(assetsDir, f), 'utf-8'))
        return meta?.name === name && meta.id ? meta : null
      } catch { return null }
    }))
    return metas.filter(Boolean).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  }

  // The record as the browser reads it: versions whose bytes are gone (a file
  // deleted in Studio's Assets) are left out of the answer, never out of the file.
  const list = async (spaceId) => {
    const record = await readRecord(spaceId)
    const { assetsDir } = getSpacePaths(spaceId)
    const present = new Set(await fsp.readdir(assetsDir).catch(() => []))
    return record.files
      .map((file) => ({ name: file.name, versions: file.versions.filter((v) => v && present.has(v.assetId)) }))
      .filter((file) => file.versions.length > 0)
  }

  // Make `assetId` the newest version of `name`. `base` is the asset the editor
  // opened: when someone else saved in between, the save is refused (409) with the
  // asset that is newest now, and nothing is written.
  const addVersion = (spaceId, { name, assetId, base = null, by = null }) => withLock(spaceId, async () => {
    if (!isValidFileName(name)) throw new FileRecordError(400, 'That is not a file name this space can keep.')
    const meta = await readAssetMeta(spaceId, assetId)
    if (!meta) throw new FileRecordError(404, 'Those bytes are not stored in this space.')

    const record = await readRecord(spaceId)
    let entry = record.files.find((f) => f.name === name)
    if (!entry) {
      const earlier = (await assetsNamed(spaceId, name)).filter((m) => m.id !== assetId)
      entry = {
        name,
        versions: earlier.map((m) => ({ assetId: m.id, savedAt: m.createdAt || 0, size: m.size || 0, by: null }))
      }
      record.files.push(entry)
    }
    const current = entry.versions[0]?.assetId || null
    if (base && current && base !== current) {
      throw new FileRecordError(409, 'Someone saved this file after you opened it.', { current })
    }
    if (current === assetId) return { saved: false, file: entry }
    entry.versions.unshift({ assetId, savedAt: now(), size: meta.size || 0, by: by || null })
    await writeJson(recordPath(spaceId), record)
    return { saved: true, file: entry }
  })

  return { list, addVersion, readRecord }
}

module.exports = { createFileRecord, isValidFileName, FileRecordError, RECORD_FILE }
