## 2027-01-02 — di.iiii's pages on a phone, and di.stro in the iiii app

- On a phone (600 px and narrower) every page has ONE bar at the thumb (`src/components/PhoneBar.jsx`): Spaces · Tools · + · More on
  the spaces page; in a space Spaces · Move · Edit · More; Nodes, Projection, Studio and the rest name their own two or three words.
  It takes the place of the links at the top and of every loose button in a corner. Tablet and desktop stay as they were.
- The spaces come first: two picture tiles in a row, name and ⋯ on each. Version, address, Wi-Fi and join codes are under More.
- In a space the walk buttons left the picture; they sit in one row over the bar.
- A page adds its words with `phone={{ items, more }}` on `SurfaceBar`; what a finger cannot do (drag a grip, hide a toolbar)
  is not offered there. `:root.has-phone-bar` is on the page only while the bar is drawn, and `--phone-bar-h` is its height.
- Words that were cut on a phone now wrap or stand on a line of their own; text is 12 px or more, buttons are finger-tall.
- The iiii app carries **di.stro**, our system made on Arch Linux, in a phone edition: its name, rings, colours and command line, with no
  window programs. Inside the app the bar's last word is di.stro and opens the command line; a browser never shows that word.
- The app's own strip (di, di.stro) is away while a page shows the bar. It stays in the command line, on a wide screen and when di does not run.
- A phone on its side is wide enough for the page as it is; only the walk buttons of a space stand in one line there, not in a column.
- Android's back closes the list behind More before it leaves the page. The home page's own buttons (`di door`) stand first behind More.
- While a line is being written and the phone's keyboard is up, the bar steps aside.
- Without the bar on purpose: `/light` (the light desk's own page), `/login`, a camera scan, a shoot link for people outside, and `/algovrithm` (a work).
- New tests: `src/components/PhoneBar.test.jsx`, and in `android-arch/phone.test.mjs` the one that holds the page and the strip together.
