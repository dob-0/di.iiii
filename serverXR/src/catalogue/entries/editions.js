// Catalogue entries: editions — a digital file sold in numbered copies. Shape and rules: ../index.js.

module.exports = [
  {
    route: "POST /api/editions/:itemId/orders",
    summary: "start buying one numbered copy: makes a payment page at MoonPay Commerce and answers the buyer's own receipt address, where they pay",
    reach: "private",
    role: "guest",
    agent: false,
    note: "sits before the /api auth gates: a buyer has no account. The answer is only receiptUrl: open it in its own tab. It carries the claim secret after its #, shown this once and never sent to MoonPay. Answers 404 when not for sale, 409 when sold out, 503 when this server has no MoonPay keys."
  },
  {
    route: "GET /api/editions/orders/:orderId",
    summary: "where one order stands: waiting, paid (with its copy number), expired, refund or review",
    reach: "read",
    role: "guest",
    agent: false,
    note: "needs the claim secret in the X-Edition-Claim header; a wrong one and an unknown order are the same 404."
  },
  {
    route: "GET /api/editions/orders/:orderId/receipt",
    summary: "the buyer's page: the Pay with card button, then the payment's progress, then the file",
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
    note: "needs the claim secret in the X-Edition-Claim header or a form field named claim; 402 until paid. A POST so the secret is never in an address."
  },
  {
    route: "GET /api/admin/editions",
    summary: "the editions for sale, how many copies of each are sold, and the orders a person must refund or check",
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
          active: { type: "boolean", description: "on sale or not; false until said otherwise" }
        }
      }
    },
    note: "fields left out keep their value. The original asset stays where it was: delete it or its project hands the file out for free."
  }
]
