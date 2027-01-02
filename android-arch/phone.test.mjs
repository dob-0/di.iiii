// node --test android-arch/phone.test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import fs, { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { takeBrought } from './app/src/main/assets/arch-side/take-brought.mjs'

// A folder like /opt/iiii on the phone, and a program started in Arch's way.
const phone = (t) => {
  const side = mkdtempSync(join(tmpdir(), 'iiii-phone-'))
  t.after(() => rmSync(side, { recursive: true }))
  copyFileSync(fileURLToPath(new URL('./app/src/main/assets/arch-side/phone.cjs', import.meta.url)), join(side, 'phone.cjs'))
  const note = (name, text) => writeFileSync(join(side, name), `${text}\n`)
  const run = (name, program) => {
    mkdirSync(dirname(join(side, name)), { recursive: true })
    writeFileSync(join(side, name), program)
    const child = spawn(process.execPath, [join(side, name)], { env: { ...process.env, NODE_OPTIONS: `--require=${side}/phone.cjs` } })
    t.after(() => child.kill())
    return new Promise((resolve, reject) => {
      const end = () => new Promise((ended) => { child.once('exit', ended).kill() })
      child.stdout.once('data', (d) => resolve({ said: String(d).trim(), child, end }))
      child.stderr.once('data', (d) => reject(new Error(String(d))))
    })
  }
  return { side, note, run }
}

const server = `const http=require('node:http');const s=http.createServer((q,r)=>r.end('di'));
s.on('upgrade',(q,k)=>k.end('HTTP/1.1 101 ok\\r\\nconnection: Upgrade\\r\\nupgrade: websocket\\r\\n\\r\\n'));s.listen(0,'127.0.0.1',()=>console.log(s.address().port))`

const ask = (port, path, headers = {}) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path, headers }, (r) => {
    let text = ''
    r.on('data', (d) => { text += d }).on('end', () => resolve([r.statusCode, text]))
  }).on('upgrade', (r) => resolve([r.statusCode, 'open'])).on('error', reject)
})

// A number nobody uses now: the app notes di's port before it starts di.
const freePort = () => new Promise((resolve) => {
  const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)) })
})
const on = (port) => server.replace('listen(0', `listen(${port}`)

test('only who holds the key reaches di, and each start of di makes a new one', async (t) => {
  const { side, note, run } = phone(t)
  const keyNow = () => readFileSync(join(side, 'key'), 'utf8').trim()
  const port = await freePort()
  note('port', port)
  note('key', 'told-by-nobody')
  const first = await run('serverXR/src/index.js', on(port))
  const key = keyNow()
  assert.match(key, /^[0-9a-f]{64}$/)
  assert.equal(statSync(join(side, 'key')).mode & 0o777, 0o600)
  assert.equal(readFileSync(join(side, 'key-of'), 'utf8').trim(), String(first.child.pid))

  const upgrade = { connection: 'Upgrade', upgrade: 'websocket' }
  assert.deepEqual(await ask(port, '/', { cookie: `a=1; iiii_key=${key}` }), [200, 'di'])
  for (const headers of [{}, { cookie: 'iiii_key=told-by-nobody' }, { cookie: 'iiii_key=' }]) assert.equal((await ask(port, '/', headers))[0], 403)
  assert.deepEqual(await ask(port, '/iiii/alive'), [200, 'alive'])
  const proof = createHmac('sha256', key).update('0123456789abcdef').digest('hex')
  assert.deepEqual(await ask(port, '/iiii/alive?0123456789abcdef'), [200, `alive ${proof}`])
  assert.equal((await ask(port, '/iiii/alive?key'))[0], 403)
  assert.deepEqual(await ask(port, '/', { ...upgrade, cookie: `iiii_key=${key}` }), [101, 'open'])
  await assert.rejects(ask(port, '/', upgrade))

  await first.end()
  await run('serverXR/src/index.js', on(port))
  assert.notEqual(keyNow(), key)
  assert.equal((await ask(port, '/', { cookie: `iiii_key=${keyNow()}` }))[0], 200)
  assert.equal((await ask(port, '/', { cookie: `iiii_key=${key}` }))[0], 403)
})

