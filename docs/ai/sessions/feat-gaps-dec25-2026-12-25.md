## 2026-12-25 — Saving a space to a file no longer leaves a whole copy in the server's temp folder

- Every finished `GET /api/spaces/:spaceId/bundle` left its `di-bundle-*` folder, with the whole space in it, in the temp folder for good (since 2026-08-19): the callback that removes it read a variable the handler had already set to null. The callback now keeps the path. Test in `serverXR/src/httpContracts.test.js`, red before the fix.
- A starting server removes such work folders older than a day (`serverXR/src/staleWorkDirs.js`): only the three names our own code makes, only folders, never a link, never a reason not to start.
- The follow test "a clash of two values" read the count of settled clashes before the follow's round had ended; it failed once under load. It now waits for the count.
- The two legacy cPanel pages told the reader to push straight to `dev` and `main`; they now say pull request, like `LIVE_DEPLOY.md`.
- Not done here: the copies that already lie on a running di go with its next start on this version; nothing was removed by hand.

A third test that failed by chance, seen on this pull request itself: `joinCodeStore.test.js` drew the word `ample` for a space
named `sample-show`. With every word of the list drawn once, the old test is red for exactly 1 of 1257 words (4 words a code: about
1 run in 300) and the new one is green for all 1257. The space in that test now has a name that holds none of the words, checked in
the test.
