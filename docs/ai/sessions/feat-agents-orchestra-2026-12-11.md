## Agents orchestra: the Monitor's Chats tab (owner N9179, 2026-12-11)

Sketch stage (B6). `src/components/preferences/MonitorOrchestra.jsx` + `src/styles/orchestra.css`: every agent chat as a
Monitor card with one-tap answers, its page in one pane, week pace, clash lines, start/close. Sample data only, at
`/orchestra-sketch` on the dev server (DEV-only mount in RootApp; nothing ships in a build). Wiring waits for the owner's yes:
rows from the chats block (monitorChats.js), taps through the approve tap (Job D, /api/asks).
