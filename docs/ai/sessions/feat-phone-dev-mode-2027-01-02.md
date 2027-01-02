## 2027-01-02 — di chat on every machine, and a phone that brings its own tools and keeps Wi-Fi debugging on

- `di chat` opens OpenCode (MIT, a pinned version, fetched once into `~/.di/chat`) in di's look, with the models that already answer on
  this machine: the keeper, llama.cpp, Ollama, LM Studio, or what `DI_CHAT_MODELS` names. With none it offers the keeper's small model.
- A model with a small window gets the Helper: it reads files and changes nothing. `tab` goes to Build and back.
- Settings, talks and logins stay in `~/.di/chat`; an OpenCode that is already on the machine is neither read nor changed. OpenCode's own
  search for Ollama, LM Studio and vLLM is off in this chat, because di already lists them (they stood in the list twice).
- The marked lines (`!! ?? ++ .. -> == --`) are coloured through `inlineHook` of OpenCode's Markdown part. `onHighlight` does nothing in 2.5.1.
- The keeper: twice the window (16384), a broken download goes on where it stopped, its pid must be our own program to count, and a program
  that holds port 8099 is named instead of believed.
- The iiii app, 0.3.0: Claude Code (from Anthropic's own installer, not in the package) and the chat (`diiii`) come by themselves on a network
  that counts no megabytes (`arch-side/bring-tools.sh`). Typed before that, each comes at once.
- On a phone every app shares 127.0.0.1, so the app's chat asks only the keeper that di itself started (`DI_CHAT_ASK=keeper`).
- `phone pair`, once: pairs di.stro with the phone's own Wi-Fi debugging and gives the app the right to switch it on again after each new
  connection and each restart (`Debugging.kt`). `phone debug` tells how it stands, `phone debug off` ends it.
- JetBrains Mono (OFL) is in the package for the command line and the strip: a phone's own font cut the feet of letters.
- Still undone: `phone pair` was not tried against a real phone's pairing window. After an app update the first `diiii` fetches the new
  chat on any network, also one that counts megabytes.
