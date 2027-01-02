// Catalogue entries: files (the Files page of a space, routes/fileRoutes.js). Shape and rules: ../index.js.

module.exports = [
  {
    route: "GET /api/spaces/:spaceId/files",
    summary: "list a space's saved files, one entry per file name, each with its versions, newest first",
    reach: "read",
    role: "editor",
    agent: true,
    note: "holds the files saved from the Files page; a file only uploaded is in the asset list. Each version says when it was saved and by whom (a name, or the login's e-mail when it has no name). Only for the people who work in the space, like that list: an editor of it, its owner or an admin; anyone else gets 401 or 403."
  },
  {
    route: "POST /api/spaces/:spaceId/files/save",
    summary: "save a text file into a space as a new version of that name",
    reach: "private",
    role: "editor",
    agent: false,
    note: "multipart/form-data (field 'file', with name and base), not a JSON body, so not callable through the agent door yet. Nothing is overwritten: for a name already there, base is the version you opened, and a base that is missing or no longer the newest answers 409 and stores nothing. Only text is saved here; anything else answers 415."
  },
  {
    route: "POST /api/spaces/:spaceId/files/versions",
    summary: "restore an older version of a space's file, as its newest version",
    reach: "private",
    role: "editor",
    agent: true,
    input: {
      body: {
        type: "object",
        required: ["name", "assetId", "base"],
        properties: {
          name: { type: "string", description: "the file's name, as the file list gives it" },
          assetId: { type: "string", description: "the version to bring back, one of the file's versions" },
          base: { type: "string", description: "the version that is the newest now; if it is missing or no longer the newest, the answer is 409 with the newest one" }
        }
      }
    },
    note: "adds a version and removes none. Read the file list first: base comes from it. A version of another file answers 400, one whose bytes are no longer stored 404."
  }
]
