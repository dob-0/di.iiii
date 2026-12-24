// Catalogue entries: the light nodes of the node editor (serverXR/src/routes/lightEngineRoutes.js and
// lightMirrorRoutes.js). Shape and rules: ../index.js. None is open to the agent door: sending light to a rig is
// what a person's graph does, from the editor. The DMX itself goes over a WebSocket, /api/light-engine/line.

const LOCAL = "behind requireLocalRuntime (loopback, or LAN when DI_ALLOW_LAN_DEVICES=1); 404 on a hosted tier."
const read = (route, summary, note) => ({ route, summary, reach: "read", role: "guest", agent: false, note })

module.exports = [
  read("GET /api/light-engine/rig", "the lamps and look names of the show copy the light nodes read", LOCAL),
  read("GET /api/light-engine/photo", "the picture of the hall behind the light nodes' view", LOCAL),
  read("GET /api/light-engine/look/:id", "one look of the show copy, as its channel curves", LOCAL),
  read("GET /api/light-engine/network", "whether DMX Out may send to real lights from this computer now, and for which project", LOCAL),
  {
    route: "POST /api/light-engine/network",
    summary: "switch DMX Out to real lights on or off, for one project, until the server restarts",
    reach: "private",
    role: "guest",
    agent: false,
    input: { body: { type: "object", properties: { on: { type: "boolean" }, project: { type: "string", description: "the project that may send" } } } },
    note: "requireOwnPage: only a page of this machine's own di. Off at every start."
  },
  read("GET /api/light-mirror/dmx", "the light desk's DMX levels and clock now, for the Light Desk node", "read only: never changes the desk."),
  read("GET /api/light-mirror/desk", "the light desk's pads, cues and layers now, for the Light Desk node", "read only: never changes the desk.")
]
