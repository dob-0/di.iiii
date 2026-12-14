## Models: the Monitor's Models tab (owner N9316, 2026-12-14)

Sketch stage (B6). `src/components/preferences/MonitorModels.jsx` + `src/styles/models.css`: his models on his own Colab,
grouped by the card that runs them (T4 text, G4 code, L4 picture/voice/speech-to-text/music, A100 3D next), each with state,
units per hour, hours left, start time, one Start, and a try box with the answer under it. Numbers are the measured ones of
12-14 (colab-llm README, the create-models pilot, Colab's balance read). At `/models-sketch` on the dev server only (DEV-only
mount in RootApp; nothing ships in a build). Wiring waits for the owner's yes: a main-server side holds keys and calls the
on-demand start/stop; owner only (Colab terms).

Build (owner's yes N9350, 2026-12-14): the tab is real. `serverXR/src/monitorModels.js` runs one program, `di-models`
(di-atlas `tools/colab-models`), with a fixed verb and an allow-listed group; words on stdin; no key in di. Routes
`/api/monitor/models` (+ `/:group/start|stop|try`) in `routes/modelsRoutes.js` take the chats' local door (local tier, admin,
same machine, own page; 12 actions a minute). `MonitorModels.jsx` reads them (30 s, 8 s while a card starts); Make it on a
stopped model starts it and sends the words when it runs. Tab beside Chats, key 9 (1-8 unchanged). The DEV-only sketch page is gone.
Wiki: `monitor-models`.
