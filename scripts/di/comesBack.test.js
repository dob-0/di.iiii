// @vitest-environment node
//
// An update stops the server; it has to start it again (2027-01-02). On a laptop
// at 99 C the server was running but too slow for the 2-second health check, so
// the update read it as "not running", stopped it all the same and left di off.
// Here: a real `di update --from` on a real (small) install whose old server
// takes every request and never answers, as that one did.
import { afterAll, describe, expect, it } from 'vitest'
import { execFile, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { getFreePort, MAX_ATTEMPTS } from '../../serverXR/src/testSupport/spawnServer.mjs'
import { stopName } from './name.mjs'
import { paths } from './paths.mjs'
import { listensToTheRoom, start, startTerms } from './runner-node.mjs'

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cli.mjs')
const onUnix = process.platform !== 'win32'
const onLinux = process.platform === 'linux'

// The server of a build: it writes down that it listens (so the port is its own), then answers, or (`deaf`) takes the request and says nothing.
const serverOf = (version, { deaf }) => `
const fs = require('node:fs'), http = require('node:http'), path = require('node:path')
http.createServer((req, res) => {
    if (${deaf}) return
    res.setHeader('content-type', 'application/json')
    res.end(req.url.endsWith('/api/config') ? JSON.stringify({ config: { requireAuth: process.env.REQUIRE_AUTH === 'true', listen: { lan: process.env.HOST === '0.0.0.0', addresses: [] } } }) : '{"ok":true}')
}).listen(Number(process.env.PORT), process.env.HOST, () => fs.appendFileSync(path.join(process.env.DATA_ROOT, 'started.txt'), '${version} ' + process.env.HOST + (process.env.REQUIRE_AUTH === 'true' ? ' guests' : '') + '\\n'))
`

const buildAt = (dir, version, opts) => {
    fs.mkdirSync(path.join(dir, 'serverXR', 'src'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'dist'), { recursive: true })
    const pkg = { name: 'server-xr', version: '1.0.0' }
    fs.writeFileSync(path.join(dir, 'serverXR', 'package.json'), JSON.stringify(pkg))
    fs.writeFileSync(path.join(dir, 'serverXR', 'package-lock.json'), JSON.stringify({ ...pkg, lockfileVersion: 3, requires: true, packages: { '': pkg } }))
    fs.writeFileSync(path.join(dir, 'serverXR', 'src', 'index.js'), serverOf(version, opts))
    fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({ version }))
}

const until = async (what, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
        if (await what()) return true
        await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return false
}

const homes = []
const pidOf = (home) => { try { return Number(fs.readFileSync(path.join(home, 'run', 'server.pid'), 'utf8')) } catch { return 0 } }
const lives = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const starts = (home) => { try { return fs.readFileSync(path.join(home, 'data', 'started.txt'), 'utf8').trim().split('\n') } catch { return [] } }

// `di up --lan` tells the whole wifi "di.local is this machine", by a program that outlives the server. A test must not say that: here the
// announcer is a stand-in that ends at once (as the real one does when the name is taken).
const noName = fs.mkdtempSync(path.join(os.tmpdir(), 'di-comes.back-'))
fs.writeFileSync(path.join(noName, 'avahi-publish'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
homes.push(noName)

const others = []
afterAll(async () => {
    const announced = homes.filter((home) => fs.existsSync(paths(home).namePidFile))
    for (const home of announced) await stopName(home)
    for (const other of others) other.kill('SIGKILL')
    for (const home of homes.splice(0)) {
        const pid = pidOf(home)
        if (pid && lives(pid)) { process.kill(pid, 'SIGKILL'); await until(() => !lives(pid)) }
        fs.rmSync(home, { recursive: true, force: true })
    }
    expect(announced, 'a test announced di.local to the wifi').toEqual([])
})

const installedHome = async (opts) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'di-comes.back-'))
    homes.push(home)
    buildAt(path.join(home, 'versions', '1.0.0'), '1.0.0', opts)
    fs.symlinkSync(path.join(home, 'versions', '1.0.0'), path.join(home, 'current'))
    for (const dir of ['data', 'run', 'logs']) fs.mkdirSync(path.join(home, dir))
    fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify({ mode: 'node', version: '1.0.0', nodeOrigin: 'system', lastUpdateCheck: new Date().toISOString() }))
    return newPort({ home })
}

const newPort = async (at) => {
    at.port = await getFreePort()
    fs.writeFileSync(path.join(at.home, 'di.env'), `PORT=${at.port}\n`)
    return at
}

