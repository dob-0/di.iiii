# fix/ring-two-lines-2026-12-25

## 2026-12-25 — Admin → Tool ring says what Press and Merge do

The tool ring gets two tools, Press and Merge (di-atlas #493, owner N11714). Admin → Tool ring lists what each tool does; it had
no line for these two.

- `src/components/preferences/ToolRingSection.jsx`: `DOES` has `press` and `merge`.
- Without the new ring installed nothing changes: the page draws the tools the ring itself names.
- Without the two lines the page took both for tools the user added: a program to pick, Remove, and twice after Starting set.
- Tests: `ToolRingSection.test.jsx`, 14 passed, one new for these two.
