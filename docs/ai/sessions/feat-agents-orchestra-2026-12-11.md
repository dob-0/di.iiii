## Agents orchestra: the Monitor's Chats tab (owner N9179, 2026-12-11)

Sketch stage (B6). `src/components/preferences/MonitorOrchestra.jsx` + `src/styles/orchestra.css`: every agent chat as a
Monitor card with one-tap answers, its page in one pane, week pace, clash lines, start/close. Sample data only, at
`/orchestra-sketch` on the dev server (DEV-only mount in RootApp; nothing ships in a build). Wiring waits for the owner's yes:
rows from the chats block (monitorChats.js), taps through the approve tap (Job D, /api/asks).

Built (12-12, N9217): the Chats tab for real (key 2). The lead chat's own terminal live in the page (xterm.js over a tmux control-mode
door, `/api/monitor/term*`, local tier + same machine strictly + own page + admin), typing box, the lead's question as taps typed into it,
Watch / Back, Close chat (/exit), New chat (di-chat --bg), pages with Show / Reload / Own window / Close and Start it for a stopped stack.
Sketch mounts removed. Not built: the reporter path that answers chats from a Monitor on dev (taps type locally), the week-pace bar.
