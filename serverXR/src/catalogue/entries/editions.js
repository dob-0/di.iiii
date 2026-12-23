// Catalogue entries: editions — a digital file sold in numbered copies. Shape and rules: ../index.js.

module.exports = [
  {
    route: "POST /api/editions/:itemId/orders",
    summary: "start buying one numbered copy: makes a payment page at MoonPay Commerce and answers the buyer's own receipt address, where they pay",
    reach: "private",
    role: "guest",
    agent: false,
    note: "sits before the /api auth gates: a buyer has no account. The answer is only receiptUrl: open it in its own tab. It carries the claim secret after its #, shown this once and never sent to MoonPay. Answers 404 when not for sale, 409 when sold out, 429 after 6 orders from one address in ten minutes, 503 when this server has no MoonPay keys."
  },
  {
    route: "GET /api/editions/orders/:orderId",
    summary: "where one order stands: waiting, paid (with its copy number), expired, refund, review or refunded",
    reach: "read",
    role: "guest",
    agent: false,
    note: "needs the claim secret in the X-Edition-Claim header; a wrong one and an unknown order are the same 404. The answer has contact when the edition has one and the order is neither waiting nor paid."
  },
  {
    route: "GET /api/editions/orders/:orderId/receipt",
    summary: "the buyer's page: the Go to payment button, then the payment's progress, then the file",
    reach: "read",
    role: "guest",
    agent: false,
    note: "the same HTML for every order; the claim secret is after the # of its address, which never reaches the server, and the page keeps it in that browser for the way back from MoonPay."
  },
  {
    route: "POST /api/editions/orders/:orderId/file",
    summary: "download the buyer's own numbered GLB",
    reach: "private",
    role: "guest",
    agent: false,
    note: "needs the claim secret in the X-Edition-Claim header or a form field named claim; 402 until paid, 503 while MoonPay cannot be asked. A POST so the secret is never in an address."
  },
  {
    route: "GET /api/admin/editions",
    summary: "the editions for sale, how many copies of each are sold, and the orders a person still must refund or check",
    reach: "read",
    role: "admin",
    agent: false
  },
  {
    route: "PUT /api/admin/editions/:itemId",
    summary: "create or change an edition: title, price, size, pay link, on sale or not, and the GLB asset to sell",
    reach: "public",
    role: "admin",
    agent: false,
    input: {
      body: {
        type: "object",
        properties: {
          title: { type: "string", description: "1 to 120 characters" },
          priceUsdc: { type: ["integer", "string"], description: "USDC base units: 1000000 is 1 USDC. Must equal the price of the pay link" },
          editionSize: { type: "integer", description: "how many copies there will ever be; fixed once one is sold" },
          paylinkId: { type: "string", description: "id of a fixed-price USDC pay link at MoonPay Commerce, with its redirect switched on" },
          projectId: { type: "string", description: "project that holds the GLB" },
          assetId: { type: "string", description: "the GLB asset in that project; the server keeps its own copy; fixed once one is sold" },
          active: { type: "boolean", description: "on sale or not; false until said otherwise" },
          contact: { type: "string", description: "email or https address of the seller, linked on the buyer's page when something went wrong; empty for none" }
        }
      }
    },
    note: "fields left out keep their value. Active, on a server with MoonPay keys: the pay link is read first, and 400 bad_paylink says what does not fit (price, currency, fixed price, redirect), 502 paylink_unchecked that MoonPay did not answer. The original asset stays where it was: delete it or its project hands the file out for free."
  },
  {
    route: "POST /api/admin/editions/orders/:orderId/accept",
    summary: "accept an order in review: the buyer gets the next copy number and the file",
    reach: "private",
    role: "admin",
    agent: false,
    note: "only for the orders in toHandle, once. 409 sold_out when no copy is left, 409 not_waiting for any other order."
  },
  {
    route: "POST /api/admin/editions/orders/:orderId/refunded",
    summary: "close an order in review or refund after its money was given back at MoonPay; the buyer's page then says Refunded",
    reach: "private",
    role: "admin",
    agent: false,
    input: {
      body: {
        type: "object",
        required: ["note"],
        properties: { note: { type: "string", description: "1 to 300 characters, for the admins; the buyer does not see it" } }
      }
    },
    note: "sends no money. Only for the orders in toHandle, once; 409 not_waiting for any other order."
  }
]
