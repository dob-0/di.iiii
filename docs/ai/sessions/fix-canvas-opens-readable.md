## 2026-12-07 — Nodes opens every canvas at a readable size, the rest scrolls

- The owner sent a picture of a 3-column board in a ~720 px di window: every card showed its title alone. The opening fitted the width (49 %), and below 11/13 a card drops its text (semantic zoom).
- He chose readable text over every card in view (N8712, N8713). The 11/13 legible floor that only phones had now holds for every opening and every untouched re-fit (`src/raw/utils/openingView.js`); Fit (H) is still the overview.
- The audit F1/F2/F7 tests now say the new rule: legible zoom, first card top-left, the rest continues right and below. All Nodes tests pass on di-work.
