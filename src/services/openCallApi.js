import { apiFetch } from './apiClient.js'

// [{ callId, total, fresh, latestAt }], newest first
export const listOpenCalls = async () => {
    const data = await apiFetch('/api/open-calls')
    return data.calls || []
}

export const listOpenCallApplications = async (callId, { status = '' } = {}) => {
    const query = status ? `?status=${encodeURIComponent(status)}` : ''
    const data = await apiFetch(`/api/open-calls/${encodeURIComponent(callId)}/applications${query}`)
    return data.applications || []
}

// patch: { status?, notes? }
export const updateOpenCallApplication = async (callId, applicationId, patch = {}) => {
    const data = await apiFetch(
        `/api/open-calls/${encodeURIComponent(callId)}/applications/${encodeURIComponent(applicationId)}`,
        { method: 'PATCH', body: patch }
    )
    return data.application || null
}

export const deleteOpenCallApplication = async (callId, applicationId) => {
    await apiFetch(
        `/api/open-calls/${encodeURIComponent(callId)}/applications/${encodeURIComponent(applicationId)}`,
        { method: 'DELETE' }
    )
}
