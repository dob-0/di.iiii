/**
 * `di autoupdate` — the install keeps itself on its channel, with no hands.
 *
 * A systemd USER timer (no root) runs `di autoupdate run` every 5 minutes.
 * That command is the whole job: heat guard, then `di update --channel <c>`
 * (which keeps the stage → rehearse → backup → flip → rollback safety of a
 * hand-typed update), then ONE log line in ~/.di/logs/autoupdate.log and the
 * same facts in state.json for `di status`.
 *
 * Practice followed: systemd.timer(5) with Persistent=/OnCalendar= for a
 * job that must survive reboots and catch up after sleep; user units via
 * `systemctl --user` with `loginctl enable-linger` for running with nobody
 * logged in (the unattended-upgrades model on Debian does the same with a
 * system timer). Linux only here; Windows and macOS are named, not built.
 *
 * Nothing in this file runs a command at import. The system is reached
 * through injected functions, so the tests drive it without a clock, a CPU
 * sensor or systemd.
 */

import { spawnSync } from 'node:child_process'
import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { paths } from './paths.mjs'
import { readState, writeState } from './state.mjs'

// 5, not 15: after a dev deploy the wait for the next tick was the longest piece
// left in the chain (0-15 min, median 7.5). A tick is two small anonymous GETs
// (hub /serverXR/api/health, release checksums.txt) and di names itself, so the
// hub counts it as an identified app: 300 reads/min per address
// (serverXR/src/appVisitors.js). 12 ticks/hour/install is far inside that, and
// checksums.txt is a release download, not the 60/h GitHub API.
export const EVERY_MINUTES = 5
export const HEAT_LIMIT_C = 85
// A machine that is ALWAYS hot (studio-laptop sits at 91-105 C, main-desk at 91 C on 11-24) skipped every tick and never followed dev
// (owner 11-24: "why it not update the main-desk why it not synced"). After this many heat skips in a row (6 x 5 min = 30 min)
// the update runs anyway: an update is one download and a swap, and a machine that never updates is the bigger harm.
export const HEAT_WAIT_MAX_RUNS = 6
export const savedHeatSkipRuns = (state) => {
    const n = state?.autoupdate?.heatSkipRuns
    return Number.isInteger(n) && n > 0 ? n : 0
}
export const UNIT = 'di-autoupdate'
// The hub (dev.diiii.xyz / the release host) answering 5xx or not at all is the hub's state, not a fault of this install
// (measured on main-desk: 132 "failed" ticks in 7 days, all 502/503/fetch failed, in two outages 11-03 and 11-09). It is logged as
// `hub-down`, exit 0; after this many ticks in a row (12 x 5 min = 1 hour) it is a `failed` again, so a long outage stays loud.
export const HUB_DOWN_LOUD_AFTER = 12
export const isHubDown = (reason) =>
    /could not read the hub's health \([^)]*: (?:429|5\d\d)[;)]/.test(reason) || /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN/.test(reason)

// The stored count is read back from a file anyone can edit: only a positive integer counts, anything else is 0
// (a string would concatenate, NaN/an object never reach the limit, and the alert would stay silent for ever).
export const savedHubDownRuns = (state) => {
    const n = state?.autoupdate?.hubDownRuns
    return Number.isInteger(n) && n > 0 ? n : 0
}

export const logFile = (home) => path.join(paths(home).logs, 'autoupdate.log')

export const unitDir = (env = process.env, homedir = os.homedir()) =>
    path.join(env.XDG_CONFIG_HOME || path.join(homedir, '.config'), 'systemd', 'user')

