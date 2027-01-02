// Loaded by every Node program in this Arch (NODE_OPTIONS, engine/src/arch.rs): what a phone needs and a laptop does not.
'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const os = require('node:os')
const noted = (name) => { try { return fs.readFileSync(`${__dirname}/${name}`, 'utf8').trim() } catch { return '' } }
// The app's di has its key in the note "key". A new di that `di update` tries first, on another port, in "key-<port>".
const keyNote = (port) => (String(port) === noted('port') ? 'key' : `key-${port}`)

// 1. Android refuses an app the system's list of network addresses. The app writes the list it may read.
const real = os.networkInterfaces
os.networkInterfaces = () => {
  try { return real() } catch { /* refused: use the app's list */ }
  try { return JSON.parse(noted('net.json')) } catch { return {} }
}

// 2. Every app on a phone shares 127.0.0.1, and di treats that address as its owner. So each request to di must
// carry a key. di makes it anew each time it has its port: the window and the programs in Arch read it in /opt/iiii/key,
// which no other app can. Without it: nothing but "alive". Your own servers in Arch are not touched.
if (/\/(start-di\.mjs|serverXR\/src\/index\.js)$/.test(process.argv[1] || '')) {
  const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b)
  let key = ''
  const holdsKey = (req) => {
    const given = String(req.headers.cookie || '').split(/;\s*/).filter((c) => c.startsWith('iiii_key=')).map((c) => Buffer.from(c.slice(9)))
    return Boolean(key) && given.some((g) => same(g, Buffer.from(key)))
  }
  // One key for the whole program. It is noted for the first port it opens, and always for the app's own.
  const noteKey = (port) => {
    const own = keyNote(port) === 'key'
    if (key && !own) return
    key ||= crypto.randomBytes(32).toString('hex')
    const note = `${__dirname}/${keyNote(port)}`
    if (own) {
      fs.writeFileSync(`${__dirname}/key-of`, `${process.pid}\n`)
      for (const old of fs.readdirSync(__dirname)) if (/^key-\d+$/.test(old)) fs.rmSync(`${__dirname}/${old}`)
    }
    fs.writeFileSync(`${note}.new`, `${key}\n`, { mode: 0o600 })
    fs.renameSync(`${note}.new`, note)
  }
  for (const { prototype } of [http.Server, https.Server]) {
    const emit = prototype.emit
    prototype.emit = function (event, req, out, ...rest) {
      if (event === 'listening') noteKey(this.address().port)
      if ((event === 'request' || event === 'upgrade' || event === 'checkContinue' || event === 'connect') && !holdsKey(req)) {
        if (event === 'upgrade' || event === 'connect') { out.destroy(); return true }
        const alive = /^\/iiii\/alive(?:\?([0-9a-f]{16}))?$/.exec(req.url)
        out.writeHead(alive ? 200 : 403, { 'content-type': 'text/plain' })
        // The app asks with a number of its own: only the di that knows the key can answer it right.
        const proof = alive?.[1] && key ? ` ${crypto.createHmac('sha256', key).update(alive[1]).digest('hex')}` : ''
        out.end(alive ? `alive${proof}` : 'this di opens only in its own app')
        return true
      }
      return emit.call(this, event, req, out, ...rest)
    }
  }
}

// 3. A program in Arch (the `di` command, a script of yours) may speak with di: its key goes along.
const ask = globalThis.fetch
globalThis.fetch = (what, how) => {
  try {
    const to = new URL(what?.url ?? what)
    if (/^(127\.0\.0\.1|localhost|diiii\.localhost)$/.test(to.hostname) && to.port && noted(keyNote(to.port))) {
      const headers = new Headers(how?.headers ?? what?.headers)
      headers.append('cookie', `iiii_key=${noted(keyNote(to.port))}`)
      how = { ...how, headers }
    }
  } catch { /* not an address: the request goes out as it is */ }
  return ask(what, how)
}
