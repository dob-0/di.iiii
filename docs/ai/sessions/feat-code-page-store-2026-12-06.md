## 2026-12-06 — code pages keep their own values in the project (page store bridge)

- A code page posts `{ type: di-code-page-store, id, op: get|set, key, value }` to its host; the host keeps the value in `presentationState.pageStore` (JSON text per key) through the project ops, so a reload, `di follow` and every machine see it. Logic `src/components/codePageStoreBridge.js`, rules and page helper `docs/architecture/CODE_PAGE_STORE.md`.
- Wired: Studio code pane (Studio sync queue, outside undo; not in a preview card), page view and public viewer (ops straight to the project; not in a preview card or embed), old editor canvas answers `no store`.
- Tests: `codePageStoreBridge.test.js` (allow/deny, caps, rate, conflict retry, lagging document, set -> reload -> get) and `serverXR/src/codePageStoreContracts.test.js` (set -> reload -> get through a real serverXR after a 409).
- Not built: host-side coalescing of fast writes; whole-document PUT tools still drop values written between their read and write (as for every edit).
