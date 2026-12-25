// Catalogue entries: di Create (/{space}/create; ../../createRoutes.js). Shape and rules: ../index.js.

module.exports = [
  {
    route: "GET /api/spaces/:spaceId/create",
    summary: "what can be made with open models here, your share for today, and what was made in this space",
    reach: "read",
    role: "viewer",
    agent: true,
    note: "share is null (and canMake false) for anyone who may not make in this space; when the GPU key is not set, every kind answers ready: false with a plain note."
  },
  {
    route: "POST /api/spaces/:spaceId/create",
    summary: "make one thing with an open model on the rented GPU and save it into the space's files",
    reach: "private",
    role: "editor",
    agent: true,
    input: {
      body: {
        type: "object",
        required: ["kind"],
        properties: {
          kind: { type: "string", description: "a kind's key from GET …/create" },
          prompt: { type: "string", maxLength: 2000, description: "the words; required unless the kind says prompt: optional" },
          options: { type: "object", description: "only options the kind declares (e.g. shape)" },
          input: {
            type: "object",
            description: "for kinds that start from a file: a file already in this space",
            properties: { assetId: { type: "string" }, assetName: { type: "string" } }
          }
        }
      }
    },
    note: "counts one against your daily share (default 20, UTC day) only when the thing is made and saved; 429 when the share is used, 503 when Create is not switched on. A new file can also be sent as multipart/form-data field 'input' (max 25 MB)."
  }
]
