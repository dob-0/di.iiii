// Writes a copy's number into a GLB (glTF 2.0 binary container) without touching
// anything else in it. Layout, from the glTF 2.0 spec §4.4: a 12-byte header
// (magic, version, total length), then chunks of (length, type, data), the first
// always JSON, each padded to 4 bytes — the JSON one with spaces.
//
// Only the JSON chunk is ever held in memory. The rest of the file (meshes,
// textures) is streamed from disk as it is, so ten people downloading a 100 MB
// figure do not cost the server a gigabyte.

const fsp = require('node:fs/promises')

const MAGIC = 0x46546c67 // 'glTF'
const JSON_CHUNK = 0x4e4f534a // 'JSON'
const MAX_JSON_BYTES = 32 * 1024 * 1024

const bad = (why) => Object.assign(new Error(`Not a usable GLB file: ${why}.`), { code: 'BAD_GLB' })

// Reads and checks the head of a GLB on disk. Throws code BAD_GLB when the file
// is not a whole glTF 2.0 binary. Returns { gltf, restStart, size }.
const readGlbHead = async (filePath) => {
  const file = await fsp.open(filePath, 'r')
  try {
    const { size } = await file.stat()
    if (size < 20) throw bad('it is too short')
    const header = Buffer.alloc(20)
    await file.read(header, 0, 20, 0)
    if (header.readUInt32LE(0) !== MAGIC) throw bad('it does not start with glTF')
    if (header.readUInt32LE(4) !== 2) throw bad('it is not glTF version 2')
    if (header.readUInt32LE(8) !== size) throw bad('its length does not match its header')
    const jsonLength = header.readUInt32LE(12)
    if (header.readUInt32LE(16) !== JSON_CHUNK) throw bad('its first chunk is not JSON')
    if (jsonLength % 4 !== 0 || jsonLength > MAX_JSON_BYTES || 20 + jsonLength > size) throw bad('its JSON chunk has a wrong length')
    const raw = Buffer.alloc(jsonLength)
    await file.read(raw, 0, jsonLength, 20)
    let gltf
    try { gltf = JSON.parse(raw.toString('utf8')) } catch { throw bad('its JSON chunk cannot be read') }
    if (!gltf || typeof gltf !== 'object' || !gltf.asset || typeof gltf.asset !== 'object') throw bad('it has no asset record')
    return { gltf, restStart: 20 + jsonLength, size }
  } finally {
    await file.close()
  }
}

// The new start of the file: header plus JSON chunk, with `extras` merged into
// asset.extras. Followed by the original bytes from restStart on, it is the
// stamped GLB. Returns { head, totalLength }.
const stampGlbHead = ({ gltf, restStart, size }, extras) => {
  const before = gltf.asset.extras
  const kept = before && typeof before === 'object' && !Array.isArray(before) ? before : {}
  const json = Buffer.from(JSON.stringify({ ...gltf, asset: { ...gltf.asset, extras: { ...kept, ...extras } } }), 'utf8')
  const padded = json.length + ((4 - (json.length % 4)) % 4)
  const head = Buffer.alloc(20 + padded, 0x20)
  const totalLength = head.length + (size - restStart)
  head.writeUInt32LE(MAGIC, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(totalLength, 8)
  head.writeUInt32LE(padded, 12)
  head.writeUInt32LE(JSON_CHUNK, 16)
  json.copy(head, 20)
  return { head, totalLength }
}

module.exports = { readGlbHead, stampGlbHead }
