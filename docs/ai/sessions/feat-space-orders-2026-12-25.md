## 2026-12-25 — A space's page can take orders with a code, and its editors see them in one list

- A visitor sends an order from a code page, without an account: `POST /api/spaces/:spaceId/orders`, registered before the `/api`
  gates like the open call. The list is at `/<space>/studio/orders`, linked from Manage on the Spaces page.
- An order is a code and what was ordered. The buyer writes to the shop with the same code, so the table has no column for a
  person, and any other field is refused (`unknown_field`) instead of dropped. Orders with a name and a contact: not in this version.
- Off in every space at first; the owner or an admin switches it on. A space that is missing, private, in the trash, switched off,
  a sandbox or the open space gives one and the same 404, headers too.
- The sending page always hears a clear yes or no, whatever says no: the send limit, a full disk, a broken body
  (`serverXR/src/orders/orderAnswers.js`). That file also reads the body itself, because the server's own JSON reader writes a piece
  of a broken body into the log.
- Who may read and change: `serverXR/src/orders/orderRights.js`, asked on every request from the account's own row. The `/api`
  gates are not enough: they let every visitor read a public space, a guest carries the role editor, and a session can be a minute
  behind. The owner and admins also switch and delete, in the browser only (reach `public`).
- 51 characters are enough for a webp of 8000 x 8000, which opens into 256 MB, and the list draws the pictures by itself. So the
  server reads the size of every picture before it takes an order: 8 million pixels together. `sharp().metadata()` reads only the
  head of the file.
- One address may send 120 orders in 10 minutes: at an event all phones share one address.
- The list leaves the pictures out (200 orders could have 12 MB) and the page reads them when a row comes into sight.
- Orders go with the space's row (CASCADE), `moveSpace` takes them along, and the idle sweep keeps a space that holds orders.
- Without sign-in on a di (`REQUIRE_AUTH=false`) orders cannot be private, so they are off there, and the page says so.
- The wiki article has the first code example: a text with line breaks is drawn as code, and Ask di leaves it out of its answers.
- The box before a space is deleted, its row in the Trash and "Remove for good" say how many orders go with it (`orders` of the
  footprint, `orderCount` of a trashed space). Without orders they read as before.
- A picture that moves is refused. `sharp().metadata()` gives `pages` for a moving webp, but nothing for a moving png, which browsers
  play: that one has an `acTL` chunk. A name may not turn the direction of the text, nor carry more than 4 accents on one letter.
- Tests: `npx vitest run serverXR/src/orders serverXR/src/orderContracts.test.js src/studio/components/SpaceOrders.test.jsx src/wiki/orderExample.test.js`.
