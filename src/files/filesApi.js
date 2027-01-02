// The Files page's calls to serverXR: the space's assets, the file record
// (serverXR/src/fileRecord.js), a file's text, and a save as a new version.
//
// A save never overwrites: the new text is ONE request (POST /files/save) that
// stores it as a new asset under the same name (content-addressed, so the bytes
// of every earlier version stay) and records it as the file's newest version, in
// one step under the space's lock. `base` is the version the editor started from;
// when someone else saved in between, the answer is 409 naming theirs, and
// nothing of this save is stored.
import { apiFetch } from '../services/apiClient.js'
import { getServerSpaceAssetUrl, listServerSpaceAssets } from '../services/serverSpaces.js'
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
// the editor can put it back on save (src/files/textFormat.js). `utf8: false` when
// the bytes are not UTF-8 (a Latin-1 file, say): the text then holds replacement
// characters, and saving it would change bytes nobody touched. A cut read may end
// inside a character; that is not counted against it.
const bodyText = async (response, { cut = false } = {}) => {
    if (typeof response.arrayBuffer !== 'function') return { text: await response.text(), utf8: true }
    const bytes = await response.arrayBuffer()
    try {
        return { text: new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }).decode(bytes, { stream: cut }), utf8: true }
    } catch {
        return { text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes), utf8: false }
    }
}

// A file's text. `limit` reads only its first bytes (a preview of a long log);
// the answer says whether the text was cut there, and whether it is UTF-8.
export async function readFileText(spaceId, assetId, { limit = 0, signal } = {}) {
    const headers = limit ? { Range: `bytes=0-${limit - 1}` } : {}
    const response = await apiFetch(`/api/spaces/${resolveServerSpaceId(spaceId)}/assets/${assetId}`, { headers, json: false, signal })
    const { text, utf8 } = await bodyText(response, { cut: limit > 0 })
    // A 206 comes back for any ranged read, the whole file included: it is cut only
    // when Content-Range says the file goes on past the bytes sent ("bytes 0-457/458" is all of it).
    const range = /bytes\s+(\d+)-(\d+)\/(\d+)/.exec(response.headers?.get?.('content-range') || '')
    const cut = range
        ? Number(range[2]) + 1 < Number(range[3])
        : response.status === 206 || (limit > 0 && text.length > limit)
    return { text: limit && text.length > limit ? text.slice(0, limit) : text, cut, utf8 }
}

export const readPreviewText = (spaceId, assetId, options = {}) => readFileText(spaceId, assetId, { limit: PREVIEW_BYTES, ...options })

export async function readFileBlob(spaceId, assetId) {
    const response = await apiFetch(`/api/spaces/${resolveServerSpaceId(spaceId)}/assets/${assetId}`, { json: false })
    return response.blob()
}

// Save `text` as the newest version of `name`: one request, bytes and version
// together. Answers { saved, file } from the record; throws with status 409 and
// `error.data.current` / `error.data.newest` when `base` is not the newest any more.
export async function saveFileText(spaceId, name, text, base) {
    const form = new FormData()
    form.append('name', name)
    if (base) form.append('base', base)
    form.append('file', new File([text], name, { type: saveMimeFor(name) }))
    return apiFetch(`${recordPath(spaceId)}/save`, { method: 'POST', body: form })
}

// An older version becomes the newest again (its bytes are already stored).
export const restoreFileVersion = (spaceId, name, assetId, base) =>
    apiFetch(`${recordPath(spaceId)}/versions`, { method: 'POST', body: { name, assetId, base: base || null } })
