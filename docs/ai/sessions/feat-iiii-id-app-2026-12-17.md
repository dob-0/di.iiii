## iiii.id: the Android app opens the whole di

- The owner's app (package `xyz.distudio.chat`, his key) is now `iiii.id`, start `/`, scope the whole `diiii.xyz`
  origin, version 1.1.0 (code 5), target level 36, any orientation. Installed chat apps update into it (owner N10015).
- `android-twa/build.sh`: one-command rebuild (bubblewrap 1.28.1 pinned), prints fingerprint, package, version, target, label.
- Seen 2026-12-17 on the Pixel 11 Pro emulator (API 37, Chrome 149): opens di full screen with
  no address bar ("Running in Chrome" note = verified TWA); Google sign-in reaches Google's account chooser and
  consent page inside the app (no embedded-webview block). The final Continue on the consent page is the owner's tap.
- Update tested 12-17: the old chat app (1.0.3, code 4, start /chat, rebuilt from dev's manifest with the same key) installed,
  then `adb install -r` of 1.1.0: versionName 1.1.0, same first-install time (no uninstall), opens di's home.
- OPEN: sign-in completes only after the owner's Continue on Google's consent page; the return to diiii.xyz is not yet seen.
- Not done: offline worker for the whole di (needs its own design); Play listing.
