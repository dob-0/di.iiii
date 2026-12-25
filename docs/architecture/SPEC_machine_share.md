# Share everything between machines — spec

Owner's ask (2026-12-04, verbatim):

> "connected and sycned realtime systems where we can use the 2 devices from one to other … the desk which is
> show the connected devcies and possbile ways to show i mean like nodes u can connect how much pc u want and
> share the screens, usb, hdmi all what we work soound visulas with one to other"
>
> "i want to for future every possible thing too not this specific case , this case is example and ideaa in
> that connect devcies and share all possible things what we can"

> "so idea in that we have 2 devvices as a one system where u can manage the what is what where is what and
> rearrange the things so mb from some space we need to hdmi out from some we need to keyboard and from the other
> gpu to generate visuals and in other show"

Worked example he gave: the HDMI capture card on studio-laptop shown full screen on the TV plugged into main-desk.

## What it is

Every di.iiii machine linked into a space (`di follow`) lists **everything it can share**. Each thing is a
**port** on that machine. A **wire** from one machine's output port to another machine's input port makes it
live, and keeps it live (restarts by itself, survives a reboot) until the wire is cut. Any count of machines.

It grows the existing **Desk** node (`view.desk`, `DeskPanelWindow.jsx`) — not a new page. The Desk already
shows one card per machine with cameras, screens, mics, speakers and NDI, and places Camera In / Picture Out.

## One system, three questions per space

All machines together are **one system**. Each space (a show, a work) answers, and can re-answer at any time:

- **Where it is made** — which machine's GPU renders the visuals (today: main-desk, RTX 3080 Mobile; studio-laptop
  has an Intel Iris 6100). This is the existing "Runs on" field of the picture operators, raised to the space.
- **Where it is shown** — which screens / HDMI outputs / projectors / speakers, on any machine.
- **Where it is controlled from** — which keyboard, mouse, MIDI controller, capture card or camera, on any machine.

Rearranging is moving a wire, not re-plugging a cable. Each space keeps its own arrangement, so opening a space
puts its wires back.

## Every kind of thing, and the standard way it travels

| Kind (port) | Out port (shares) | In port (receives) | How it travels (standard, cited) | We have it already |
|---|---|---|---|---|
| Picture: capture card, camera | each v4l2 video device | a screen (full screen), a window, a virtual camera, a di.iiii picture node | H.264 (VA-API on the GPU when present, else x264 zerolatency) in MPEG-TS over **SRT** (Haivision, IETF draft-sharabayko-srt) | `di-cam360` (di-atlas `tools/di-cam360.sh`): SRT + VA-API, receiver writes a v4l2loopback camera on main-desk |
| Picture: a screen | each monitor (Wayland screencast / kmsgrab) | same as above | same SRT path | — |
| Picture: inside a page | Camera In / Picture Out nodes | Picture nodes on another machine | **WebRTC** browser to browser (`picturePeers.js`) | yes, proven (cac0a5f65, dcfa85dbd) |
| Picture: NDI | NDI sources on the network | NDI In | **NDI** (`serverXR/src/ndi`) | yes |
| Remote control of a screen | a monitor | a window on another machine | **VNC** (RFB, RFC 6143) via wayvnc | `di-vnc@`, a screen unit per machine |
| Sound | each PipeWire output monitor / input | each PipeWire output | **RTP** (RFC 3550, L16/AES67) via PipeWire `module-rtp-sink` / `module-rtp-source` | modules installed on both machines |
| MIDI | each ALSA MIDI port | a virtual MIDI port on the other machine | `di-jam` (raw MIDI over TCP) | yes, proven 2026-12-03 (`recipe_di_jam.md`) |
| USB device | each USB device (not hubs) | attach on the other machine | **USB/IP** (Linux kernel `usbip-host` / `vhci-hcd`) | kernel modules on both; the `usbip` tool is not installed yet |
| Keyboard + mouse | this machine's keyboard and mouse | another machine's screen edge | to research (lan-mouse / Input Leap on Wayland); USB/IP of the device is the fallback | — |
| Clipboard | copied text and pictures | the other machine's clipboard | `wl-paste --watch` → serverXR → `wl-copy` over the existing machine link | — |
| Folder | a chosen folder | a folder on the other machine | **Syncthing** (BEP) | installed on both |
| GPU (render) | "make the visuals here": a machine renders a page / scene | its picture goes out as a picture wire (above) | the picture-operator "Runs on" field + SRT with NVENC on an NVIDIA GPU | "Runs on" exists per operator |
| Lights, laser, DMX | — | — | already di.iiii features | yes |

## How it is built

1. **What each machine has (server side).** Each machine's own serverXR (local runtime only) reads its
   hardware: v4l2, DRM/Hyprland monitors, PipeWire sinks/sources, ALSA MIDI, USB, plus the always-there things
   (keyboard+mouse, clipboard). It adds them to the machine's presence, beside what the browser
   page lists. New kinds join `DEVICE_KINDS` in `serverXR/src/machines/hub.js`. Folders are not listed: a
   folder is chosen when its wire is made (step 4).
   - **Ids survive a reboot and a replug**, because a stored wire names them: cameras by `/dev/v4l/by-id`,
     MIDI by client and port name, USB by vendor:product + serial (else the socket), two of one make
     numbered. Screens by output name, the full `cardN-` name when two graphics cards share one.
   - **A guest never sees them.** Things the machine read carry `from: 'machine'`; the guest copy of
     the machine list drops them (`redactForGuest`). The page's own cameras and mics travel as before.
   - Free outputs (nothing plugged in) show as one line per machine: an Intel card names one socket
     twice (DP-1 and HDMI-A-1), so a line each would count sockets the machine does not have.
2. **Wires.** A wire `{ from: {machine, kind, id}, to: {machine, kind, id}, options }` is stored in the space,
   so `di follow` carries it to every machine. Each machine's serverXR runs **its own half** of each wire as a
   systemd user unit (`Restart=always`), never a transient one, so it survives a reboot and fails loudly
   (status on the wire: live / starting / failed + the reason).
3. **The Desk node** shows every port per machine, grouped by kind, and lets you draw a wire from an out port
   to a compatible in port, cut it, and see it live (delay in ms, frames per second, bitrate).

## Order of work (one PR each, to `dev`)

1. What each machine has, shown on the Desk (all kinds above).
2. Wires + the picture wire: capture card → full screen on another machine's screen (his example).
3. Sound and MIDI wires.
4. USB, clipboard and folder wires.
5. Keyboard + mouse (research first, pilot with a PASS number).

## Measured, not claimed

Each wire kind ships with its measured delay (glass-to-glass for pictures, loopback for sound), the network
used (home network or tailnet) and its CPU cost on both machines.

## Limits

- A source with HDCP copy protection gives a blank picture through a capture card.
- The studio-laptop capture card (MacroSilicon 2109, USB 2) gives full HD at 60 frames only as MJPEG.
- USB/IP needs root once per machine (install + module load): one `di-ask` window.
