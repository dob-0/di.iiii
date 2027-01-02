# Toolbar fonts

The same two files as `public/fonts/` of the web app (see its README for the source):

| file | family | source | license |
|---|---|---|---|
| `inter-latin-wght-normal.woff2` | Inter | `@fontsource-variable/inter@5` (Rasmus Andersson) | OFL-1.1, `OFL-Inter.txt` |
| `jetbrains-mono-latin-wght-normal.woff2` | JetBrains Mono | `@fontsource-variable/jetbrains-mono@5` (JetBrains) | OFL-1.1, `OFL-JetBrains-Mono.txt` |

Copied, not linked: the toolbar is served from inside the app (`di-app://chrome/`) and must draw the same
letters with no network and no di server.
