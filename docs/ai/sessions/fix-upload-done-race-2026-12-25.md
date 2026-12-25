## 2026-12-25 — A file sent in parts says "done" only once it can be cleared

- `GET /api/spaces/bundle/uploads/:id` answered `done` while the job was still putting its files away, and `DELETE` answered 409 until it had. A sender that cleared at once was refused, and `bundlePartsContracts.test.js` failed now and then (expected 200, got 409).
- Now the result is told only when the upload can be cleared; until then it says `importing`, which senders already wait on.
- The other end of the same moment is closed too: a job that ended while its state was being read could be told as "the server restarted".
- Guards: `serverXR/src/routes/bundleParts.test.js`, "the end of the job" (both held open by hand, no timing; each red without its half of the fix).