test('the di that `di update` tries on another port has a key of its own, and only programs in Arch have it', async (t) => {
  const { side, note, run } = phone(t)
  const home = await freePort()
  note('port', home)
  note('key', 'of-the-app')
  const trial = await run('serverXR/src/index.js', server)
  const port = Number(trial.said)
  for (const headers of [{}, { cookie: 'iiii_key=' }, { cookie: 'iiii_key=of-the-app' }]) assert.equal((await ask(port, '/', headers))[0], 403)
  const { said } = await run('ask.js', `fetch('http://127.0.0.1:${port}/').then(async(r)=>console.log(r.status,await r.text()))`)
  assert.equal(said, '200 di')
  assert.equal(readFileSync(join(side, 'key'), 'utf8').trim(), 'of-the-app')
  assert.equal(statSync(join(side, `key-${port}`)).mode & 0o777, 0o600)
  await trial.end()
  await run('serverXR/src/index.js', on(home))
  assert.deepEqual(readdirSync(side).filter((name) => name.startsWith('key')).sort(), ['key', 'key-of'])
})

test('whatever di opens first, the key is noted for the port of the app', async (t) => {
  const { side, note, run } = phone(t)
  const home = await freePort()
  note('port', home)
  await run('serverXR/src/index.js', `require('node:http').createServer().listen(0, '127.0.0.1', () => { ${on(home)} })`)
  const { said } = await run('ask.js', `fetch('http://127.0.0.1:${home}/').then(async(r)=>console.log(r.status,await r.text()))`)
  assert.equal(said, '200 di')
  assert.deepEqual(readdirSync(side).filter((name) => name.startsWith('key')).sort(), ['key', 'key-of'])
})

test('a server of your own in Arch stays open, and a program there gets the key for di alone', async (t) => {
  const { note, run } = phone(t)
  const mine = Number((await run('mine.js', server)).said)
  assert.deepEqual(await ask(mine, '/'), [200, 'di'])
  const ports = []
  for (let i = 0; i < 2; i++) {
    const s = http.createServer((q, r) => r.end(String(q.headers.cookie)))
    t.after(() => s.close())
    await new Promise((up) => s.listen(0, '127.0.0.1', up))
    ports.push(s.address().port)
  }
  note('port', ports[0])
  note('key', 'right')
  const { said } = await run('ask.js', `const ask=async(p)=>(await fetch('http://127.0.0.1:'+p)).text();(async()=>console.log(await ask(${ports[0]})+'|'+await ask(${ports[1]})))()`)
  assert.equal(said, 'iiii_key=right|undefined')
})

test('the di an app update brings goes in by di\'s own steps, and never over a newer one', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'iiii-home-'))
  t.after(() => rmSync(home, { recursive: true }))
  t.mock.method(console, 'log', () => {})
  const bring = (version, day, schemaVersion) => {
    const dir = join(home, 'versions', `.app-${version}`)
    mkdirSync(dir, { recursive: true })
    symlinkSync(fileURLToPath(new URL('../scripts/di', import.meta.url)), join(dir, 'cli'))
    writeFileSync(join(dir, 'release.json'), JSON.stringify({ version, schemaVersion, packedAt: `2027-01-${day}T00:00:00Z` }))
    return takeBrought(home)
  }
  const at = (name) => basename(readlinkSync(join(home, name)))
  const versions = () => readdirSync(join(home, 'versions')).sort()
  const snapshots = () => (existsSync(join(home, 'snapshots')) ? readdirSync(join(home, 'snapshots')) : [])

  assert.equal(await bring('1', '01', 1), '1')
  assert.equal(at('current'), '1')
  mkdirSync(join(home, 'data'))
  const db = new DatabaseSync(join(home, 'data', 'di.db'))
  db.exec('CREATE TABLE work (name); INSERT INTO work VALUES (\'mine\'); PRAGMA user_version = 1')
  db.close()

  await bring('3', '03', 1)
  assert.deepEqual([at('current'), at('previous'), snapshots().length], ['3', '1', 0])
  assert.equal(await bring('2', '02', 1), '2') // packed before the one that runs
  assert.deepEqual([at('current'), versions()], ['3', ['1', '3']])
  // The next one stores work in a new way: a copy first, and no new di without it.
  const room = t.mock.method(fs, 'statfsSync', () => ({ bavail: 100, bsize: 1e6 }))
  await assert.rejects(bring('4', '04', 2), /a copy of your work needs 0\.2 GB, and 0\.1 GB are free/)
  assert.deepEqual([at('current'), snapshots()], ['3', []])
  room.mock.restore()
  // Android ended the app while it copied: the half copy goes, a whole one of the same version stays.
  const [whole, half] = ['before-4-2027-01-03', 'half-before-4-2027-01-04']
  for (const name of [whole, half]) mkdirSync(join(home, 'snapshots', name), { recursive: true })
  assert.equal(await takeBrought(home), '4')
  assert.deepEqual([snapshots().length, snapshots().includes(whole), snapshots().filter((name) => !name.startsWith('before-4-'))], [2, true, []])
  assert.deepEqual([at('current'), at('previous'), versions()], ['4', '3', ['3', '4']])
  const copy = new DatabaseSync(join(home, 'snapshots', snapshots().find((name) => name !== whole), 'di.db'))
  assert.equal(copy.prepare('SELECT name FROM work').get().name, 'mine')
  copy.close()
  new DatabaseSync(join(home, 'data', 'di.db')).exec('PRAGMA user_version = 2')
  await bring('5', '05', 1) // newer by date, but it cannot read the work
  assert.equal(at('current'), '4')
  mkdirSync(join(home, 'snapshots', half)) // cut off, and then `di update` took the brought one away
  assert.equal(await takeBrought(home), null) // nothing brought: nothing changes, and di never offers the half copy
  assert.deepEqual([snapshots().length, snapshots().includes(half)], [2, false])
  assert.deepEqual(versions(), ['3', '4'])
})

