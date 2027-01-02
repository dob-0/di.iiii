// Catalogue entries: agents. Shape and rules: ../index.js.

module.exports = [
  {
    route: "GET /ai/context",
    summary: "the one context as markdown, at the caller's level (public with no key); ?level= asks for a lower one, above the caller's is 403",
    reach: "read",
    role: "guest",
    agent: true,
    note: "the level is read from the caller's key, never from the request (aiContext.js); the MCP door's di_context tool reads this."
  },
  {
    route: "GET /api/agent-board",
    summary: "the operator's board of local Claude Code sessions (Ops Graph → Agents)",
    reach: "read",
    role: "guest",
    agent: false,
    note: "reads ~/.claude, whose transcripts can contain secrets — loopback + non-production (or DI_LOCAL=1) only, 404 otherwise. Not session-role gated."
  },
  {
    route: "GET /api/monitor",
    summary: "one snapshot of machines, network probes, agent sessions (every Claude login here), services, open PRs and operator feeds (tasks, shows) for Preferences → Monitor",
    reach: "read",
    role: "guest",
    agent: false,
    note: "lists machines, session titles, spaces and open asks — on a local server loopback + non-production (or DI_LOCAL=1) and admin, on the dev tier only the account ids in MONITOR_OWNER_USER_IDS (everyone else, admins too, gets the unknown-route 404), 404 on prod; adds reports, tiers, spaces, asks and map; commands come only from ~/.di/monitor.json, never from the request."
  },
  {
    route: "GET /api/monitor/stream",
    summary: "the monitor snapshot as server-sent events: one `snapshot` event whenever it changes (at most every 2 s), a heartbeat every 15 s",
    reach: "read",
    role: "guest",
    agent: false,
    note: "same gate as GET /api/monitor: on the dev tier only an account in MONITOR_OWNER_USER_IDS (others 404), 404 on prod, loopback + admin on a local server."
  },
  {
    route: "GET /api/monitor/prs",
    summary: "the open pull requests of the project repo (up to 50: number, title, author, draft, link) for Monitor → Work → Waiting to merge, read through the GitHub App and cached 60 s",
    reach: "read",
    role: "guest",
    agent: false,
    note: "same gate as GET /api/monitor: on the dev tier only an account in MONITOR_OWNER_USER_IDS (others 404), 404 on prod, loopback + admin on a local server. Answers ok:false with a plain reason when the App is not set up or lacks Pull requests: read."
  },
  {
    route: "GET /api/monitor/tasks",
    summary: "the owner's open asks from the ledger (state, age, who has it) and one ask's history, for Monitor → Tasks",
    reach: "read",
    role: "guest",
    agent: false,
    note: "same gate as GET /api/monitor: on the dev tier only an account in MONITOR_OWNER_USER_IDS (others 404), 404 on prod, loopback + admin on a local server. Reads only the configured ledger file."
  },
  {
    route: "POST /api/monitor/tasks",
    summary: "the owner marks one ask done, blocked, reopened or adds a note; written to the ledger through its own tool and logged",
    reach: "private",
    role: "guest",
    agent: false,
    note: "the owner only (others 404), a browser session on the same origin; fixed argument list, no shell, state and id allow-lists, text capped, Done needs evidence; 30 per minute (429); 404 on prod."
  },
  {
    route: "POST /api/monitor/report",
    summary: "a machine sends its own monitor panels (and, from main-desk, the open ledger asks); kept in memory, stale after 120 s",
    reach: "private",
    role: "guest",
    agent: false,
    note: "a terminal login (di login) of any signed-in account on the dev tier (ledger asks only from the owners in MONITOR_OWNER_USER_IDS), an admin on a local server; others 404; 256 KB cap; 404 on prod. Telemetry only: it changes nothing else."
  },
  {
    route: "GET /api/monitor/mine",
    summary: "the signed-in account's own machines (their reports, chats included); this is what the local Monitor pulls after di login",
    reach: "read",
    role: "guest",
    agent: false,
    note: "a terminal login or browser session on the dev tier returns only that account's machines, never another person's; 404 elsewhere and on prod."
  },
  {
    route: "GET /api/monitor/shared",
    summary: "the shared picture every machine's Monitor shows from dev: machines with versions, tiers, the freshest pull request list, spaces, asks, shows and tasks, built from the owners' machine reports (no chats or credits)",
    reach: "read",
    role: "guest",
    agent: false,
    note: "the owner's terminal login (di login) on the dev tier only; any other account, a browser session, a cross-site request, an API token, the local tier and prod get the unknown-route 404."
  },
  {
    route: "POST /api/monitor/ask",
    summary: "the owner types an ask on the overview page; stored and shown in the open asks",
    reach: "private",
    role: "guest",
    agent: false,
    note: "the owner only (MONITOR_OWNER_USER_IDS on the dev tier; others 404), a browser session, a terminal login is refused; 2000 characters, 30 per hour; 404 on prod."
  },
  {
    route: "GET /api/monitor/models",
    summary: "the owner's models on his Colab for Monitor → Models: units left, units per hour now, each group's state (running, starting, stopped), card, rate and rows; through di-models on the main server",
    reach: "read",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Read every 8 s at most (cache); keys stay on the main server."
  },
  {
    route: "GET /api/monitor/usage",
    summary: "the owner's AI use for Monitor → Usage: each plan login's weeks (meter readings, resets, early resets), every machine's chats and helpers by hour with login, model and title, keys, Colab and credits; through di-usage on the main server",
    reach: "read",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Read once a minute at most (cache); no message text; keys stay on the main server."
  },
  {
    route: "POST /api/monitor/models/:group/start",
    summary: "starts one group of his Colab models on use (di-models start → colab-llm.sh wake); the idle timer stops it after 20 quiet minutes",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Group from an allow-list; fixed argument list, no shell; 12 starts, stops and tries a minute (429). Spends his Colab units: his own use only (Colab's terms)."
  },
  {
    route: "POST /api/monitor/models/:group/stop",
    summary: "stops one group of his Colab models now (di-models stop → colab-llm.sh down); refused while it starts",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Group from an allow-list; fixed argument list, no shell; 12 a minute (429)."
  },
  {
    route: "POST /api/monitor/models/:group/try",
    summary: "sends his words to one running model and returns its answer (di-models try; words on stdin, 4000 characters)",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Group from an allow-list; the words go on stdin, never a command line; the answer key never leaves the main server; 12 a minute (429)."
  },
  {
    route: "GET /api/monitor/ring",
    summary: "the tool ring at the owner's pointer for Admin → Tool ring: its settings, the starting set, the installed programs it can hold, and whether the running ring has these settings; through di-tool-ring on this computer",
    reach: "read",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). 240 calls a minute (429)."
  },
  {
    route: "PUT /api/monitor/ring",
    summary: "saves the tool ring's settings (which tools, order, names, the button that opens it); the ring takes them at once",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). di-tool-ring checks them: built-in tools, web addresses, installed programs and desktop numbers only, never a command; settings on stdin, fixed argument list, no shell; the save before is kept."
  },
  {
    route: "POST /api/monitor/ring/draw",
    summary: "a picture of the ring as these settings make it, drawn by the ring's own code, with the place of each tile; saves nothing",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Settings on stdin, fixed argument list, no shell; 240 calls a minute (429)."
  },
  {
    route: "POST /api/monitor/ring/back",
    summary: "goes back to the tool ring's settings before the last save; a second time goes forward again",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Fixed argument list, no shell."
  },
  {
    route: "GET /api/monitor/term",
    summary: "the agent chats running on this computer's di-chat tmux socket: name, title, folder, size, watchers, ended",
    reach: "read",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage)."
  },
  {
    route: "GET /api/monitor/term/stacks",
    summary: "the dev stacks di-dev lists, for the Chats tab's page pane",
    reach: "read",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage)."
  },
  {
    route: "POST /api/monitor/term/stacks/:tree/up",
    summary: "starts one dev stack by its tree name through di-dev up",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Tree name checked (letters, digits, dot, dash, underscore); fixed argument list, no shell."
  },
  {
    route: "POST /api/monitor/term/start",
    summary: "starts a new background chat (di-chat --bg) in a folder a chat already uses",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Name and folder checked; fixed argument list, no shell."
  },
  {
    route: "POST /api/monitor/term/:name/type",
    summary: "types one line into that chat's own pane as keys, then Enter (his answer, never a paste)",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). One line, control characters removed, length capped."
  },
  {
    route: "POST /api/monitor/term/:name/close",
    summary: "closes that chat the way it closes itself (/exit)",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage)."
  },
  {
    route: "POST /api/monitor/term/:name/keys",
    summary: "sends raw keys from the page's terminal to a chat the page is watching",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Only to an open watch of this page; size capped."
  },
  {
    route: "POST /api/monitor/term/:name/size",
    summary: "sets the size of a watched chat when this page leads it (another client keeps its own size)",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage)."
  },
  {
    route: "GET /api/monitor/term/:name/watch",
    summary: "the chat's pane as server-sent events: first screen, live bytes, size and end",
    reach: "read",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). At most 6 watches: at the cap the oldest makes room and is told why; heartbeat every 20 s."
  },
  {
    route: "POST /api/monitor/term/:name/unwatch",
    summary: "ends this page's watch of a chat when the page leaves it (frees it even if a proxy keeps the stream open)",
    reach: "private",
    role: "admin",
    agent: false,
    note: "the local tier only (dev and prod answer the unknown-route 404), Monitor admin gate, a browser on this same computer at di's own address with nothing in between (DI_ALLOW_LAN_DEVICES does not open it), di's own page only (Sec-Fetch-Site same-origin, requireOwnPage). Only an open watch of this chat, by its id."
  },
  {
    route: "GET /api/agent-board/session/:sessionId",
    summary: "one local Claude Code session's detail from the agent board",
    reach: "read",
    role: "guest",
    agent: false,
    note: "same loopback/local-operator-only guard and secret-exposure risk as GET /api/agent-board."
  },
  {
    route: "GET /api/agent-runs",
    summary: "local `claude -p` runs launched from this machine and their status",
    reach: "read",
    role: "guest",
    agent: false,
    note: "loopback + non-production (or DI_LOCAL=1) only. Not session-role gated."
  },
  {
    route: "POST /api/agent-runs",
    summary: "spawn a local `claude -p` process with a prompt and working directory, and start capturing its output",
    reach: "private",
    role: "guest",
    agent: false,
    note: "spawns a real child process, confined to the di.iiii checkout/worktrees; loopback + non-production (or DI_LOCAL=1) only."
  },
  {
    route: "GET /api/agent-runs/:id",
    summary: "one local agent run's status and output tail",
    reach: "read",
    role: "guest",
    agent: false,
    note: "loopback + non-production (or DI_LOCAL=1) only."
  },
  {
    route: "POST /api/agent-runs/:id/stop",
    summary: "stop a running local agent process",
    reach: "private",
    role: "guest",
    agent: false,
    note: "loopback + non-production (or DI_LOCAL=1) only."
  },
  {
    route: "GET /api/ai/chats",
    summary: "list the caller's own saved AI chat threads",
    reach: "read",
    role: "viewer",
    agent: false,
    note: "requires a real signed-in account (not a guest session)."
  },
  {
    route: "POST /api/ai/chats",
    summary: "start a new AI chat thread",
    reach: "private",
    role: "editor",
    agent: false,
    note: "requires a real signed-in account (not a guest session)."
  },
  {
    route: "DELETE /api/ai/chats/:chatId",
    summary: "delete one of the caller's chat threads",
    reach: "private",
    role: "editor",
    agent: false,
    note: "requires a real signed-in account (not a guest session)."
  },
  {
    route: "GET /api/ai/chats/:chatId",
    summary: "a chat thread and its messages",
    reach: "read",
    role: "viewer",
    agent: false,
    note: "requires a real signed-in account (not a guest session)."
  },
  {
    route: "PATCH /api/ai/chats/:chatId",
    summary: "rename a chat thread",
    reach: "private",
    role: "editor",
    agent: false,
    note: "requires a real signed-in account (not a guest session)."
  },
  {
    route: "POST /api/ai/chats/:chatId/messages",
    summary: "send a message in a chat thread and stream the reply back over SSE (Claude, or a local model as fallback)",
    reach: "private",
    role: "editor",
    agent: false,
    note: "text/event-stream response, and requires a real signed-in account with an AI connection (or a local machine that can answer instead)."
  },
  {
    route: "GET /api/ai/providers",
    summary: "whether the caller has a Claude API key connected, and whether a local Claude/local model is available on this machine",
    reach: "read",
    role: "viewer",
    agent: false,
    note: "requires a real signed-in account (not a guest session)."
  },
]
