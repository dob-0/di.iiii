## 2026-12-07 — further out, a card still keeps its text (N8813)

- After #1437 the owner zoomed further out on the rules board (below 1/2, the title tier) and the cards were empty: that tier drew the title alone by design, so #1437's rows stopped at 1/2.
- The title tier now draws the same rows (`CardSummaryLines`, one line each at 11px on screen, "+N" on the last line) while the card is at least 64px wide on screen; a narrower card keeps the title alone. The block tier (under 0.18) is unchanged. Card geometry is unchanged.
- Owner N8821: at the farthest zoom (the block tier, under 0.18) the cards were blank boxes. Every tier now draws the title, counter-scaled to 11px on screen; past 36 graph units it lies over the card's top (`farTitleLayout`, `.raw-graph-node-label.is-far`, one line, ellipsis) and the rows start under it. A card too short on screen for an 11px line (under about 0.13 for a small card) gets the largest title that fits it.
- Rules board at 722x738 @1.25: titles at 11px on 7 of 7 cards down to 0.141, 0 blank cards at every zoom down to 0.058; rows at 0.446 / 0.267 / 0.182: 47 / 34 / 19 lines (before: 0).
