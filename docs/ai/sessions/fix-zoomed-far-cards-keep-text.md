## 2026-12-07 — further out, a card still keeps its text (N8813)

- After #1437 the owner zoomed further out on the rules board (below 1/2, the title tier) and the cards were empty: that tier drew the title alone by design, so #1437's rows stopped at 1/2.
- The title tier now draws the same rows (`CardSummaryLines`, one line each at 11px on screen, "+N" on the last line) while the card is at least 64px wide on screen; a narrower card keeps the title alone. The block tier (under 0.18) is unchanged. Card geometry is unchanged.
