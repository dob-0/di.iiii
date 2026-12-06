// The Files page's calls to serverXR: the space's assets, the file record
// (serverXR/src/fileRecord.js), a file's text, and a save as a new version.
//
// A save never overwrites: the new text is uploaded as a new asset under the
// same name (content-addressed, so the bytes of every earlier version stay),
// then the record is told that this asset is now the file's newest version.
// `base` is the version the editor started from; when someone else saved in
// between, the record answers 409 and nothing is lost on either side.
import { apiFetch } from '../services/apiClient.js'
import { getServerSpaceAssetUrl, listServerSpaceAssets, uploadServerAsset } from '../services/serverSpaces.js'
import { normalizeSpaceId } from '../utils/spaceNames.js'
import { buildFileList } from './spaceFiles.js'
import { PREVIEW_BYTES, saveMimeFor } from './fileKinds.js'

// as serverSpaces.js resolves a space id for the API (a name or an address works)
const resolveServerSpaceId = (spaceId = '') => normalizeSpaceId(spaceId) || String(spaceId || '').trim()

const recordPath = (spaceId) => `/api/spaces/${resolveServerSpaceId(spaceId)}/files`

// The record, or an empty one where the server does not keep it yet (an
// installed di older than the record answers 404 to the address).
export async function getFileRecord(spaceId) {
    try {
        return await apiFetch(recordPath(spaceId))
    } catch (error) {
        if (error?.status === 404) return { files: [], missing: true }
        throw error
    }
}

export async function loadSpaceFiles(spaceId) {
    const [assets, record] = await Promise.all([listServerSpaceAssets(spaceId), getFileRecord(spaceId)])
    return { files: buildFileList(assets, record), recordMissing: Boolean(record?.missing) }
}

export const fileUrl = (spaceId, assetId, options) => getServerSpaceAssetUrl(spaceId, assetId, options)

// The body as text with a leading UTF-8 BOM KEPT (response.text() drops it), so
// the editor can put it back on save (src/files/textFormat.js).
const bodyText = async (response) => {
    if (typeof response.arrayBuffer !== 'function') return response.text()
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(await response.arrayBuffer())
}

// A file's text. `limit` reads only its first bytes (a preview of a long log);
// the answer says whether the text was cut there.
export async function readFileText(spaceId, assetId, { limit = 0, signal } = {}) {
    const headers = limit ? { Range: `bytes=0-${limit - 1}` } : {}
    const response = await apiFetch(`/api/spaces/${resolveServerSpaceId(spaceId)}/assets/${assetId}`, { headers, json: false, signal })
    const text = await bodyText(response)
    // A 206 comes back for any ranged read, the whole file included: it is cut only
    // when Content-Range says the file goes on past the bytes sent ("bytes 0-457/458" is all of it).
    const range = /bytes\s+(\d+)-(\d+)\/(\d+)/.exec(response.headers?.get?.('content-range') || '')
    const cut = range
        ? Number(range[2]) + 1 < Number(range[3])
        : response.status === 206 || (limit > 0 && text.length > limit)
    return { text: limit && text.length > limit ? text.slice(0, limit) : text, cut }
}

export const readPreviewText = (spaceId, assetId, options = {}) => readFileText(spaceId, assetId, { limit: PREVIEW_BYTES, ...options })

export async function readFileBlob(spaceId, assetId) {
    const response = await apiFetch(`/api/spaces/${resolveServerSpaceId(spaceId)}/assets/${assetId}`, { json: false })
    return response.blob()
}

const recordVersion = (spaceId, body) => apiFetch(`${recordPath(spaceId)}/versions`, { method: 'POST', body })

// Save `text` as the newest version of `name`. Answers { saved, file } from the
// record; throws with status 409 and `error.data.current` when `base` is stale.
export async function saveFileText(spaceId, name, text, base) {
    const file = new File([text], name, { type: saveMimeFor(name) })
    const uploaded = await uploadServerAsset(spaceId, file)
    const assetId = uploaded?.assetId || uploaded?.asset?.id || uploaded?.id
    if (!assetId) throw new Error('The server kept the bytes but did not say under which id.')
    return recordVersion(spaceId, { name, assetId, base: base || null })
}

// An older version becomes the newest again (its bytes are already stored).
export const restoreFileVersion = (spaceId, name, assetId, base) => recordVersion(spaceId, { name, assetId, base: base || null })
