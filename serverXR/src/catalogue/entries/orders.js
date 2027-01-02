// Catalogue entries: orders — what visitors send from a space's own pages. Shape and rules: ../index.js.

module.exports = [
  {
    route: "POST /api/spaces/:spaceId/orders",
    summary: "send an order from a space's page: a code and what was ordered, nothing about the person",
    reach: "private",
    role: "guest",
    agent: false,
    input: {
      body: {
        type: "object",
        properties: {
          code: { type: "string", description: "3 to 20 capital letters, digits or -, made up by the page; the buyer writes to the shop with the same code" },
          items: {
            type: "array",
            description: "1 to 30",
            items: {
              type: "object",
              properties: {
                name: { type: "string", description: "the product, plain text of 1 to 80 characters" },
                count: { type: "integer", description: "1 to 99" },
                price: { type: ["number", "null"], description: "of one piece" },
                colors: { type: "array", items: { type: "string" }, description: "at most 12, each #rrggbb" },
                pictures: { type: "array", items: { type: "string" }, description: "at most 4 still png, jpeg or webp as data URLs" }
              },
              required: ["name", "count"]
            }
          },
          total: { type: ["number", "null"] },
          currency: { type: "string", description: "3 capital letters" }
        },
        required: ["code", "items"]
      }
    },
    note: "sits before the /api auth gates: a visitor has no account. Any other field is refused (400 unknown_field, also inside an item), so no name or contact is ever kept. 60000 characters in all, pictures of 8 million pixels together. 201 { ok: true, number }: the same order with its code again gets the same number and is kept once. Or { ok: false, code, error }: 400 names the field, 404 no_orders_here for any space that takes no orders (missing, private or switched off: it does not say which), 409 code_used when another order has the code, 409 full after 2000 orders, 413 too_large, 429 too_many after 120 orders from one address in ten minutes."
  },
  {
    route: "GET /api/spaces/:spaceId/orders",
    summary: "a space's orders, newest first, 200 at a time, with how many there are of each status and whether orders are switched on",
    reach: "read",
    role: "editor",
    agent: false,
    input: {
      query: {
        type: "object",
        properties: {
          status: { type: "string", description: "only new, working, done or cancelled" },
          before: { type: "integer", description: "the number the last answer gave as before: the older ones" }
        }
      }
    },
    note: "only for an account that can edit this space now, its owner and admins, also when the space is public or the orders are switched off. Not for guests, sync keys, editor tokens or di.bo. An item says how many pictures it has (pictureCount); one order has them. 403 needs_sign_in on a server without sign-in."
  },
  {
    route: "GET /api/spaces/:spaceId/orders/:orderId",
    summary: "one order, with its pictures",
    reach: "read",
    role: "editor",
    agent: false,
    note: "the same people as the list."
  },
  {
    route: "PATCH /api/spaces/:spaceId/orders/:orderId",
    summary: "set an order's status: new, working, done or cancelled",
    reach: "private",
    role: "editor",
    agent: false,
    input: {
      body: {
        type: "object",
        properties: { status: { type: "string", description: "new, working, done or cancelled" } },
        required: ["status"]
      }
    },
    note: "the same people as the list. Nothing else of an order can be changed."
  },
  {
    route: "DELETE /api/spaces/:spaceId/orders/:orderId",
    summary: "delete one order for good; there is no trash for orders",
    reach: "public",
    role: "editor",
    agent: false,
    note: "only the space's owner or an admin, in the browser."
  },
  {
    route: "PUT /api/spaces/:spaceId/orders/switch",
    summary: "switch orders on or off for a space",
    reach: "public",
    role: "editor",
    agent: false,
    input: {
      body: {
        type: "object",
        properties: { open: { type: "boolean", description: "true: visitors can send orders from this space's pages" } },
        required: ["open"]
      }
    },
    note: "only the space's owner or an admin, in the browser. Off for every space at first. 409 wrong_space for a sandbox and the shared open space. The orders already there stay readable when it is off."
  }
]
