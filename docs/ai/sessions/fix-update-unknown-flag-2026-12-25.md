## 2026-12-25 — `di update` refuses what it does not know

- `di update --check`, `di update -h` and `di update check` all started a real install: the command read the options it knew and ignored the rest.
- `di update --from` or `--channel` with the value forgotten did the same, and is refused too.
- Now the first thing it does not know is named, the options it takes are listed, and nothing is read, locked or downloaded.
- The list is `UPDATE_FLAGS` in `scripts/di/cli.mjs`; an option added to the command goes in there too, or it is refused.
- Guard: `scripts/di/cliRouting.test.js`, "`di update` with something it does not know".
