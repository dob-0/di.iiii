## 2026-12-25 — The push check finds our private word list by itself

- With no variable set, `npm run check:layers` takes the private list from its place under the home folder and says so in one
  line, without any word of it; a machine without the list is not stopped. A list that is there and cannot be read stops the check.
- The push checks now show that line.
- New general rule: a network card address outside the documentation range is refused in every file, test files too. Measured:
  no hit in the last 600 merges into dev (1,417,788 added lines).
- `AGENTS.md` and the generated AI rule files name one model, Opus (owner choice 2026-11-29). The routing page they point to said
  the opposite, "the cheapest model that can do the job"; it now opens with that choice and keeps its tables for a small plan.
- Checked: `scripts/check-layers.test.js` 22 of 22; 4 of them fail on the old code. Not checked: Windows.
