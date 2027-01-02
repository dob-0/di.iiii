# The iiii app: a whole di on the phone

One Android package. Tap the icon: di opens full size, from a di that runs on the phone itself, inside a
full Linux that the app carries: **di.stro**, our system, made on Arch Linux, in a phone edition. No Termux, no root, no internet needed. Undo: uninstall it. Android asks
then whether to keep what you made inside; files you saved are in Downloads/iiii and stay.

| Part | What it is | Where |
|---|---|---|
| Window | Kotlin: start line, di, camera and microphone questions, and di.stro's command line, drawn by xterm.js | `app/` |
| Engine | Rust: unpacks Arch, keeps di running (starts it again when it ends), opens terminals | `engine/` |
| di.stro | Arch Linux packages from `arch/packages.txt`, our name and settings on top from `arch/files/` | `arch/` |
| di | the same runtime package every machine gets, `di-runtime-<version>.tar.gz` | from the release |
| proot | runs Arch without root rights. Termux's build, GPL-2.0, a separate program | `proot.sha256` |

Arch itself is not written in Rust: it is thousands of programs on the phone's own Linux kernel. Ours, the
part that carries and runs it, is.

## Build

    (cd .. && npm run di:pack -- --version=<number>-dev.<commit>)   # or the runtime of a release; each build has a name of its own
    ./build.sh x86 di-runtime-<version>.tar.gz     # the test phone on a computer
    ./build.sh arm di-runtime-<version>.tar.gz     # a real phone

Needs: Android SDK 36, NDK r29, Rust (pinned in `engine/rust-toolchain.toml`), Node, `uvx`, and on the
computer Arch's `arch-install-scripts`. No root rights. `./build.sh x86 <runtime> "engine app"` makes only
those parts again. `IIII_KEYSTORE=<file> ./build.sh arm …` signs it with our key: Android takes an update only from the same key.

Tests: `cd engine && cargo test`, `node --test android-arch/phone.test.mjs`.

## How it holds together

- **Android 10 and later start programs only from the app's library folder.** So proot and its loader are
  packed as `lib*.so`; every program in Arch is mapped into memory by that loader.
- **Updates never touch the person's work.** Arch is unpacked once. An app update lays its di beside the one that
  runs, and `take-brought.mjs` puts it in place with di's own update steps: never back to an older one than `di update`
  already brought, with a copy of the work first when the new one changes how work is stored, and one version before is kept.
- **The command line belongs to the app, not to the window** (`Shell.kt`). Swipe the window away: what runs in Arch
  runs on, and the next window shows it. Out of sight nothing is drawn, so a long build runs at full speed. It ends with "Stop iiii" in the notice, where programs get two seconds to close.
- **Arch stays one tap away when di will not start**, so the person can look and repair.
- **The few files that start di inside Arch** (`app/src/main/assets/arch-side/`) are written again at each start, so
  they always belong to the app version that runs.
- **A start that was cut off** never leaves half an Arch that looks whole: it goes to `*.partial`, to the disk, and only
  then gets its name. A phone without the room is told how much it needs, before anything is unpacked;
  when only the newer di of an app update does not fit, the one before starts.
- **Only the app's own window reaches di.** Every app on a phone shares 127.0.0.1 and di treats that address as
  its owner. So di makes a new key each time it takes its port (`phone.cjs`) and refuses every request without it; the
  window holds it as a cookie for `diiii.localhost`. In Arch the `di` command and Node programs that use `fetch` send it by
  themselves; any other program sends the cookie `iiii_key` with what `/opt/iiii/key` says. A browser tries that name at
  `[::1]` first, so the engine holds the same port there and answers nobody: another app would be handed the key. The new di that
  `di update` tries on another port before it takes over has a key of its own, `/opt/iiii/key-<port>`, until di starts on its own port again.
- **The engine keeps one di running.** It starts it again when it ends by itself. `di down`, `di up` and `di update` in
  Arch work as on a laptop: the engine keeps out of the way. After three failed starts, or two minutes without an answer, the
  window shows what di said and a tap tries again.
