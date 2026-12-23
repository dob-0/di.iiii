## 2026-12-23 — editions: a numbered digital copy after a card payment (MoonPay Commerce)

- New: `serverXR/src/editions/` (store, service, MoonPay client, GLB stamp, receipt page), `routes/editionRoutes.js`,
  tables `edition_items` and `edition_orders`, catalogue area `editions`, wiki article `editions`.
- No webhook: the server asks MoonPay for the charge when the buyer's receipt page asks for the order (at most once per
  4 s per order), and by itself on a timer (`checkOpenOrders`, 5 orders per 15 s; `next_check_at` in the database, so a
  restart goes on). One last look 2 min after the payment page closed; longer only while MoonPay is silent or says pending.
- The order answer is only `receiptUrl`. The claim secret never goes to MoonPay: the page keeps it in localStorage and
  the redirect address has none.
- Paid = SUCCESS, same charge, pay link, USDC with 6 decimals, exact price. Anything else that moved money = `review`.
- The copy number is given in one BEGIN IMMEDIATE transaction; UNIQUE(item, number) behind it. Nothing is reserved before
  payment; paid after the last copy = `refund`, logged as an error, listed in `GET /api/admin/editions`.
- Not tried against the real MoonPay: only a pretend one on loopback (`testSupport/pretendMoonpay.mjs`).
- Guard: `serverXR/src/editionContracts.test.js` and `editionReceipt.test.js`, in `npm run test:server-contracts`.
