// One module per area, so a route change touches one small file.

const entries = {
  access: require("./access"),
  accounts: require("./accounts"),
  agentMail: require("./agentMail"),
  agents: require("./agents"),
  assets: require("./assets"),
  chat: require("./chat"),
  create: require("./create"),
  editions: require("./editions"),
  files: require("./files"),
  integrations: require("./integrations"),
  laser: require("./laser"),
  ndi: require("./ndi"),
  orders: require("./orders"),
  osc: require("./osc"),
  place: require("./place"),
  platform: require("./platform"),
  projects: require("./projects"),
  rig: require("./rig"),
  showDesk: require("./showDesk"),
  spaces: require("./spaces")
}

module.exports = { entries }
