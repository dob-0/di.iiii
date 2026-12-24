## 2026-12-25 — A file a code page offers can be saved inside di

- A public shop page's "Save the picture" link did nothing: di's frame for code pages had no `allow-downloads`, so the browser dropped the click with no error.
- The frame's list was written by hand in four files; it is now one constant, `PAGE_SANDBOX`, in `src/utils/pageFramePermissions.js`. `allow-same-origin` is still added only for `deviceAccess`.
- Checked in a real headless Chromium with the same picture link: this branch saves the file (a JPEG), the installed di and dev do not.
- Not checked: Safari and Firefox, and a phone.