// The old server, started the way di starts it, without waiting for an answer it never gives. Its own listen line proves the
// port is its own; one that lost the race for it ends, and is started on another (as testSupport/spawnServer.mjs does).
const startOld = async (at, host = '127.0.0.1', guests = false) => {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        let ended = false
        void start({ home: at.home, port: at.port, host, guests }).catch(() => { ended = true })
        await until(() => ended || starts(at.home).length === 1)
        if (starts(at.home).length === 1) return pidOf(at.home)
        await newPort(at)
    }
    throw new Error(`the old server never listened: ${fs.readdirSync(path.join(at.home, 'logs')).map((f) => fs.readFileSync(path.join(at.home, 'logs', f), 'utf8')).join('\n')}`)
}

const newBuild = (home) => {
    const made = path.join(home, 'made')
    buildAt(path.join(made, 'di-runtime'), '2.0.0', { deaf: false })
    const file = path.join(home, 'di-runtime-2.0.0.tar.gz')
    expect(spawnSync('tar', ['-czf', file, '-C', made, 'di-runtime']).status).toBe(0)
    return file
}

const di = (home, bin, ...argv) => new Promise((resolve) => {
    const PATH = [bin, noName, process.env.PATH].filter(Boolean).join(path.delimiter)
    execFile(process.execPath, [CLI, ...argv], { env: { ...process.env, PATH, DI_HOME: home, NO_COLOR: '1' } }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, text: stdout + stderr }))
})

const updated = async (at) => {
    const { code, text } = await di(at.home, '', 'update', '--from', newBuild(at.home))
    expect(code, text).toBe(0)
    expect(fs.realpathSync(path.join(at.home, 'current'))).toMatch(/2\.0\.0$/)
    return text
}
const forgetTerms = (at) => fs.rmSync(path.join(at.home, 'run', 'server.terms.json'))

describe.runIf(onUnix).concurrent('di comes back after an update', () => {
    it('a server too busy to answer the health check is started again, in the new version', async () => {
        const at = await installedHome({ deaf: true })
        const old = await startOld(at)
        await updated(at)
        expect(lives(old)).toBe(false)
        expect(starts(at.home)).toEqual(['1.0.0 127.0.0.1', '2.0.0 127.0.0.1'])
        expect(lives(pidOf(at.home))).toBe(true)
        expect((await fetch(`http://127.0.0.1:${at.port}/serverXR/api/health`)).ok).toBe(true)
    }, 90000)

    it('a server that was off stays off', async () => {
        const at = await installedHome({ deaf: false })
        await updated(at)
        expect(starts(at.home)).toEqual([])
    }, 90000)

    it('off, with an old pid file whose number is another program now: that program lives, di stays off', async () => {
        const at = await installedHome({ deaf: false })
        const other = spawn('sleep', ['300'], { stdio: 'ignore' })
        others.push(other)
        fs.writeFileSync(path.join(at.home, 'run', 'server.pid'), String(other.pid))
        const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000) // written before that program started
        fs.utimesSync(path.join(at.home, 'run', 'server.pid'), yesterday, yesterday)
        await updated(at)
        expect(other.exitCode === null && other.signalCode === null).toBe(true)
        expect(starts(at.home)).toEqual([])
    }, 90000)

    it('open to the room with visitors as guests: the same after, though it was too busy to say so', async () => {
        const at = await installedHome({ deaf: true })
        await startOld(at, '0.0.0.0', true)
        await updated(at)
        expect(starts(at.home)).toEqual(['1.0.0 0.0.0.0 guests', '2.0.0 0.0.0.0 guests'])
    }, 90000)

    it('started by an older di (nothing written down), and it answers: its own word counts, guests too', async () => {
        const at = await installedHome({ deaf: false })
        await startOld(at, '0.0.0.0', true)
        forgetTerms(at)
        await updated(at)
        expect(starts(at.home)).toEqual(['1.0.0 0.0.0.0 guests', '2.0.0 0.0.0.0 guests'])
    }, 90000)

    // In docker the server listens to all of its box and says "open to the room" though nobody asked for it; `di up --lan` is refused there.
    it('in docker it is started again too (a stand-in docker that writes down what it is asked)', async () => {
        const at = await installedHome({ deaf: false })
        fs.writeFileSync(path.join(at.home, 'state.json'), JSON.stringify({ mode: 'docker', version: '1.0.0', lastUpdateCheck: new Date().toISOString() }))
        await startOld(at, '0.0.0.0')
        forgetTerms(at)
        const bin = path.join(at.home, 'bin'), asked = path.join(at.home, 'asked.txt')
        fs.mkdirSync(bin)
fs.writeFileSync(path.join(bin, 'docker'), `#!/bin/sh
echo "$*" >> '${asked}'
case "$*" in
    *" ps "*) echo di-local-server-1 ;;
    *" down"*) kill "$(cat '${at.home}/run/server.pid')" ;;
    *" up -d"*) PORT=${at.port} HOST=0.0.0.0 DATA_ROOT='${at.home}/data' '${process.execPath}' '${at.home}/current/serverXR/src/index.js' > /dev/null 2>&1 & echo $! > '${at.home}/run/server.pid' ;;
esac
`, { mode: 0o755 })
        const { code, text } = await di(at.home, bin, 'update', '--from', newBuild(at.home))
        expect(code, text).toBe(0)
        const did = fs.readFileSync(asked, 'utf8').trim().split('\n').map((line) => line.split(' ').slice(7).join(' '))
        expect(did.filter((line) => /^(up|down|stop)\b/.test(line)), text).toEqual(['down', 'up -d'])
        expect(await until(() => starts(at.home).join() === '1.0.0 0.0.0.0,2.0.0 0.0.0.0'), starts(at.home).join()).toBe(true)
    }, 90000)

    it.runIf(onLinux)('started by an older di and too busy to answer: back for this machine only, and it says so', async () => {
        const at = await installedHome({ deaf: true })
        await startOld(at, '0.0.0.0', true)
        forgetTerms(at)
        expect(await updated(at)).toMatch(/back for this machine only/)
        expect(starts(at.home)).toEqual(['1.0.0 0.0.0.0 guests', '2.0.0 127.0.0.1'])
    }, 90000)
})

