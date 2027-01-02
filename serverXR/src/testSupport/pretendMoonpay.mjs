// A pretend MoonPay Commerce on loopback, for the editions tests: the calls
// the server makes, answering in the documented shape
// (https://dev.commerce.moonpay.com/reference/charge/retrieve-by-api-key.md).
// `pay(token, change)` makes a charge paid, less a 2 % fee unless `amount` says what
// arrived; `state.down` makes it fail; `state.paylink` changes what a pay link says.
import http from 'node:http'
import { randomUUID } from 'node:crypto'

export const startPretendMoonpay = async ({ publicKey, secretKey }) => {
    const charges = new Map()
    const state = { down: false, created: [], asked: 0, askedFor: [], requests: [], holdMs: 0, paylink: {} }
    const server = http.createServer((req, res) => {
        let raw = ''
        req.on('data', (chunk) => { raw += chunk })
        req.on('end', () => setTimeout(() => {
            const url = new URL(req.url, 'http://pretend')
            state.requests.push([req.method, req.url, JSON.stringify(req.headers), raw].join('\n'))
            const answer = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
            // The refusals repeat the key on purpose: the server must not pass them on.
            if (state.down) return answer(500, { message: `broken for ${url.searchParams.get('apiKey')}` })
            if (/^\/v1\/paylink\/[^/]+\/public$/.test(url.pathname)) {
                if (!req.headers.origin) return answer(403, { message: 'Origin required' })
                const usdc = { symbol: 'USDC', decimals: 6 }
                const { status = 200, ...change } = state.paylink
                return answer(status, { id: url.pathname.split('/')[3], price: '5000000', dynamic: false, pricingCurrency: usdc, currency: usdc, recipients: [{ currency: usdc }],
                    features: { canChangePrice: false, shouldRedirectOnSuccess: true }, ...change })
            }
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
        pay: (token, { paid = 5000000, amount = String(paid - paid * 0.02), status = 'SUCCESS', symbol = 'USDC', decimals = 6, paylinkId, quantity = 1, transactionType = 'PAYLINK' } = {}) => {
            const charge = charges.get(token)
            charge.paylinkTx = {
                id: `tx-${token}`,
                paylinkId: paylinkId || charge.paylink.id,
                quantity,
                fee: String(paid * 0.02),
                meta: { amount, totalAmount: amount, transactionSignature: `sig-${token}`, transactionStatus: status, transactionType, currency: { symbol, decimals } }
            }
        },
        stop: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve) })
    }
}