/** The service and the timer, as the text that lands on disk. */
// The service runs under systemd's user PATH, where /usr/bin comes first: the
// shim then picked the system's node (v26 on main-desk, no cap_net_bind_service),
// the restarted server could not bind 443 and di stayed down after every
// update, silently (measured 2026-10-05: EACCES 127.0.0.1:443, then a pkexec
// prompt nobody was there to answer). The node that ran `di autoupdate on` goes
// first, so the update restarts di with the node it was installed with.
export const unitTexts = ({ home, shim, nodeDir = path.dirname(process.execPath) }) => {
    const service = [
        '# Written by `di autoupdate on`. Remove with `di autoupdate off`.',
        '[Unit]',
        'Description=di.iiii: update this install along its channel',
        'After=network-online.target',
        'Wants=network-online.target',
        '',
        '[Service]',
        'Type=oneshot',
        'Nice=10',
        `Environment=DI_HOME=${home}`,
        `Environment=PATH=${nodeDir}:/usr/local/bin:/usr/bin:/bin`,
        `ExecStart=${shim} autoupdate run`,
        ''
    ].join('\n')
    const timer = [
        '# Written by `di autoupdate on`. Remove with `di autoupdate off`.',
        '[Unit]',
        `Description=di.iiii: check for an update every ${EVERY_MINUTES} minutes`,
        '',
        '[Timer]',
        `OnCalendar=*:0/${EVERY_MINUTES}`,
        // A laptop that slept through a tick catches up when it wakes; a
        // reboot does not lose the schedule.
        'Persistent=true',
        'RandomizedDelaySec=60',
        `Unit=${UNIT}.service`,
        '',
        '[Install]',
        'WantedBy=timers.target',
        ''
    ].join('\n')
    return { service, timer }
}

/** `sensors` text → the CPU package temperature in °C, or null. */
export const parsePackageTemp = (text) => {
    const match = /Package id \d+:\s*\+?(-?\d+(?:\.\d+)?)\s*°?C/.exec(String(text || ''))
    return match ? Number(match[1]) : null
}

/**
 * The CPU package temperature. `sensors` first (what the owner reads on
 * main-desk), then the kernel's x86_pkg_temp thermal zone. null = unreadable,
 * and the caller says so rather than assuming it is cool.
 */
export const readPackageTemp = ({
    exec = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 5000 }),
    thermalRoot = '/sys/class/thermal'
} = {}) => {
    try {
        const out = exec('sensors', [])
        const fromSensors = parsePackageTemp(out?.stdout)
        if (fromSensors !== null) return fromSensors
    } catch { /* no lm-sensors */ }
    try {
        for (const zone of fs.readdirSync(thermalRoot)) {
            if (!zone.startsWith('thermal_zone')) continue
            const type = fs.readFileSync(path.join(thermalRoot, zone, 'type'), 'utf8').trim()
            if (type !== 'x86_pkg_temp') continue
            return Number(fs.readFileSync(path.join(thermalRoot, zone, 'temp'), 'utf8')) / 1000
        }
    } catch { /* not Linux, or no such zone */ }
    return null
}

/**
 * Is the light desk lighting a rig right now? An update restarts the server, and the desk goes
 * dark for about 30 s, so a tick waits while it is (owner rule "do not disturb what he is using",
 * 2026-11-24; topic 12, 2026-12-07). Pure over the desk's own GET /light/api/summary.
 *
 * Lit = light is going out (output on, not blacked out, master up, a layer, scene or chase on)
 * AND a rig takes it (an Art-Net node answered a poll in the last minute, or an ENTTEC is open),
 * OR the cue list is playing by itself (a show runs, rig or not). A desk that is only holding
 * its last cue with nothing plugged in (it resumes that cue at every start) is not lit, or no
 * update would ever install on a laptop that left a look up.
 * Limit, said: an Art-Net node that never answers a poll is not seen; ArtPoll replies are the
 * only rig signal the desk has (artnet.js nodeList, outputStatus.js header).
 * Returns { lit: boolean, why: string }; an unreadable desk is { lit: false, why: 'light desk not read: …' }.
 */
export const deskLit = (summary) => {
    if (!summary || typeof summary !== 'object') return { lit: false, why: '' }
    const cues = summary.cues || {}
    const cueName = cues.name ? ` (cue ${cues.name})` : ''
    const out = summary.output || {}
    const answering = Number(out.answering) || 0
    const routes = out.bus?.routes || []
    const enttec = routes.some((r) => r && r.driver === 'enttec' && r.status === 'ok')
    // sACN is multicast: no node ever answers, so an sACN route that is sending counts as a rig (cautious).
    const sacn = routes.some((r) => r && r.driver === 'sacn' && r.status === 'ok')
    const rig = [answering ? `${answering} Art-Net node${answering === 1 ? '' : 's'} answering` : '', enttec ? 'an ENTTEC open' : '', sacn ? 'sACN sending' : ''].filter(Boolean).join(', ')
    // A cue list playing by itself holds only with a rig: the desk resumes a saved running list at every
    // start, so a list left on autoplay at home would hold updates forever (review 2026-12-07).
    if (cues.running && cues.autoplay && rig) return { lit: true, why: `the light desk is playing its cue list by itself on the rig (${rig})${cueName}` }
    const lightOn = out.enabled !== false && !summary.blackout && Number(summary.master) > 0 &&
        ((summary.layers || []).some((l) => l && l.on && Number(l.level) > 0) || Boolean(summary.activeScene) || Boolean(summary.chase?.enabled))
    if (!lightOn || !rig) return { lit: false, why: '' }
    return { lit: true, why: `the light desk is lighting the rig (${rig})${cueName}` }
}

