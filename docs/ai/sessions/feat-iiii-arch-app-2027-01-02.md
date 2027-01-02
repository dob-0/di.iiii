## 2027-01-02 — the iiii app: a whole di inside its own Arch Linux on the phone

- New folder `android-arch/`: an Android app with its own icon that carries a full Arch Linux and di. Tap it
  and di runs on the phone itself, with no internet, no Termux and no root. Arch's command line is one tap away.
- The engine (unpack, keep di running, terminals) is ours, in Rust, with its own tests. Arch runs through proot.
- Every app on a phone shares 127.0.0.1, where di trusts its caller as the owner. So di makes a key at each
  start and refuses every request without it (`app/src/main/assets/arch-side/phone.cjs`).
- A second fresh review found that another app could still catch that key: a browser asks `diiii.localhost` at `[::1]` before
  127.0.0.1. Played on the test phone it did. The engine now holds that second address, and the same attack is refused.
- Programs ask a terminal questions and wait for the answer (fish: ten seconds at a prompt). What was asked while the command
  line was out of sight is answered when it is looked at again.
- An update brings a newer di beside the old one and never touches Arch or the person's work. It uses di's own update steps
  (copy of the work first, one version kept) and never goes back behind what `di update` brought.
- A fresh review found two things that had to change, both changed and seen on the test phone: when di does not start, Arch is
  still one tap away; and the command line runs on when its window is swiped away.
- The engine follows the `di` command in Arch: `di down` stays down, `di up` brings the di tab back, `di update` is left alone.
- A third look found that `di update` in Arch could not end well: the new di it tries first on another port refused its own
  `di` command. Each di has a key for its port now, and the update was run on the test phone. A phone with no room for the newer
  di of an app update starts the one it has and says so.
- Arch now brings gcc and make. Links opened in Arch reach the di tab or the phone's browser. The licence list is in the app.
- The phone's keyboard no longer guesses words in the command line (it doubled a letter after a capital).
- Found on the test phone and fixed: `di status` in Arch did not know the app's own di; Copy buttons and saved files went
  nowhere in an app window; "Save to file" failed on an x86 phone because tar's `creat` is refused there.
- Found in di itself, not changed here: opening a saved space under another name on the machine it came from is offered
  and then refused, because its projects keep their ids.
- Run whole on the test phone only (Android 14, x86, airplane mode). The arm package is built and signed; its Arch and its di
  were started under an arm emulator for programs (qemu-user, no network): di answers, makes a space and saves it to a file.
  Its proot and its window have not run on a real phone yet.
- No wiki entry yet: it comes with the first release people can install.
- New check on pull requests: `.github/workflows/phone-app.yml` runs the engine's tests and the tests of what starts di in Arch.
