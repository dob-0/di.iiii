## Models: the Monitor's Models tab (owner N9316, 2026-12-14)

Sketch stage (B6). `src/components/preferences/MonitorModels.jsx` + `src/styles/models.css`: his models on his own Colab,
grouped by the card that runs them (T4 text, G4 code, L4 picture/voice/speech-to-text/music, A100 3D next), each with state,
units per hour, hours left, start time, one Start, and a try box with the answer under it. Numbers are the measured ones of
12-14 (colab-llm README, the create-models pilot, Colab's balance read). At `/models-sketch` on the dev server only (DEV-only
mount in RootApp; nothing ships in a build). Wiring waits for the owner's yes: a di-server side holds keys and calls the
on-demand start/stop; owner only (Colab terms).
