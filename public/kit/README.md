# public/kit

The stills on the Kit cards (`/tools`, `src/kit/kitCatalogue.js`). Each is a real
screenshot of that surface in di.iiii, nothing drawn or mocked: the top 16:9 of a
1440×900 Firefox screenshot, resized to 640×360, WebP quality 72 (2–21 KB each).

| taken | of | by |
|---|---|---|
| 2026-09-28 | every other card: the rehearsal tier, signed out | the kit audit's Playwright sweep (di-atlas `audits/2026-09-28-kit/`) |
| 2027-01-02 | `spaces.webp`, `publishing.webp` (the Support page) and `studio.webp` (photos with people in them made unreadable): the rehearsal tier, signed out | a headless browser, same size and cut |
| 2026-09-28 | `light.webp`: the lighting desk at `/light/` on a local install, Art-Net off the wire | the same day's Kit build, local stack |

Content: di.iiii's own pages and the works shown on them (WCC's artist projects, the
Support page, br_id_ge). Licence: the program is AGPL-3.0; the works' pictures
belong to their authors and appear here only as they appear on the public site.

To remake one: screenshot the surface at 1440×900, then
`sharp(src).extract({top:0,left:0,width:1440,height:810}).resize(640,360).webp({quality:72})`.

Ships in: the hosted site and every local pack (`kit` is in `PROGRAM_PUBLIC_DIRS`,
`src/works/buildProfile.js`). A local pack without it shows a broken picture on each of the 21
picture cards of `/tools` (counts of 2026-10-26: the page has 30 cards, the other 9 show text);
`src/works/localProfile.test.js` fails if a card's picture is not under a carried entry.
