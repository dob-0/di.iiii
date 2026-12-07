## 2026-12-07 — text assets say charset=utf-8, so a .md shows its letters right

- A .md asset opened in the di app showed Armenian letters and em dashes as mojibake ("Õ„ÕˆÕ’Ô¹ â€”"). The bytes were
  valid UTF-8; every asset door sent the stored type ("text/plain") with no charset, and with nosniff the browser
  reads that as windows-1252.
- `serverXR/src/assetCharset.js` `withTextCharset()`: text kinds (text/*, JSON, SVG, +json, +xml) get
  "; charset=utf-8" when their bytes are UTF-8 (first 1 MiB, answer kept in memory per path + size + mtime).
  Latin-1 / UTF-16 files keep the type they had (they read right under the old default); a charset the uploader
  named is kept; html/xml keep the types the safety helpers give them. Used by `serveFile` (space + commons doors)
  and the project asset door.
- Tests: `assetCharset.test.js` (unit), `assetCharsetContracts.test.js` (real server, space + project doors,
  GET / HEAD / Range; red without the fix). Seen in the di app at 480×776 and 766×830 (scale 1.25): 0 garbled marks.
- Open: assets are served `immutable` for a year, so a text file a browser already cached keeps its old header
  until that cache is bypassed. The upload policy refuses text/markdown and text/csv uploads (a .md arrives as
  text/plain); those kinds reach a space by follow / Drive import and are covered by the contract test on disk.