/**
 * The local desk's summary, or null (not running, no desk, or slow). Tries, in order, the addresses a local
 * di answers on: http://diiii.localhost (asked on loopback port 80 with that Host — the one link that works on
 * every machine, and the only one on a laptop where a proxy holds 80 and 443), the install's own https name,
 * then loopback on its port. The first answer that is a desk summary wins. 2 s each, loopback only.
 * (Review 2026-12-07: 127.0.0.1:<port> alone never reached the desk on such a laptop — PORT=443 is https behind a proxy.)
 */
export const readDeskSummary = async ({ port, name = null, fetchImpl = globalThis.fetch, getLocal = getViaLoopback, timeoutMs = 2000 } = {}) => {
    const isDesk = (j) => (j && typeof j === 'object' && j.output && typeof j.output === 'object') ? j : null
    try { const j = isDesk(await getLocal({ host: 'diiii.localhost', port: 80, path: '/light/api/summary', timeoutMs })); if (j) return j } catch { /* next */ }
    const urls = [name ? `https://${name}${port === 443 ? '' : `:${port}`}/light/api/summary` : null, `http://127.0.0.1:${port}/light/api/summary`].filter(Boolean)
    for (const url of urls) {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutMs)
        try {
            const response = await fetchImpl(url, { signal: controller.signal })
            if (response.ok) { const j = isDesk(await response.json()); if (j) return j }
        } catch { /* next */ } finally { clearTimeout(timer) }
    }
    return null
}

/** GET over loopback with a chosen Host header (fetch may not set Host). Resolves the parsed JSON, or throws. */
export const getViaLoopback = ({ host, port, path: urlPath, timeoutMs = 2000 }) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, headers: { Host: host }, timeout: timeoutMs }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (d) => { body += d; if (body.length > 1e6) req.destroy(new Error('too big')) })
        res.on('end', () => { try { resolve(res.statusCode === 200 ? JSON.parse(body) : null) } catch (e) { reject(e) } })
    })
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', reject)
    req.end()
})

/** One extra line in the autoupdate log (an allowed downgrade is written here, never silent). */
export const logLine = async ({ home, outcome, detail, now = () => new Date() }) => {
    await fsp.mkdir(paths(home).logs, { recursive: true })
    await fsp.appendFile(logFile(home), line(now(), outcome, detail))
}

const line = (now, outcome, detail) => `${now.toISOString()} ${outcome}${detail ? ` ${detail}` : ''}\n`

/**
 * One run of the job. Always appends exactly one line to the log and records
 * the same in state.json — a failure is a line that says why, never silence.
 *
 *   skipped-heat · held-live (the light desk is lighting a rig) · up-to-date · pending · held (would step back) · updated · failed
 */
