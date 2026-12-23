## 2026-12-23 — the edit checks run again, and the local chat has no tools (N11326)

- Eight Edit/Write hooks in `.claude/settings.json` read `CLAUDE_TOOL_INPUT_FILE_PATH`, which Claude Code never sets: each one left at its first line. No schema reminder, no lint after an edit, no wiki or agent-docs check ran from a hook.
- Now one script, `scripts/edit-checks.mjs` (`before` and `after`), reads the hook's JSON from stdin. Reminders reach the chat as `additionalContext`, once per session; a failed check exits 2 with its text. Seen in a real chat: the schema reminder arrived word for word.
- The works-boundary look moved from before the edit to after it: before, it read the old file.
- `localClaudeRunner` told the model it had no tools while the operator's own settings allowed them. Measured with the CLI: 153 tools, 8 MCP servers, and it read a file in its folder. Now `--tools ""`, `--strict-mcp-config`, `--disable-slash-commands`, `--setting-sources ""`: 0 tools, 0 servers.
- Tests: `scripts/edit-checks.test.js` runs the command as written in the settings; `localClaudeRunner.test.js` holds the arguments.
