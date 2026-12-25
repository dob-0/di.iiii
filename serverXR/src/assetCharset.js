// Text assets keep the bytes that were uploaded and the mimeType the uploader
// gave ("text/plain", "text/markdown", "text/csv", …), which carries no
// charset. A browser reads a charset-less text/* document with its legacy
// default, windows-1252 (WHATWG Encoding Standard; X-Content-Type-Options:
// nosniff, which every asset carries, rules out guessing), so every UTF-8
// letter outside ASCII shows as mojibake: an em dash "—" as "â€”", Armenian
// "Հ" as "Õ€". Seen 2026-12-06 on a .md asset opened in the di app.
//
// The fix names the charset, but only when the stored bytes ARE UTF-8: an old
// Latin-1 .txt that reads right today under the legacy default must not turn
// into replacement marks. A UTF-16 file (with its BOM) fails the UTF-8 check
// and is left to the browser, which honours the BOM.
const fs = require('node:fs')
const { isUtf8 } = require('node:buffer')

// Text kinds that are not text/*. JSON is UTF-8 by definition (RFC 8259),
// SVG and the +xml / +json families are text documents too.
const TEXT_KINDS = new Set([
  'application/json',
  'application/javascript',
  'application/ecmascript',
  'application/x-ndjson',
  'application/x-subrip',
  'application/x-sh',
  'application/x-yaml',
  'application/yaml',
  'application/toml',
  'application/sql',
  'image/svg+xml'
])

// Types whose Content-Type the safety helpers in spaceStore.js set themselves
// (html sandboxed with utf-8; html/xml on the space door sent as a download):
// reading them here would be wasted work.
const SET_ELSEWHERE = new Set(['text/html', 'application/xhtml+xml', 'text/xml', 'application/xml'])

// How much of a file is read to check it is UTF-8. Past this the first part
// decides: a file that is UTF-8 for its first MiB and Latin-1 later is called
// utf-8, and its later part shows replacement marks (rare, accepted).
const UTF8_CHECK_BYTES = 1024 * 1024

// Assets are content-addressed and never rewritten, so the answer per file is
// kept (keyed by path + size + mtime) and the bytes are read once, not on
// every GET / HEAD / Range request. Oldest entry leaves first.
const CACHE_MAX = 2000
const utf8Answers = new Map()

const baseMime = (mimeType) => String(mimeType || '').toLowerCase().split(';')[0].trim()

const isTextMime = (mimeType) => {
  const mime = baseMime(mimeType)
  if (!mime) return false
  return mime.startsWith('text/') || TEXT_KINDS.has(mime) || mime.endsWith('+json') || mime.endsWith('+xml')
}

const hasCharset = (mimeType) => /;\s*charset\s*=/i.test(String(mimeType || ''))

// True when the file's bytes (or its first UTF8_CHECK_BYTES, cut at a
// character edge) are valid UTF-8. An empty file counts as UTF-8.
const fileIsUtf8 = (filePath, size) => {
  const length = Math.min(Number(size) || 0, UTF8_CHECK_BYTES)
  if (length === 0) return true
  const buffer = Buffer.allocUnsafe(length)
  const fd = fs.openSync(filePath, 'r')
  let read
  try {
    read = fs.readSync(fd, buffer, 0, length, 0)
  } finally {
    fs.closeSync(fd)
  }
  const bytes = buffer.subarray(0, read)
  if (isUtf8(bytes)) return true
  if (read >= Number(size)) return false
  // Read only a prefix: the cut may split one character (up to 3 bytes).
  for (let trim = 1; trim <= 3 && trim < read; trim += 1) {
    if (isUtf8(bytes.subarray(0, read - trim))) return true
  }
  return false
}

const cachedFileIsUtf8 = (filePath) => {
  const stat = fs.statSync(filePath)
  const key = `${filePath}\0${stat.size}\0${stat.mtimeMs}`
  if (utf8Answers.has(key)) return utf8Answers.get(key)
  const answer = fileIsUtf8(filePath, stat.size)
  utf8Answers.set(key, answer)
  if (utf8Answers.size > CACHE_MAX) utf8Answers.delete(utf8Answers.keys().next().value)
  return answer
}

// The Content-Type to send for an asset: the stored mimeType, plus
// "; charset=utf-8" for a text kind whose bytes are UTF-8. Anything else, or a
// mimeType that already names a charset, comes back unchanged. Never throws: a
// read error leaves the type as it was (the caller serves or fails as before).
const withTextCharset = (mimeType, filePath) => {
  if (!isTextMime(mimeType) || hasCharset(mimeType) || SET_ELSEWHERE.has(baseMime(mimeType))) return mimeType
  try {
    if (!cachedFileIsUtf8(filePath)) return mimeType
  } catch {
    return mimeType
  }
  return `${String(mimeType).trim().replace(/;+\s*$/, '')}; charset=utf-8`
}

module.exports = { withTextCharset, isTextMime, fileIsUtf8, UTF8_CHECK_BYTES, utf8Answers }
