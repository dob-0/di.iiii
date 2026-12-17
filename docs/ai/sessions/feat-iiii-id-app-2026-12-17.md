## iiii.id: the Android app opens the whole di

- The owner's app (package `xyz.distudio.chat`, his key) is now `iiii.id`, start `/`, scope the whole `diiii.xyz`
  origin, version 1.1.0 (code 5), target level 36, any orientation. Installed chat apps update into it (owner N10015).
- `android-twa/build.sh`: one-command rebuild (bubblewrap 1.28.1 pinned), prints fingerprint, package, version, target, label.
- Seen 2026-12-17 on the Pixel 11 Pro emulator (API 37, Chrome 149): installed over nothing, opens di full screen with
  no address bar ("Running in Chrome" note = verified TWA); Google sign-in reaches Google's account chooser and
  consent page inside the app (no embedded-webview block). The final Continue on the consent page is the owner's tap.
- Not done: offline worker for the whole di (needs its own design); Play listing.
