// Starts the di installed in this Arch, with the same environment `di up` gives it
// (serverEnv in cli/runner-node.mjs), in this process, so the app's engine watches the server itself.
import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { takeBrought } from './take-brought.mjs'

const home = process.env.DI_HOME || '/root/.di'
const current = path.join(home, 'current')
const port = Number(fs.readFileSync('/opt/iiii/port', 'utf8'))
const from = (...parts) => import(pathToFileURL(path.join(...parts)).href)

// A copy of a lot of work takes long: the app waits as long as this note is there (Notes in engine/src/server.rs).
const taking = path.join(home, 'run', 'taking')
fs.mkdirSync(path.dirname(taking), { recursive: true })
fs.writeFileSync(taking, JSON.stringify({ pid: process.pid }))
try {
    const through = await takeBrought(home)
    if (through) fs.writeFileSync('/opt/iiii/brought', through)
} catch (e) {
    if (!fs.existsSync(current)) throw e
    console.log(`[iiii] the app's own di did not go in, the one before stays: ${e.message}`)
}
fs.rmSync(taking)

const { serverEnv } = await from(current, 'cli', 'runner-node.mjs')
const { paths } = await from(current, 'cli', 'paths.mjs')
const { readEnv, readState, writeEnv, writeState } = await from(current, 'cli', 'state.mjs')
// What `di`'s own installer notes down (cli/bootstrap.mjs), so the `di` command in Arch knows this install.
if (!readState(home)?.installedAt) {
    await writeState(home, { nodeOrigin: 'system', installedAt: new Date().toISOString() })
    await writeEnv(home, { PORT: port, SCENE_REPLACE_REQUIRE_PRECONDITION: 'true' })
}
// A phone ends di often: with this, the accounts a person connects in di stay connected.
if (!readEnv(home).AUTH_SESSION_SECRET) await writeEnv(home, { AUTH_SESSION_SECRET: randomBytes(32).toString('hex') })
// The name diiii.localhost with no number behind it wants port 80, which Android gives to no app.
// The window speaks plain http to this same phone; a certificate would only lock it out.
Object.assign(process.env, serverEnv({ home, port }), { DI_LOCAL_NAME: 'off', AUTH_SESSION_COOKIE_SECURE: 'false', TLS_CERT: '', TLS_KEY: '' })
// `di status` and `di down` in Arch know a running di by this.
fs.mkdirSync(paths(home).run, { recursive: true })
fs.writeFileSync(paths(home).pidFile, String(process.pid))
process.chdir(path.join(current, 'serverXR'))
await from(current, 'serverXR', 'src', 'index.js')
