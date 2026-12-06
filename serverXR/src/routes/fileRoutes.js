// The Files view's two calls (src/files/): read a space's file record, and add a
// version to it. The bytes themselves go through the usual upload
// (POST /api/spaces/:spaceId/assets); this only says which stored bytes a name is
// now. See serverXR/src/fileRecord.js for the record and why it never forgets.
//
// Access: both sit under /api/spaces/:spaceId, so the blanket gates in index.js
// apply (requireReadRole('viewer') for GET, requireWriteRole('editor') for POST, the
// space's own scope check), and index.js gates the GET exactly like the asset list:
// the names of every file are for the people who work in the space.
const { createFileRecord, FileRecordError } = require('../fileRecord')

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
  writeJson,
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
    })),
    // bytes of saves refused with a 409: not an upload, never shown as the newest
    refused: Array.isArray(file.refused) ? file.refused : []
  })


  router.get('/api/spaces/:spaceId/files', async (req, res, next) => {
    try {
      const spaceId = normalizeSpaceId(req.params.spaceId)
      if (!spaceId) return res.status(400).json({ error: 'Invalid space id.' })
      const files = await fileRecord.list(spaceId)
      res.json({ files: files.map((file) => withUrls(req, spaceId, file)) })
    } catch (error) { next(error) }
  })

  // Body: { name, assetId, base }. `base` is the version the editor opened
  // (null for a file it creates); a save on top of someone else's is a 409.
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
      const by = authorOf(req.authState)
      const result = await fileRecord.addVersion(spaceId, { name, assetId, base, by })
      res.json({ saved: result.saved, file: withUrls(req, spaceId, result.file) })
    } catch (error) {
      if (error instanceof FileRecordError) {
        return res.status(error.status).json({ error: error.message, ...(error.current ? { current: error.current } : {}) })
      }
      next(error)
    }
  })

  return { fileRecord }
}

module.exports = { registerFileRoutes, authorOf }