test('a page of di says when it has a bar of its own, and the strip does not jump in between two pages', async () => {
  const said = []
  let changed
  const names = new Set()
  const page = {
    window: {}, navigator: {}, setTimeout, clearTimeout,
    HTMLAnchorElement: class { click() {} },
    MutationObserver: class {
      constructor(f) { this.changed = () => f([], this) }
      observe(node) { assert.ok(node, 'there must be something to watch'); ({ changed } = this) }
      disconnect() {}
    },
    KeyboardEvent: class { constructor(type, { key }) { Object.assign(this, { type, key }) } },
    document: { addEventListener() {}, documentElement: null, querySelector: () => null },
    iiiiPhone: { bar: (pass, own) => said.push([pass, own]) }
  }
  const script = readFileSync(new URL('./app/src/main/assets/phone.js', import.meta.url), 'utf8').trim()
  vm.runInNewContext(`(${script.replace(/^(\/\/.*\n)+/, '')})('a-pass')`, page)
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  // The app's words run before the page has its first element.
  page.document.documentElement = { classList: { contains: (n) => names.has(n) } }
  changed()
  await wait(1100)
  assert.deepEqual(said.splice(0), [['a-pass', false]])
  names.add('has-phone-bar'); changed()
  await wait(50)
  names.delete('has-phone-bar'); changed()
  await wait(300)
  names.add('has-phone-bar'); changed()
  await wait(1100)
  assert.deepEqual(said.splice(0), [['a-pass', true], ['a-pass', true]])
  // Android's back: the list behind More closes first, and only then the page is left.
  assert.equal(page.window.iiiiBack(), false)
  const pressed = []
  page.document.querySelector = () => ({})
  page.window.dispatchEvent = (e) => pressed.push(e.key)
  assert.equal(page.window.iiiiBack(), true)
  assert.deepEqual(pressed, ['Escape'])
  // A word of the app's strip is pressed on the page's own bar; a page without it goes there.
  const went = []
  page.location = { assign: (to) => went.push(to) }
  page.document.querySelector = (what) => ({ click: () => went.push(what) })
  for (const path of ['/spaces', '/spaces#new', '/#more']) assert.equal(page.window.iiiiGo(path), true)
  page.document.querySelector = () => null
  page.window.iiiiGo('/tools')
  assert.deepEqual(went, ['.pbar-items a[href="/spaces"]', '.pbar-items [aria-label="New space"]', '.pbar-items [data-word="more"][aria-expanded="false"]', '/tools'])
  // A visitor's page has only the plain row, with no di.stro on it: the strip stays.
  names.add('phone-bar-bare'); changed()
  await wait(1100)
  assert.deepEqual(said, [['a-pass', false]])
})

