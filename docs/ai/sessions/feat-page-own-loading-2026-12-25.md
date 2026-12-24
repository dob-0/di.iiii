## 2026-12-25 — A code page can bring its own loading picture

- Emily, on the toy shop: di's black screen with the ring does not suit the page. The owner said yes to an option for any page (2026-12-25, passed on by the di.shop chat); every other page keeps the ring.
- The option is a file, not a new setting: `loading.html` beside `index.html` in a code page (`codeFiles`), HTML and CSS, 64 KB at most.
- It must come with the shell, so the page route writes it right after `<body>` (`serverXR/src/pageLoading.js`). It sits in an iframe with an EMPTY sandbox: no script, no same-origin, no link out. Never put the author's markup into the shell itself.
- `src/utils/ownLoading.js` takes it away when the page's frame has loaded, on an error, and on a preview card. The CSS removes it after 8 s by itself, so the "still waiting" line shows and a broken app never hides behind it.
- Works on `?embed=1` links too; an embed without the file stays see-through.
- nginx's page route passes no query, so on the hosted tiers a preview card gets the picture for a moment, until the viewer drops it.
- Checked in headless Chrome, 390 and 1280 wide, at 10 Mbit/s, with the real shop: no black frame. A hostile loading.html (script, form, link, refresh) did nothing.
- Not checked: Safari, Firefox, a real phone.
- Review of 20d8dc64e found a pattern in `groundOf` that took cubic time on unclosed `<meta` tags (77 s at 64 KB, the whole server waiting). Now: tags of a bounded length first, then one look inside each; a test holds it under 250 ms.
- "Is this a code page" is the viewer's own rule on the server too (`shared/openingView.cjs`, held equal to `src/shared/openingView.js` by a test), so a page made in the Files window gets its picture.
- The answer is remembered per project until its document file changes, so a large scene is not read again on every opening.
