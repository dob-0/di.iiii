## 2026-12-23 — editions: a numbered digital copy after a payment at MoonPay Commerce

- New: `serverXR/src/editions/` (store, service, MoonPay client, GLB stamp, receipt page), `routes/editionRoutes.js`,
  tables `edition_items` and `edition_orders`, catalogue area `editions`, wiki article `editions`.
- No webhook: the server asks MoonPay for the charge when the buyer's receipt page asks for the order (at most once per
  15 s per order, once per 60 s after ten minutes), and by itself on a timer (`checkOpenOrders`, 5 orders per 15 s; `next_check_at` in the database, so a
  restart goes on). One last look 2 min after the payment page closed; longer only while MoonPay is silent or says pending.
- The order answer is only `receiptUrl`. The claim secret never goes to MoonPay: the page keeps it in localStorage and
  the redirect address has none.
- Paid = SUCCESS, same charge, pay link, USDC with 6 decimals, and at least 95 % of the price: MoonPay reports the amount
  after its fee (2 % standard), and its fee fields disagree in its own samples, so they are stored, never computed with.
  Anything else that moved money = `review`.
- `review` and `refund` end once, by an admin: `POST /api/admin/editions/orders/:orderId/accept` (same transaction, 409
  when sold out) or `/refunded` (note; sends no money). Kept as `handled_action`, `handled_note`, `handled_at`.
- 60 calls to MoonPay a minute for the whole server, of which receipt views and the timer may use 35: eight open receipt
  pages once kept new buyers out (502). One address starts at most 30 orders in ten minutes. Over the cap nothing is asked: the order keeps its state and stays due,
  and the file route says 503, not "not paid".
- Putting an edition on sale reads the pay link (`GET /v1/paylink/{id}/public`: price, currency, redirect) and refuses on a
  difference or on no answer. Taking it off sale asks nothing. That answer's exact shape is not documented: the fields are
  those of the documented pay link object, and a missing one is a refusal.
- The copy number is given in one BEGIN IMMEDIATE transaction; UNIQUE(item, number) behind it. Nothing is reserved before
  payment; paid after the last copy = `refund`, logged as an error, listed in `GET /api/admin/editions`.
- Not tried against the real MoonPay: only a pretend one on loopback (`testSupport/pretendMoonpay.mjs`).
- Guard: `serverXR/src/editionContracts.test.js` and `editionReceipt.test.js`, in `npm run test:server-contracts`.
