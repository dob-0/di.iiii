## 2026-12-23 — editions: a numbered digital copy after a card payment (MoonPay Commerce)

- New: `serverXR/src/editions/` (store, service, MoonPay client, GLB stamp, receipt page), `routes/editionRoutes.js`,
  tables `edition_items` and `edition_orders`, catalogue area `editions`, wiki article `editions`.
- No webhook: the server asks MoonPay for the charge when the buyer's receipt page asks for the order (at most once per
  4 s per order). An order nobody opens again after paying stays unnumbered until somebody does.
- Paid = SUCCESS, same charge, pay link, USDC with 6 decimals, exact price. Anything else that moved money = `review`.
- The copy number is given in one BEGIN IMMEDIATE transaction; UNIQUE(item, number) behind it. Nothing is reserved before
  payment; paid after the last copy = `refund`, logged as an error, listed in `GET /api/admin/editions`.
- Not tried against the real MoonPay: only a pretend one on loopback (`testSupport/pretendMoonpay.mjs`).
- Guard: `serverXR/src/editionContracts.test.js`, in `npm run test:server-contracts`.
