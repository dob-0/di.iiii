## 2026-12-14 — diiii: di's own OpenCode, local model first, team model for short questions

- New `di code` (and the `diiii` name, a third copy of the same shim): fetches OpenCode v2.5.1 (MIT, anomalyco/opencode), pinned,
  checksum from the GitHub release API, under `~/.di/tools/opencode/<v>`, and starts it with `OPENCODE_CONFIG_DIR=~/.di/opencode`
  (config layer, not a fork). Kit in `scripts/di/code/kit/`: providers, agents `di` and `ask`, di theme.
- Measured first: stock OpenCode's first request is ~4,840 tokens (Qwen3 tokenizer), so the team model (4096) cannot carry it.
  Agent `di` (own short system prompt, deny-all then six tools) is ~1,940 tokens and runs on the person's local Ollama model, picked
  by memory from the team guide, made with an 8k-32k context. Agent `ask` (no tools, ~260 tokens) runs on model.diiii.xyz with a team key.
- Real runs on di-work: setup exit 0; the `ask` agent answered through the team gate in 4.5 s; the 1.7B on a 2015 i5 did not finish
  a one-line edit in 10 minutes (too slow there).
- Still undone: TUI pictures at real sizes, Windows and Mac runs, `--standalone` launch check, fresh review; di's own llama.cpp
  runner (keeper.mjs) so no Ollama install is needed.