// `phone` with a phone that is not there: an adb that says what it was asked, and one open port in Android's range.
const wifiDebugging = (t, { lets = true, grants = true } = {}) => {
  const side = mkdtempSync(join(tmpdir(), 'iiii-wifi-'))
  t.after(() => rmSync(side, { recursive: true }))
  copyFileSync(fileURLToPath(new URL('./app/src/main/assets/arch-side/phone', import.meta.url)), join(side, 'phone'))
  writeFileSync(join(side, 'adb'), `#!/bin/sh
echo "$*" >> ${side}/asked
case "$1" in
  devices) echo "List of devices attached" ;;
  -s) ${grants ? ':' : 'case "$*" in *"pm grant"*) echo "java.lang.SecurityException: not allowed" ;; esac'} ;;
  pair) [ "$3" = 123456 ] && echo "Successfully paired to $2" || echo "Failed: wrong code" ;;
  connect) ${lets ? '[ "$2" = 127.0.0.1:41234 ] && echo "connected to $2" || echo "failed to connect to $2"' : 'echo "failed to authenticate to $2"'} ;;
esac
`, { mode: 0o755 })
  const type = (...words) => new Promise((resolve) => {
    const child = spawn(process.execPath, [join(side, 'phone'), ...words], { env: { ...process.env, PATH: `${side}:${process.env.PATH}` } })
    let said = ''
    for (const from of [child.stdout, child.stderr]) from.on('data', (d) => { said += d })
    child.on('exit', (code) => resolve([code, said.trim()]))
  })
  const asked = () => readFileSync(join(side, 'asked'), 'utf8').trim().split('\n')
  // The app's ear: it hears the note when it takes its place.
  const app = (answer) => {
    const ear = setInterval(() => { if (['debug', 'debug-ask'].some((note) => existsSync(join(side, note))) && !existsSync(join(side, 'debug-now'))) writeFileSync(join(side, 'debug-now'), answer) }, 20)
    t.after(() => clearInterval(ear))
  }
  return { side, type, asked, app }
}
const androidPort = (t) => new Promise((resolve, reject) => {
  const s = http.createServer().on('error', reject).listen(41234, '127.0.0.1', () => resolve(41234))
  t.after(() => s.close())
})

test('phone debug off is noted for the app, and it says how it stands', async (t) => {
  const { side, type, app } = wifiDebugging(t)
  app('off')
  assert.deepEqual(await type('debug', 'off'), [0, 'Wi-Fi debugging is off.'])
  assert.equal(readFileSync(join(side, 'debug'), 'utf8'), 'off\n')
})

test('phone debug only asks: the app gets no note to do something', async (t) => {
  const { side, type, app } = wifiDebugging(t)
  app('on')
  assert.deepEqual(await type('debug'), [0, 'Wi-Fi debugging is on.'])
  assert.equal(existsSync(join(side, 'debug')), false)
})

test('phone pair says so when the phone does not give the app the right', async (t) => {
  const { type, app } = wifiDebugging(t, { grants: false })
  await androidPort(t)
  app('on')
  const [code, said] = await type('pair', '37000', '123456')
  assert.equal(code, 1)
  assert.match(said, /SecurityException/)
})

test('phone pair lets di.stro in and gives the app the right, once', async (t) => {
  const { type, asked, app } = wifiDebugging(t)
  const port = await androidPort(t)
  app('on')
  const [code, said] = await type('pair', '37000', '123456')
  assert.equal(code, 0, said)
  assert.match(said, /Wi-Fi debugging is on\.$/)
  assert(asked().includes(`connect 127.0.0.1:${port}`))
  assert(asked().some((line) => line.startsWith(`-s 127.0.0.1:${port} shell pm grant xyz.distudio.iiii`)))
})

test('phone says what to do when Android does not let it in, and takes no half a code', async (t) => {
  const { type, asked } = wifiDebugging(t, { lets: false })
  await androidPort(t)
  assert.deepEqual((await type('pair', '37000', '000000')), [1, 'Failed: wrong code'])
  const [code, said] = await type()
  assert.equal(code, 1)
  assert.match(said, /did not let di\.stro in[\s\S]*Pair device with pairing code/)
  const before = asked().length
  assert.equal((await type('pair', '37000', '12'))[0], 1)
  assert.equal(asked().length, before)
})
