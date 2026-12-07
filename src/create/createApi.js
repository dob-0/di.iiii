// The Create page's calls to serverXR (serverXR/src/createRoutes.js):
//   GET  /api/spaces/:space/create   what can be made, the person's share for today, what was made here
//   POST /api/spaces/:space/create   make one thing; the result is saved into the space's files
// The GPU key never reaches the browser: serverXR holds it and calls the GPU service.
import { apiFetch } from '../services/apiClient.js'
import { normalizeSpaceId } from '../utils/spaceNames.js'

const createPath = (spaceId) => `/api/spaces/${normalizeSpaceId(spaceId) || String(spaceId || '').trim()}/create`

export const loadCreate = (spaceId) => apiFetch(createPath(spaceId))

// input: { assetName } (a file already in the space) or { file } (a new File, max 25 MB, sent as multipart).
// Answer: { made, share, note }.
export const makeOne = (spaceId, { kind, prompt, options, input, consent }) => {
    if (input?.file) {
        const form = new FormData()
        form.append('kind', kind)
        form.append('prompt', prompt || '')
        form.append('options', JSON.stringify(options || {}))
        if (consent) form.append('consent', 'true')
        form.append('input', input.file, input.file.name)
        return apiFetch(createPath(spaceId), { method: 'POST', body: form })
    }
    return apiFetch(createPath(spaceId), { method: 'POST', body: { kind, prompt, options, input: input || undefined, consent: consent || undefined } })
}