export const runAutoUpdate = async ({
    home,
    now = () => new Date(),
    temp = () => readPackageTemp(),
    update = async () => ({ code: 1, output: 'no update runner' }),
    heatLimit = HEAT_LIMIT_C,
    heatWaitMaxRuns = HEAT_WAIT_MAX_RUNS,
    desk = async () => null
}) => {
    const p = paths(home)
    const at = now()
    const state = readState(home)
    const channel = state.channel || 'stable'
    let outcome
    let detail = ''
    let error = null
    let updated = null
    let hubDownRuns = 0
    let heatSkipRuns = 0
    let hotNote = ''

    try {
        const live = deskLit(await desk())
        if (live.lit) {
            // Never darken a room in use: wait, with no cap (a show can run for hours), and say so.
            outcome = 'held-live'
            hubDownRuns = savedHubDownRuns(state)
            heatSkipRuns = savedHeatSkipRuns(state)
            const liveRuns = (Number(state.autoupdate?.liveHeldRuns) || 0) + 1
            const hours = Math.floor(liveRuns * EVERY_MINUTES / 60)
            // No cap (never darken a room in use), but never quiet either: past 6 hours every line says how long.
            detail = `channel=${channel} ${live.why} — not updating now; it installs at the first tick after the desk goes dark or is blacked out${hours >= 6 ? ` (HELD ${hours} h — blackout or di update installs it)` : ''}`
            await fsp.mkdir(p.logs, { recursive: true })
            await fsp.appendFile(logFile(home), line(at, outcome, detail))
            await writeState(home, { autoupdate: { ...(state.autoupdate || {}), lastCheck: at.toISOString(), lastOutcome: outcome, hubDownRuns, heatSkipRuns, liveHeldRuns: liveRuns } })
            return { outcome, detail, failed: false }
        }
        const degrees = temp()
        const hot = degrees !== null && degrees > heatLimit
        const waited = savedHeatSkipRuns(state)
        if (hot && waited + 1 < heatWaitMaxRuns) {
            heatSkipRuns = waited + 1
            outcome = 'skipped-heat'
            hubDownRuns = savedHubDownRuns(state) // a run that did not talk to the hub says nothing about it: keep the count
            detail = `cpu package ${degrees} C > ${heatLimit} C — not updating while hot (${heatSkipRuns} of ${heatWaitMaxRuns})`
        } else {
            if (hot) hotNote = ` (cpu package ${degrees} C, hot for ${waited + 1} runs: updating anyway)`
            const before = state.version || null
            const result = await update({ channel })
            // eslint-disable-next-line no-control-regex -- strips the colour codes `fail()` wraps a reason in
            const lines = String(result.output || '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').map(l => l.trim()).filter(Boolean)
            const text = lines.pop() || ''
            if (result.code !== 0) {
                outcome = 'failed'
                // `di update` ends a failure on a boilerplate line ("update failed,
                // still on X"); the reason is the line it printed just before.
                const reason = [text, ...lines.reverse()].find(l => !/^update failed, still on /.test(l))
                error = reason || text || `di update exited ${result.code}`
                detail = `channel=${channel} ${error}`
                if (isHubDown(error)) {
                    hubDownRuns = savedHubDownRuns(state) + 1
                    if (hubDownRuns >= HUB_DOWN_LOUD_AFTER) detail = `channel=${channel} hub unreachable for ${hubDownRuns} runs: ${error}`
                    else outcome = 'hub-down'
                }
            } else if (/already the newest|up to date|nothing to update to/i.test(text)) {
                outcome = 'up-to-date'
                detail = `channel=${channel} ${text}`
            } else if (/^held-live: /i.test(text)) {
                // the desk lit up while the update staged (cli.mjs re-check before the stop): the same wait as above
                outcome = 'held-live'
                detail = `channel=${channel} ${text}`
            } else if (/^held: /i.test(text)) {
                outcome = 'held'
                detail = `channel=${channel} ${text}`
            } else if (/no dev build|try again/i.test(text)) {
                outcome = 'pending'
                detail = `channel=${channel} ${text}`
            } else {
                outcome = 'updated'
                updated = { at: at.toISOString(), from: before, channel }
                detail = `channel=${channel} ${text}`
            }
            if (degrees === null) detail += ' (cpu temperature unreadable, heat guard not applied)'
            detail += hotNote
        }
    } catch (caught) {
        outcome = 'failed'
        error = String(caught?.message || caught)
        detail = error
    }

    await fsp.mkdir(p.logs, { recursive: true })
    await fsp.appendFile(logFile(home), line(at, outcome, detail))
    await writeState(home, {
        autoupdate: {
            lastCheck: at.toISOString(),
            lastOutcome: outcome,
            hubDownRuns,
            heatSkipRuns,
            lastUpdate: updated ? updated.at : (state.autoupdate?.lastUpdate || null),
            lastError: error ? { at: at.toISOString(), message: error } : (state.autoupdate?.lastError || null)
        }
    })
    return { outcome, detail, failed: outcome === 'failed' }
}