- **What di saves out goes to Downloads/iiii, and its Copy buttons copy**, as in a browser (`phone.js`, `Phone.kt`).
- **One bar.** On a phone di's pages have a bar at the thumb, and its last word is di.stro. The window tells the page that it is this app
  (`iiii-app/<version>` in the browser's name); the page's button opens `iiii-app://stro`. While a page shows that bar the app's own
  strip, with the same five words, is away; it comes back in the command line, on a wide screen and when di does not run. Android's
  back leads from the command line to the page as it was.
- **di.stro on a phone** is the name, the rings, the colours and the command line of the computer edition, without its window
  programs. Arch's name file is written by the same pacman hook as there, so an Arch update does not take the name away. The greeting
  (`arch-side/stro*`) comes new with each app version, the prompt is part of the system, and the person's own fish settings win over both.
- **Links opened in Arch** go through `xdg-open` (`arch/files/usr/local/bin/`): di's own open in the di tab, any other in the
  phone's browser. A link opened while another app is in front waits until iiii is looked at again. The "copy" key takes what a mouse marked, or else what is on the screen.
- **Claude Code and di's chat come by themselves** (`arch-side/bring-tools.sh`), the first time the phone is on a network that counts no
  megabytes and has 1.5 GB of room; what is half here when that network goes waits for the next one. Typed before that (`claude`, `diiii`) each comes at once. Claude Code is not ours to pack, so it comes from Anthropic by Anthropic's own installer. `diiii` is
  `di chat` with the model that runs on the phone (`../docs/deploy/DI_CLI.md`). It believes only the keeper that di itself started, and what you name in
  `DI_CHAT_MODELS`: any app on a phone can answer on 127.0.0.1, and whoever answers as the model tells the chat what to do.
- **The command line has its own letters**, JetBrains Mono. A phone's own "monospace" differs from maker to maker, and some lost the feet of g, p and y.
- **pacman's signing key is made on each phone** at the first start, never shipped.

## Wi-Fi debugging that stays on

For who develops on the phone. Android turns Wi-Fi debugging off at each restart and whenever the Wi-Fi goes; the app turns it on again
(`Debugging.kt`), once each time the phone joins a Wi-Fi, also after a restart and with the window away. It needs no other app (no Termux, no Shizuku) and one yes from the person:

    phone pair PORT CODE     # in di.stro; Settings, Developer options, Wireless debugging, Pair device with pairing code shows both

or, from a computer that already has adb (what `phone pair` does too: the right itself, and no battery saver, which would keep the app from starting after a restart):

    adb shell "pm grant xyz.distudio.iiii android.permission.WRITE_SECURE_SETTINGS; cmd deviceidle whitelist +xyz.distudio.iiii"

| In di.stro | |
|---|---|
| `phone` | the phone's own shell, with adb's rights |
| `phone debug off` / `on` | leave it off, or keep it on again |
| `phone debug` | how it stands; changes nothing |

Without that yes, or with Developer options switched off, the app does nothing here. On a Wi-Fi that is new to the phone Android asks the person first, and who turns it off in Settings is left
alone until the phone joins a Wi-Fi again. Only computers that were paired get in. adb's own server listens in a file of di.stro and not, as usual, on a port:
every app on a phone shares 127.0.0.1, and an open adb server would hand any of them the phone's shell. After a restart it can take the app a few
minutes: Android itself decides when an app may run again.

A di.stro from before 0.3.0 does not have adb; `phone` offers to bring it.

## Limits

- Size: about 490 MB to install, and 1.8 GB more once unpacked at the first start (measured on the test phone).
- Android runs it as a background service with a notice; a phone maker's battery saver may still end it. Android 12 and
  later also end an app's programs when all apps together have more than 32 of them; a big `make -j` can reach that. Developer
  options has a switch for it ("Disable child process restrictions").
- On an x86 phone (the test phone) Android refuses the old `creat` call that GNU tar uses; `arch/x86/creat.c` bridges it.
  Arm phones never had that call.
- The engine asks di by plain http. An Arch where someone set up a certificate for di (`di name`) starts without it.
- No root rights: nothing in Arch can change the phone. USB light interfaces need their own part.
- AR scanning and Google sign-in do not work inside an app's own window yet; both need Chrome, and Chrome does not
  hold the key. Open work.

## Licences

`LICENCES.head` lists them; `build.sh` adds the texts, and the app carries the whole as `/opt/iiii/LICENCES`.
Before the app goes to other people: keep the sources of proot and libtalloc ourselves (GPL-2.0 section 3), not only a link.
