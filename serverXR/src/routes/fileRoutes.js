// The Files view's calls (src/files/): read a space's file record, save a file
// (its bytes and its new version in ONE request, POST /files/save), and restore an
// older version (POST /files/versions, bytes already stored). See
// serverXR/src/fileRecord.js for the record and why it never forgets.
//
// Access: all sit under /api/spaces/:spaceId, so the blanket gates in index.js
// apply (requireReadRole('viewer') for GET, requireWriteRole('editor') for POST, the
// space's own scope check), and index.js gates the GET exactly like the asset list:
// the names of every file are for the people who work in the space. A save also
// passes the asset upload's own checks: the same multer `upload` (size limit and
// uploadPolicy.js), the same upload throttle (index.js), ensureSpaceWritable.
const fsp = require('node:fs/promises')
const { createFileRecord, FileRecordError } = require('../fileRecord')

// An editor save is text: these are the types src/files/fileKinds.js saveMimeFor()
// sends. Anything else (a picture would need the upload's EXIF scrub) goes through
// the asset upload, never here.
const SAVE_TYPES = new Set(['text/plain', 'application/json', 'text/html'])

const recordError = (res, error) => res.status(error.status).json({
  error: error.message,
  ...(error.current ? { current: error.current } : {}),
  ...(error.newest ? { newest: error.newest } : {})
})

// Who saved: a signed-in name. With auth off there is nobody to name (the auth
// state then says "Auth Disabled", which is not a person).
const authorOf = (state) => {
  if (!state || state.type === 'disabled' || !state.authenticated) return null
  return state.label || state.subject || null
}

function registerFileRoutes(router, {
  ensureSpaceWritable,
  getSpacePaths,
  isValidAssetId,
  normalizeSpaceId,
  readJson,
  upload,
  writeJson,
  upsertSpaceMeta = null,
  fileRecord = createFileRecord({ getSpacePaths, readJson, writeJson })
}) {
  const withUrls = (req, spaceId, file) => ({
    name: file.name,
    versions: file.versions.map((v) => ({
      assetId: v.assetId,
      savedAt: v.savedAt || 0,
      size: v.size || 0,
      by: v.by || null,
      url: `${req.baseUrl || ''}/api/spaces/${spaceId}/assets/${v.assetId}`
    }))
  })


  router.get('/api/spaces/:spaceId/files', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const files = await fileRecord.list(spaceId)
      res.json({ files: files.map((file) => withUrls(req, spaceId, file)) })
    } catch (error) { next(error) }
  })

  // A save: multipart, `file` = the bytes, `name`, `base` (the version the editor
  // opened; empty for a file it creates). Stored and recorded in one step; a save
  // on top of someone else's newer one is a 409 naming it, and stores nothing.
  router.post('/api/spaces/:spaceId/files/save', upload.single('file'), async (req, res, next) => {
    const temp = req.file?.path || null
    const drop = () => (temp ? fsp.rm(temp, { force: true }).catch(() => {}) : null)
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) { await drop(); return res.status(400).json({ error: 'Invalid space id.' }) }
      if (!req.file) return res.status(400).json({ error: 'Missing file.' })
      const mimeType = String(req.file.mimetype || '').toLowerCase()
      if (!SAVE_TYPES.has(mimeType)) { await drop(); return res.status(415).json({ error: 'Only text is saved here.' }) }
      const name = req.body?.name
      const base = req.body?.base ? String(req.body.base).trim() : null
      if (base && !isValidAssetId(base)) { await drop(); return res.status(400).json({ error: 'Invalid asset id.' }) }
      try { await ensureSpaceWritable(spaceId) } catch (error) { await drop(); throw error }
      const result = await fileRecord.saveFile(spaceId, { name, filePath: temp, mimeType, base, by: authorOf(req.authState) })
      // the space was used: touched like an asset upload, so its idle sweep sees it
      if (result.saved && upsertSpaceMeta) await upsertSpaceMeta(spaceId, { touch: true })
      res.json({ saved: result.saved, file: withUrls(req, spaceId, result.file) })
    } catch (error) {
      await drop()
      if (error instanceof FileRecordError) return recordError(res, error)
      next(error)
    }
  })

  // A restore. Body: { name, assetId, base }: `assetId` is an older version of
  // `name`, `base` the version the editor has open.
  router.post('/api/spaces/:spaceId/files/versions', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const name = req.body?.name
      const assetId = String(req.body?.assetId || '').trim()
      const base = req.body?.base ? String(req.body.base).trim() : null
      if (!isValidAssetId(assetId) || (base && !isValidAssetId(base))) {
        return res.status(400).json({ error: 'Invalid asset id.' })
      }
      await ensureSpaceWritable(spaceId)
      const result = await fileRecord.restoreVersion(spaceId, { name, assetId, base, by: authorOf(req.authState) })
      if (result.saved && upsertSpaceMeta) await upsertSpaceMeta(spaceId, { touch: true })
      res.json({ saved: result.saved, file: withUrls(req, spaceId, result.file) })
    } catch (error) {
      if (error instanceof FileRecordError) return recordError(res, error)
      next(error)
    }
  })

  return { fileRecord }
}

module.exports = { registerFileRoutes, authorOf }