const systemctl = (args) => {
    const result = spawnSync('systemctl', ['--user', ...args], { encoding: 'utf8' })
    return { ok: result.status === 0, output: `${result.stdout || ''}${result.stderr || ''}`.trim() }
}

export const supported = (platform = process.platform) => platform === 'linux'

/** What Windows and macOS would need — said, because it is not built. */
export const unsupportedText = (platform = process.platform) => [
    `automatic updates are built for Linux only; this is ${platform}.`,
    platform === 'win32'
        ? '  equivalent: a Task Scheduler task running `di autoupdate run` every 5 minutes (schtasks /create /sc minute /mo 5).'
        : '  equivalent: a LaunchAgent with StartInterval 300 running `di autoupdate run`.',
    '  until then:  di update'
].join('\n')

export const enable = async ({ home, run = systemctl, dir = unitDir() }) => {
    const p = paths(home)
    const { service, timer } = unitTexts({ home, shim: p.shim })
    await fsp.mkdir(dir, { recursive: true })
    await fsp.writeFile(path.join(dir, `${UNIT}.service`), service)
    await fsp.writeFile(path.join(dir, `${UNIT}.timer`), timer)
    for (const args of [['daemon-reload'], ['enable', '--now', `${UNIT}.timer`]]) {
        const result = run(args)
        if (!result.ok) return { ok: false, why: result.output || `systemctl ${args.join(' ')} failed` }
    }
    return { ok: true }
}

/**
 * An install that turned automatic updates on under an older interval keeps
 * that timer until someone types `di autoupdate on` again. `di autoupdate run`
 * calls this at the end of every tick: when the installed timer text differs
 * from the code's, it is rewritten and the timer restarted, so every install
 * lands on the current interval by itself. Absent timer = off = untouched.
 */
export const refreshTimer = async ({ home, run = systemctl, dir = unitDir() }) => {
    const file = path.join(dir, `${UNIT}.timer`)
    if (!fs.existsSync(file)) return { changed: false }
    const { timer } = unitTexts({ home, shim: paths(home).shim })
    if (fs.readFileSync(file, 'utf8') === timer) return { changed: false }
    await fsp.writeFile(file, timer)
    for (const args of [['daemon-reload'], ['restart', `${UNIT}.timer`]]) {
        const result = run(args)
        if (!result.ok) return { changed: true, ok: false, why: result.output || `systemctl ${args.join(' ')} failed` }
    }
    return { changed: true, ok: true }
}

export const disable = async ({ run = systemctl, dir = unitDir() } = {}) => {
    run(['disable', '--now', `${UNIT}.timer`])
    await fsp.rm(path.join(dir, `${UNIT}.timer`), { force: true })
    await fsp.rm(path.join(dir, `${UNIT}.service`), { force: true })
    run(['daemon-reload'])
    return { ok: true }
}

/** Facts for `di autoupdate status` and `di status`. Reads only. */
export const statusOf = ({ home, run = systemctl, dir = unitDir() }) => {
    const state = readState(home)
    const auto = state.autoupdate || {}
    const installed = fs.existsSync(path.join(dir, `${UNIT}.timer`))
    const active = installed ? run(['is-active', `${UNIT}.timer`]).ok : false
    return {
        installed,
        active,
        channel: state.channel || 'stable',
        lastCheck: auto.lastCheck || null,
        lastOutcome: auto.lastOutcome || null,
        hubDownRuns: savedHubDownRuns(state),
        lastUpdate: state.lastUpdate?.at ? `${state.lastUpdate.at} (${state.lastUpdate.from} -> ${state.lastUpdate.to}, ${state.lastUpdate.channel})` : (auto.lastUpdate || null),
        lastError: auto.lastError || null,
        log: logFile(home)
    }
}

export const statusLines = (s) => [
    `automatic updates  ${s.installed ? (s.active ? 'on' : 'installed, timer not active') : 'off'} · channel ${s.channel}`,
    `  last check   ${s.lastCheck ? `${s.lastCheck} (${s.lastOutcome}${s.hubDownRuns ? `, ${s.hubDownRuns} of ${HUB_DOWN_LOUD_AFTER} runs` : ''})` : 'never'}`,
    `  last update  ${s.lastUpdate || 'never'}`,
    `  last error   ${s.lastError ? `${s.lastError.at} ${s.lastError.message}` : 'none'}`,
    `  log          ${s.log}`
]
