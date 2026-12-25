## Chats tab fixes (owner N9502 "there are some bags", N9507, 2026-12-14)

Fixed on the Monitor's Chats tab: chats named by a window marker (`dishow-mark-…`) now carry their own session name (from
`~/.claude*/sessions/<pid>.json`); report rows match by session id; only a chat named `lead` leads, otherwise the tab says no lead runs
and shows the chat that asks; page watches no longer count as terminal windows; a full set of watches makes room (oldest ends, says why);
the page ends its watch when it leaves (`POST /api/monitor/term/:name/unwatch`); chats outside tmux are listed under "In your terminal";
the alert strip shows whole asks. Root causes outside this repo are fixed in di-atlas on the same day (di-show marker, address router
leaving upstream streams open). Details and tests: known-fixes "Monitor Chats tab: chats named dishow-mark".
Not built (his word first): a way for his own terminal chats to be watched and typed to from the tab.
