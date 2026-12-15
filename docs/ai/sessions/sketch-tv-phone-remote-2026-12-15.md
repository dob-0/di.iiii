# sketch/tv-phone-remote-2026-12-15

## 2026-12-15 — sketch of /tv, the TV remote on your phone (v1, then v2 "smart UI")

- v1 (owner N9703/N9704/N9711): what is on the TV, YouTube and Browser tiles, a send-a-link box. Owner: "sketch is ugly and the tv browser is so bad" (N9716), "we need to smart ui ... the wiki can't load" (N9719).
- v2 (N9740): search on the phone with pictures (a real YouTube Data API search of 10 Dec, saved in src/tv/tvSample.js), tap one and it plays on the TV, an on-the-TV bar with Stop at the bottom edge. Browser tile and web-page route dropped; file links marked not checked yet.
- Still undone: nothing is wired. Next, after his yes: a serverXR door on the local tier that sends DIAL/UPnP to the TV (a browser cannot reach the TV), live search through the YouTube Data API, the TV found by SSDP.
- src/tv/ is a sketch on this branch only; where it lives in the platform (tool vs project) is decided before any merge (the push gate's note).
