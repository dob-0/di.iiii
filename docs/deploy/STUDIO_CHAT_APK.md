# The studio chat as an installed app

> **2026-12-17: the APK is now iiii.id, the whole di.** Same package (`xyz.distudio.chat`) and same key, so on a
> phone that has the chat app the new APK installs over it with no uninstall (owner N10015). Nothing updates by itself:
> the file is handed out as before, each phone installs it. It opens `https://diiii.xyz/` (start `/`, scope the
> whole origin), shown name `iiii.id`, version 1.1.0 (code 5), target level 36. The web half below is unchanged:
> the chat's manifest and worker stay scoped to `/chat`, and the APK needs neither, because a Trusted Web Activity
> is verified by `assetlinks.json` for the whole origin. Offline for the whole di would need its own worker,
> designed and reviewed on its own, never the chat one moved.

`/chat` is an ordinary page. Two things turn it into something a phone installs:
a web manifest, and — for people who want a file to send rather than a link to
open — an Android APK that wraps the same address.

Nothing here is a second copy of the chat. Both routes open
`https://diiii.xyz/chat`; the app is a window, not a client.

## The web half (ships with the repo)

| file | what it does |
| --- | --- |
| `public/chat/manifest.webmanifest` | name, icons, `start_url: /chat`, `display: standalone` |
| `public/chat/icon-*.png` | 192, 512 and a maskable 512, cut from `public/suite/icon-512.png` |
| `public/chat-sw.js` | network-first worker, scope `/chat` only |
| `public/.well-known/assetlinks.json` | lets the APK own this origin — no address bar |

The APK itself is deliberately absent from that list — see **Where the file lives**.

The manifest link and the worker are registered by `src/chat/StudioChatSurface.jsx`
and nowhere else. **Do not move either into `src/index.html`.** Site-wide, the
browser would offer to install the whole platform under the chat's name, and the
worker would put a cache in front of the editor — a stale app shell handed to
somebody authoring a scene is a much worse bug than a chat that needs the network.

`assetlinks.json` is served two different ways, and both must keep working:
nginx serves it straight out of `dist/` on the hosted tiers, while a `di` install
has serverXR in front (`serverXR/src/index.js`, the `/.well-known/assetlinks.json`
route) because `express.static` ignores every path with a dot segment.

## The APK

Built with [bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) as a
Trusted Web Activity: a Chrome tab with no browser chrome, tied to the origin by
the fingerprint in `assetlinks.json`.

- project: `android-twa/` (git-ignored — it is generated, and it holds nothing
  that is not either in `twa-manifest.json` or downloadable)
- package id: `xyz.distudio.chat`
- signing key: `~/di-backups/keystores/dii-studio-chat.keystore`, alias `dii-chat`,
  password in `dii-studio-chat.password` beside it, mode 600.
  **Keep it.** An APK signed with a different key cannot update an installed one;
  losing it means every phone has to uninstall before it can install again.
- fingerprint in `public/.well-known/assetlinks.json`:
  `F0:F8:3F:…:FC:F8` — if the key is ever replaced, this file changes with it,
  and the change has to be deployed before the new APK will run without an
  address bar.

### Toolchain (main-desk, 2026-09-10)

The box had a headless JRE and no JDK, and no Android SDK at all:

```
~/android-sdk/                 command line tools, platform-tools, build-tools 34 + 36.1
~/android-sdk/jdk/             Temurin 17 (bubblewrap and Gradle both refuse JDK 25)
~/android-sdk/bin -> cmdline-tools/latest/bin
~/.bubblewrap/config.json      points at the two paths above
```

The symlink is not decoration: bubblewrap looks for `<sdk>/bin/sdkmanager`, a
layout the modern SDK does not use, and refuses the path without it.

### Rebuild

```bash
android-twa/build.sh
```

One command, no prompts: it regenerates the git-ignored Android project from `twa-manifest.json`
(`bubblewrap update`, pinned 1.28.1), keeps the target level at 36 or more, builds, signs with the key
(the password is read from its file inside the script, never printed or put on a command line), and prints the
key fingerprint, package, version, target level and shown name of the result. The SDK now lives at
`~/tools/android-sdk` (paths below are from 2026-09-10).

Output: `app-release-signed.apk` (the file to hand out) and
`app-release-bundle.aab` (only needed for a Play Store listing, which this is not).

Bumping the version is `appVersionName` / `appVersionCode` in
`twa-manifest.json` — raise the code by one for every build people install over.
Answer its prompts by hand; piping `yes` into it writes "y" into the version name.

### Where the file lives — NOT in public/

For about an hour on 2026-09-10 the signed APK was tracked at
`public/chat-app/di-studio-chat.apk`, which made it downloadable by anyone who
guessed the path. The owner's correction: **the studio's app is not for
everyone.** It is not in the repo and not on the web at all.

The file lives on the console's host, at `CHAT_APK_PATH`
(default `/var/lib/di-inner/di-studio-chat.apk`), and the inner console bot
(`@the_di_studio_bot`, "di.net") uploads it to whoever asks — which, since the
console answers the owner alone, means the owner. He forwards it to the people
who should have it; in Telegram that is one tap, and it costs no second copy.

```bash
scp android-twa/app-release-signed.apk dii-vps:/var/lib/di-inner/di-studio-chat.apk
```

The manifest and icons under `public/chat-app/` stay public, because installing
from the browser needs them and neither is the app.

### The dev-tier twin

`assetlinks.json` lists a second package, `xyz.distudio.chat.staging` (package id and
project folder keep the old `staging` name), signed with the same key. It exists
because an APK is host-locked: the only way to see the finished thing — no address
bar, the real room, a real phone — before it reaches the live site is to build the
same app against the dev tier and run that. The dev tier's address is
`dev.diiii.xyz`. The twin built so far is locked to `staging.di-studio.xyz`, a name
that no longer answers, so that build is dead: rebuild it with `host` set to
`dev.diiii.xyz` before using it. Its project is `android-twa-staging/` (git-ignored whole; it is
the prod manifest with four fields changed). Delete the entry if the twin is ever
retired.

### Traps

- **The icons are fetched over HTTP at build time.** Since 1.1.0 `iconUrl` points at the deployed
  `https://diiii.xyz/chat-app/icon-*.png` (no local server needed); `webManifestUrl` is gone, because the
  chat's web manifest starts at `/chat` and is not the app's. `host` and `fullScopeUrl` are what decide where the app goes.
- **The app is host-locked.** One APK opens one origin. A build for the dev tier is a
  different app from the build for the live site, and they cannot be swapped by
  changing a setting on the phone.
- **Without `assetlinks.json` deployed to that host** the app still runs, but
  Chrome draws its address bar across the top and it stops looking like an app.
