import { apiFetch } from './apiClient.js'

const at = (spaceId, rest = '') => `/api/spaces/${encodeURIComponent(spaceId)}/orders${rest}`

// { orders, before, counts, open, space, canManage }, newest first, 200 at a time.
// `before` asks for the next, older ones; null = there are none.
export const listSpaceOrders = (spaceId, { status = '', before = null } = {}) => {
    const query = new URLSearchParams({ ...(status && { status }), ...(before && { before }) }).toString()
    return apiFetch(at(spaceId, query && `?${query}`))
}

// One order with its pictures. The list only says how many there are.
export const getSpaceOrder = async (spaceId, orderId) =>
    (await apiFetch(at(spaceId, `/${encodeURIComponent(orderId)}`))).order

export const setSpaceOrderStatus = (spaceId, orderId, status) =>
    apiFetch(at(spaceId, `/${encodeURIComponent(orderId)}`), { method: 'PATCH', body: { status } })

export const deleteSpaceOrder = (spaceId, orderId) =>
    apiFetch(at(spaceId, `/${encodeURIComponent(orderId)}`), { method: 'DELETE' })

export const switchSpaceOrders = (spaceId, open) =>
    apiFetch(at(spaceId, '/switch'), { method: 'PUT', body: { open } })
