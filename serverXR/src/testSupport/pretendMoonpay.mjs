// A pretend MoonPay Commerce on loopback, for the editions tests: the two calls
// the server makes, answering in the documented shape
// (https://dev.commerce.moonpay.com/reference/charge/retrieve-by-api-key.md).
// `pay(token, change)` makes a charge paid; `state.down` makes it fail.
import http from 'node:http'
import { randomUUID } from 'node:crypto'

export const startPretendMoonpay = async ({ publicKey, secretKey }) => {
    const charges = new Map()
    const state = { down: false, created: [], asked: 0, askedFor: [], requests: [], holdMs: 0 }
    const server = http.createServer((req, res) => {
        let raw = ''
        req.on('data', (chunk) => { raw += chunk })
        req.on('end', () => setTimeout(() => {
            const url = new URL(req.url, 'http://pretend')
            state.requests.push([req.method, req.url, JSON.stringify(req.headers), raw].join('\n'))
            const answer = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
            // The refusals repeat the key on purpose: the server must not pass them on.
            if (state.down) return answer(500, { message: `broken for ${url.searchParams.get('apiKey')}` })
            if (url.searchParams.get('apiKey') !== publicKey || req.headers.authorization !== `Bearer ${secretKey}`) {
                return answer(401, { message: `Api key or token is invalid: ${req.headers.authorization}`, code: 401 })
            }
            if (req.method === 'POST' && url.pathname === '/v1/charge/api-key') {
                const body = JSON.parse(raw)
                const token = randomUUID()
                state.created.push({ token, body })
                charges.set(token, { id: `id-${token}`, token, paylink: { id: body.paymentRequestId }, paylinkTx: null, expiresAt: body.expiresAt, redirectUrl: body.successRedirectUrl })
                return answer(200, { id: `id-${token}`, pageUrl: `${base}/charge/${token}` })
            }
            const token = url.pathname.split('/').pop()
            state.asked += 1
            state.askedFor.push(token)
            return charges.has(token) ? answer(200, charges.get(token)) : answer(401, { message: 'Not allowed to read charge', code: 401 })
        }, state.holdMs))
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`
    return {
        base,
        state,
        pay: (token, { amount = '5000000', status = 'SUCCESS', symbol = 'USDC', decimals = 6, paylinkId, quantity = 1, transactionType = 'PAYLINK' } = {}) => {
            const charge = charges.get(token)
            charge.paylinkTx = {
                id: `tx-${token}`,
                paylinkId: paylinkId || charge.paylink.id,
                quantity,
                meta: { amount, totalAmount: amount, transactionSignature: `sig-${token}`, transactionStatus: status, transactionType, currency: { symbol, decimals } }
            }
        },
        stop: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve) })
    }
}
