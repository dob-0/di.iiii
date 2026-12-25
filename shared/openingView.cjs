// What a project opens as: the server's copy of src/shared/openingView.js (the
// reasons are written there). serverXR/src/pageLoading.test.js holds the two to
// the same answer.
const list = (value) => Array.isArray(value) && value.length > 0
const text = (value) => typeof value === 'string' && Boolean(value.trim())

const resolveOpeningView = (document) => {
  const presentation = document?.presentationState || {}
  const stored = presentation.entryView
  if (stored === 'code' || stored === 'fixed-camera') return stored
  if (list(document?.entities) || list(document?.nodes)) return 'scene'
  if (text(presentation.codeHtml) || text(presentation.codeUrl) || list(presentation.codeFiles)) return 'code'
  return 'page'
}

module.exports = { resolveOpeningView }
