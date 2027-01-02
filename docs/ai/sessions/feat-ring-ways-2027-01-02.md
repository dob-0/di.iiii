## 2027-01-02 — Admin, Tool ring shows every way to open the ring

- Three ways to open the ring had no row on the page: the middle button held, three fingers on a touchpad,
  and the one key held (` or Caps Lock). The page kept their values and did not show them. Each has a row now.
- A fourth row, "Over a chat, the clock, di": tools for that place, or always the same ring. It needs the ring
  of di-atlas #524.
- A ring that does not send a setting gets no row for it, so the page never saves a setting its ring does not know.
- Files: `src/components/preferences/ToolRingSection.jsx`, its test, and the Wiki article "Tool ring".
