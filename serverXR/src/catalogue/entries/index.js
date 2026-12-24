// One module per area, so a route change touches one small file.

const entries = {
  access: require("./access"),
  accounts: require("./accounts"),
  agentMail: require("./agentMail"),
  agents: require("./agents"),
  assets: require("./assets"),
  chat: require("./chat"),
  create: require("./create"),
  integrations: require("./integrations"),
  laser: require("./laser"),
  lightNodes: require("./lightNodes"),
  ndi: require("./ndi"),
  osc: require("./osc"),
  place: require("./place"),
  platform: require("./platform"),
  projects: require("./projects"),
  rig: require("./rig"),
  showDesk: require("./showDesk"),
  spaces: require("./spaces")
}

module.exports = { entries }