describe.runIf(onLinux)('what a server too busy to answer was open to', () => {
    for (const [host, open] of [['0.0.0.0', true], ['127.0.0.1', false]]) {
        it(`started on ${host}: open to the room is ${open}, read from the kernel`, async () => {
            const at = await installedHome({ deaf: true })
            await startOld(at, host)
            expect(listensToTheRoom(at.home, at.port)).toBe(open)
            expect(listensToTheRoom(at.home, await getFreePort())).toBe(false)
            expect(startTerms(at.home)).toEqual({ lan: open, guests: false })
        }, 30000)
    }
})

describe('a start that is only slow', () => {
    // systemd as the machine would answer: the unit runs, nothing ever answers on the port
    // (`died` = how often systemd had to start it again by the time it is asked once more)
    const slowMachine = async ({ died = 0 } = {}) => {
        const { home, port } = await installedHome({ deaf: true })
        fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify({ mode: 'node', version: '1.0.0', service: { name: 'di-test' } }))
        const unit = path.join(home, 'config', 'systemd', 'user')
        fs.mkdirSync(unit, { recursive: true })
        fs.mkdirSync(path.join(home, 'runtime'))
        fs.writeFileSync(path.join(unit, 'di-test.service'), '[Service]\n')
        const asked = []
        let shown = 0
        const run = (args) => {
            asked.push(args[0])
            if (args[0] === 'show') shown += 1
            return { status: 0, stdout: `ActiveState=active\nSubState=running\nMainPID=4242\nNRestarts=${shown > 1 ? died : 0}\n` }
        }
        return { home, port, asked, systemd: { run, usable: true, env: { ...process.env, XDG_CONFIG_HOME: path.join(home, 'config'), XDG_RUNTIME_DIR: path.join(home, 'runtime') } } }
    }

    it('is left running when it ran before (patient), and is stopped again when a person typed di up', async () => {
        const [one, two] = [await slowMachine(), await slowMachine()]
        const [kept, given] = await Promise.allSettled([
            start({ ...one, patient: true, waitMs: 1500 }),
            start({ ...two, waitMs: 1500 })
        ])
        expect(kept.value).toMatchObject({ slow: true, pid: 4242 })
        expect(one.asked).not.toContain('stop')
        expect(given.status).toBe('rejected')
        expect(two.asked).toContain('stop')
    }, 60000)

    it('dying once at the start is not the end of it when it ran before; three times is', async () => {
        const [once, typed, broken] = [await slowMachine({ died: 1 }), await slowMachine({ died: 1 }), await slowMachine({ died: 3 })]
        const [kept, given, gone] = await Promise.allSettled([
            start({ ...once, patient: true, waitMs: 1500 }),
            start({ ...typed, waitMs: 1500 }),
            start({ ...broken, patient: true, waitMs: 1500 })
        ])
        expect(kept.value).toMatchObject({ slow: true })
        expect(once.asked).not.toContain('stop')
        expect(given.status).toBe('rejected')
        expect(gone.status).toBe('rejected')
        expect(broken.asked).toContain('stop')
    }, 60000)

    it('under systemd too, what this start was told is known without asking the server', async () => {
        for (const [host, guests] of [['0.0.0.0', true], ['0.0.0.0', false], ['127.0.0.1', false]]) {
            const at = await slowMachine()
            await start({ ...at, host, guests, patient: true, waitMs: 300 })
            expect(startTerms(at.home, at)).toEqual({ lan: host === '0.0.0.0', guests })
        }
    }, 60000)
})
