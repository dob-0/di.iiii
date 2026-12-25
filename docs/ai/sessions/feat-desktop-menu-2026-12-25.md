## The di app's right-click lists, and words that can be chosen (2026-12-25)

Owner: "yes we need to all that.. by example now i can;t select and copy or to the other staff in our app so fix and make them all".

- Why nothing could be chosen: `src/styles/base.css` had `user-select: none` on the whole page since 2026-06-17. With a mouse, words can be chosen now; `src/utils/textSelection.js` keeps it off controls, canvases and things that are dragged. Touch is as before. Ctrl+C with chosen words copies the words, not the editor's object.
- The six lists of the approved picture are in `desktop/` (`src/pageMenu.js`, `src/pageActions.js`), with find, print or PDF, and the tab lines.
- The canvas takes words and links dropped on it (Text, Browser). A drop lands where it is dropped on a moved or zoomed canvas too; before, files landed by the screen's numbers.
- A project's Nodes and Projection tabs carry its name.
- A press on the drawn list takes the focus from the page (measured with a real mouse: a name field closed before Paste). While the list is open over a field the page keeps its focus by `Emulation.setFocusEmulationEnabled`.
- The Browser node shows a di page white: its frame is closed off on purpose (`PAGE_SANDBOX`), as before.
- A picture in a frame of its own process (a di code page, another site) is copied from its bytes: `copyImageAt` does not reach there. Electron's context-menu params lose `frame` in a copy (`{ ...params }`).
- Not here: a pop-up window (a sign-in) has no toolbar, so no list; its keys work.
