#!/usr/bin/env node
/**
 * `di` — di.iiii on your own machine.
 *
 * Offline is the default state, not a degraded one. Nothing here reaches the
 * network except `di update`, the one-time install, and the explicitly online
 * pair `di link`/`di sync`; a laptop at a venue with no wifi runs exactly the
 * same as one at a desk.
 *
 *   di up · down · status · open · logs · doctor · where
 *   di new · save · open FILE · spaces
 *   di backup · restore · update · uninstall
 *   di link · sync · mcp · version · help
 *
 * Design rule: this file only routes. What to run is decided in detect.mjs
 * (pure), how to ask the machine in probe.mjs, how to run it in runner-*.mjs,
 * and every artist-facing word in ui.mjs.
 */

import { createSpace, reasonFromFlags, EXIT_CONTINUE } from './continueGuard.mjs'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import { createServer, isIP } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { decideMode } from './detect.mjs'
import { uploadInParts } from './partsUpload.mjs'
import {
    activate,
    buildSchemaVersion,
    dataSchemaVersion,
    isNewerVersion,
    latestRelease,
    listSnapshots,
    pruneVersions,
    releaseFromFile,
    withRehearsal,
    restoreSnapshot,
    rollback,
    smokeTest,
    snapshotData,
    stageVersion
} from './install.mjs'
import { isWindows, paths } from './paths.mjs'
import { probeAll, probeCanPublishName, probeHealth, probeLanAddresses, probeListen, probePrettyLocalName, probeRig } from './probe.mjs'
import { publishName, stopName, updateRoomName } from './name.mjs'
import { maybeRenewName, runName, statusLine as nameStatusLine } from './networkName.mjs'
import { chatHere, chatInstalled, chatPaths, getChat, localModels, openChat, writeChat, OPENCODE } from './chat.mjs'
import { getKeeper, keeperHasItsPlace, keeperPaths, keeperReady, keeperStatus, removeKeeper, startKeeper, stopKeeper, KEEPER_PORT, LLAMA_BUILD, MODEL } from './keeper.mjs'
import { getNdi, ndiDownloadFor, ndiPaths, ndiStatus, readNdiScan, removeNdi, verifyNdi, watchNdiScanFeed } from './ndi.mjs'
import * as docker from './runner-docker.mjs'
import * as node from './runner-node.mjs'
import { DEFAULT_UNIT, activeService, installService, removeService, systemdUsable, unitStatus, validUnitName } from './service.mjs'
import {
    alive, apiBase, currentVersionDir, dirSize, humanSize, installedVersion, isInstalled,
    ensureGuestSecrets, lanUrl, localUrl, nameUrl, ownBase, printedAddress, publicUrl, readCert, readEnv, readState, resolvePort, writeEnv, writeState
} from './state.mjs'
import { readLink, writeLink } from './credentialsStore.mjs'
import { createLedger, ensureInstallId, readLedger, writeLedger } from './ledger.mjs'
import { buildSyncAudit } from './sync-plan.mjs'
import { gatherLocalSide, gatherSide, verifyLink } from './sync.mjs'
import { listInvites, listKeyActions, mintInvite, revokeInvite, undoKey } from './share.mjs'
import { readFollows, removeFollow } from './follows.mjs'
import { followSpace } from './follow.mjs'
import { cmdConnect, cmdDisconnect, hostProjects, localProjects, readConnected, syncConnected } from './connect.mjs'
import { runPost } from './post.mjs'
import { runAgentMail } from './agentMail.mjs'
import { runMonitor } from './monitorReport.mjs'
import { runAgents } from './agentsRemote.mjs'
import { runWifi } from './wifiCmd.mjs'
import { runDoor } from './doorCmd.mjs'
import {
    isStageMachine, joinPlan, joinStage, leaveStage, readManifest,
    restartSupervisor, runSupervisor, stageStatus, startSupervisor
} from './stage.mjs'
import { parseArgs } from './args.mjs'
import { CHANNELS, DEFAULT_CHANNEL, devRelease, hubCommit, hubUrl, isChannel } from './channels.mjs'
import * as autoupdate from './autoupdate.mjs'
import { cachedOrder, decideDevUpdate, fileUpdateWarning, runningCommitOf } from './updateGuard.mjs'
import { takeUpdateLock, waitForUpdateLock } from './updateLock.mjs'
import { versionLabel } from './overlays.mjs'
import { mcpArgs, moveToken, resolveTarget, askEnter, runLogin, runLogout, runWhoami } from './login.mjs'
import { CMD, fail, say, style, ui, warn } from './ui.mjs'
import { withUserAgent } from './userAgent.mjs'

const HOME = () => {
    const override = String(process.env.DI_HOME || '').trim()
    return override ? path.resolve(override) : paths().home
}

/** Which runner this install uses. Recorded once, at install time. */
const runnerFor = (home) => (readState(home).mode === 'docker' ? docker : node)

// Something answers on the port AND it is this install's own server. Another
// program's healthy server (another install, a standby copy) answers the same
// health check; acting on it said "Unauthorized" (Raspberry Pi, 2026-11-18).
// Docker installs keep the old reading: only a node install can tell.
const heldByStranger = async (home, port) => (await alive(home, port)) && runnerFor(home) === node && !node.ownsPort(home, port)
const ownAlive = async (home, port) => (await alive(home, port)) && !(await heldByStranger(home, port))

/**
 * How this install stands right before a command stops it: `up` = it has to come
 * back after, on the same terms (`lan`, `guests`).
 *
 * The supervisor and the process table are asked, not only the health check. On
 * a laptop too busy to answer within its 2 seconds a running server read as "not
 * running": the update then stopped it all the same, and never started it again
 * (2027-01-02, a processor at 99 C; di was off until somebody noticed).
 */
const howItStands = async (home, port) => {
    const off = { up: false, lan: false, guests: false }
    if (await heldByStranger(home, port)) return off
    const onNode = runnerFor(home) === node
    const ours = onNode ? node.ownsServer(home) : await docker.isRunning(home)
    if (!ours && !(await alive(home, port))) return off
    const terms = (onNode && node.startTerms(home)) || await probeReach(home, port)
    if (terms) return { up: true, lan: Boolean(terms.lan), guests: Boolean(terms.guests) }
    // Nothing says whether visitors were guests: this machine only, and said so.
    return { up: true, lan: false, guests: false, closed: onNode && node.listensToTheRoom(home, port) }
}

/** Put it back on the terms it had. A machine that busy is given its time: see `patient` in runner-node. */
const bringBack = async ({ lan, guests, closed }) => {
    await cmdUp({ _: [], flags: { 'no-open': true, lan, guests }, comesBack: true })
    if (closed) warn(ui.backForThisMachineOnly())
}
const sayNotRunning = async (home, port) => say(await heldByStranger(home, port) ? ui.portTaken(port, await freePortNear(port)) : ui.notRunning())

const requireInstalled = (home) => {
    if (isInstalled(home)) return true
    say(ui.notInstalled())
    process.exitCode = 1
    return false
}

const openBrowser = (url) => {
    const [command, args] = isWindows
        ? ['cmd', ['/c', 'start', '', url]]
        : process.platform === 'darwin'
            ? ['open', [url]]
            : ['xdg-open', [url]]
    try {
        spawn(command, args, { stdio: 'ignore', detached: true }).unref()
    } catch {
        // A machine with no browser (a server, a bare WSL) is not an error —
        // the URL is already printed.
    }
}

/** Read a secret from the pipe, so it never appears in argv or shell history. */
const readStdin = async () => {
    if (process.stdin.isTTY) return ''
    const chunks = []
    for await (const chunk of process.stdin) chunks.push(chunk)
    return Buffer.concat(chunks).toString('utf8')
}

// `alive`, `publicUrl` and `apiBase` live in state.mjs — `di stage` asks the
// same three questions of the same install, and a second copy of them here
// would be a second chance to get the certificate case wrong.

/** How this install talks to ITSELF: always loopback, never the pretty name. */
const spaceNames = async (port) => (await spaceSummary(port)).names

// The names AND how many there are: the start card says "20 spaces — main,
// open, …", which a truncated list of six alone cannot say.
const spaceSummary = async (port, base = null, token = null) => {
    try {
        // With guests on, the CLI's own request arrives like any other and would
        // be counted as one: it asks with the install's admin token so the card
        // reports the owner's estate, not the public half of it.
        const response = await fetch(`${base || localUrl(port)}/serverXR/api/spaces`,
            token ? { headers: { Authorization: `Bearer ${token}` } } : undefined)
        if (!response.ok) return { names: [], count: null }
        const body = await response.json()
        const all = body?.spaces || []
        return { names: all.map(space => space.id).slice(0, 6), count: all.length }
    } catch {
        return { names: [], count: null }
    }
}

// ── commands ──────────────────────────────────────────────────────────────

/** What `status` and `where` say about the bind in force, from the server's own answer. */
const reachText = (reach, port) => ui.reach({ lan: reach.lan, urls: reach.addresses.map((address) => lanUrl(address, port)) })

/**
 * The bind in force, as this CLI may repeat it. Asked of the server on a node
 * install. Not asked on a docker install: the container always binds 0.0.0.0
 * and would answer `lan: true`, but the compose publishes that port on
 * 127.0.0.1 only, so what a phone can reach is loopback — the same reason
 * `--lan` is refused there.
 */
const probeReach = async (home, port) => {
    if (readState(home).mode === 'docker') return { lan: false, addresses: [] }
    // Asked on the same terms the server answers: with a certificate it speaks
    // https on its own name, and asking over http got no answer at all — which
    // `di where` then printed as if it were the answer.
    const cert = readCert(home)
    return (cert && await probeListen(port, cert.name, '/serverXR', 'https')) || probeListen(port)
}

// First free port from 4171 up, asked by binding it: the one `di up` then suggests.
const freePortNear = async (taken) => {
    for (let candidate = 4171; candidate < 4191; candidate++) {
        if (candidate === taken) continue
        const free = await new Promise((resolve) => {
            const probe = createServer()
            probe.once('error', () => resolve(false))
            probe.listen(candidate, '127.0.0.1', () => probe.close(() => resolve(true)))
        })
        if (free) return candidate
    }
    return 4171
}

/** The deps `di connect` and its stay-connected sync share: this install's projects, the host's, and `followSpace` from now on. */
const connectDeps = async (home) => {
    const port = resolvePort(home)
    const selfBase = apiBase(home, port)
    const running = await ownAlive(home, port)
    const adminToken = readEnv(home).ADMIN_API_TOKEN || null
    return {
        home, version: installedVersion(home), hostProjects,
        local: { projects: (spaceId) => localProjects({ home, spaceId, port, selfBase, adminToken, running }) },
        follow: ({ spaceId, key, from, into }) => followSpace({ home, spaceId, from, key, into, port, start: 'now' })
    }
}

/** A machine that was connected stays connected: new spaces of the person are followed. Quiet when nothing is new; a refusal is said, never swallowed. */
const syncConnectedHere = async (home) => {
    if (!readConnected(home)) return
    try { await syncConnected(await connectDeps(home), { quiet: true }) } catch (error) { warn(`connect sync failed: ${String(error?.message || error)}`) }
}

const cmdUp = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const port = resolvePort(home, args.flags.port)
    const runner = runnerFor(home)
    // `--lan` is per start and is never written down: the room is let in by a
    // person typing it tonight, and tomorrow's `di up` is loopback again.
    const lan = Boolean(args.flags.lan)

    // `--guests` is the difference between "my friends are working with me" and
    // "I can leave this open in a room". Off, a LAN start hands every visitor
    // the owner's whole estate — every space, every delete button, the admin
    // page. On, a visitor arrives as a guest exactly as they would on the
    // hosted site: their own sandbox and the open space, editor there and
    // nowhere else. Per start, like --lan, and pointless without it.
    const guests = Boolean(args.flags.guests)
    if (guests && !lan) warn(ui.guestsWithoutLan())

    // Refused before the already-running check, or a running docker install
    // would be told it is "on this network too".
    if (lan && runner.describe(home).mode === 'docker') { fail(ui.lanNotInDocker()); process.exitCode = 1; return }
    if (await alive(home, port)) {
        // Something answers on this port. Ours? Only a node install can tell (supervisor, pid file, own versions dir); docker keeps its old reading.
        if (runner === node && !node.ownsPort(home, port)) { fail(ui.portTaken(port, await freePortNear(port))); process.exitCode = 1; return }
        const address = await printedAddress(home, port)
        say(ui.alreadyRunning(address.url, await probeReach(home, port), lan, address))
        await syncConnectedHere(home)
        return
    }

    say(ui.starting())
    let started
    try {
        // Always: the wifi door turns guest mode on at runtime and needs the secrets to exist.
        await ensureGuestSecrets(home)
        started = await runner.start({ home, port, host: lan ? '0.0.0.0' : '127.0.0.1', guests, verbose: Boolean(args.flags.verbose), patient: Boolean(args.comesBack) })
    } catch (error) {
        fail(String(error.message || error))
        process.exitCode = 1
        return
    }
    await writeEnv(home, { PORT: String(port) })

    // Presence is the switch, like the certificate and the dns hook: a machine
    // that has fetched the keeper starts it, a machine that has not never hears
    // about it. Loopback only, always — the model answers the person at this
    // laptop and nobody on tonight's wifi, even under --lan.
    const keeper = await startKeeper(home)
    if (keeper?.running) say(ui.keeperRunning(MODEL.name, keeper.port))

    // A certificate outranks every other name: it is the only one that gets a
    // padlock, and the padlock is what a browser wants before it hands over a
    // camera, a microphone, MIDI or XR. Its name is the address.
    const cert = readCert(home)

    // ONE name for everyone. A name resolves to a single address, and which
    // address is right depends on who asks: loopback is right for this machine
    // and useless to a phone; the wifi address is right for both, because a
    // machine can reach itself there too. So the name follows the start —
    // pointed at tonight's wifi address under --lan, back to loopback without
    // it — through the owner's own dns-update hook. No hook, no change.
    if (cert) {
        await updateRoomName(home, cert.name, lan ? probeLanAddresses()[0]?.address : '127.0.0.1')
    }

    // The name does not wait for the server: a phone in the room asks for it as soon as the server answers.
    const addresses = lan ? probeLanAddresses() : []
    const named = lan && !cert && await probeCanPublishName()
        ? await publishName(home, addresses[0]?.address)
        : null

    // Up, but this machine is too busy for it to answer yet: say so, and leave it running.
    if (started?.slow) { say(ui.startedSlow()); return }

    const summary = await spaceSummary(
        port,
        cert ? `https://${cert.name}${port === 443 ? '' : `:${port}`}` : null,
        guests ? readEnv(home).ADMIN_API_TOKEN : null
    )

    // ONE address, if the machine can hold one. `di.local` is published over
    // mDNS for this start, and it is the same word on this laptop and on a
    // phone in the room — so the card leads with it and everything else becomes
    // the fallback nobody has to read out. Without avahi (or without --lan,
    // where putting a name on the network would be a lie) we try diiii.localhost
    // — the one local address's own name, with the port while :80 is not ours —
    // which costs nothing and is asked before it is printed, and failing that
    // we print localhost like we always did.
    const pretty = cert ? cert.name : (named || await probePrettyLocalName(port))
    const scheme = cert ? 'https' : 'http'
    const prettyUrl = pretty ? `${scheme}://${pretty}${port === 80 || port === 443 ? '' : `:${port}`}` : null

    // THE address (docs/ai/one-local-address.md): http://diiii.localhost/ when it was
    // asked and answered as this di.iiii, the same link on every machine with di.
    // Everything above is then only the fallback, and the certificate's name is the
    // phones' address — which is why ui.onThisNetwork below keeps `prettyUrl`.
    const address = await printedAddress(home, port, { fallback: prettyUrl || localUrl(port) })
    say(ui.running(localUrl(port), summary.names, {
        spaceCount: summary.count, lan, prettyUrl: address.one ? address.url : prettyUrl, secure: Boolean(cert),
        one: address.one, phones: address.phones, why: address.why
    }))
    if (lan) {
        // With a certificate the room gets the padlocked name too — its second
        // name, pointed at tonight's address by the owner's own hook. Without
        // the hook (or without a second name) nothing is claimed: the addresses
        // below are then the whole truth.
        say(ui.onThisNetwork(
            // An install with a certificate answers https and only https, so
            // the by-address fallback has to be written that way — over that
            // route the certificate's name will not match and the browser will
            // warn, which is exactly why it is the fallback and not the name.
            addresses.map(({ iface, address }) => ({ iface, url: lanUrl(address, port, cert ? 'https' : 'http') })),
            // One name, already pointed at this machine's address on tonight's
            // wifi, so the phones type exactly what the laptop types.
            cert ? prettyUrl : (named ? nameUrl(named, port) : null),
            guests
        ))
    }
    if (!args.flags['no-open']) openBrowser(address.url)
    await noticeNewVersion(home)
    await noticeNameRenewal(home)
    await syncConnectedHere(home)
}

/**
 * Mention a newer version, once a day, and never get in the way.
 *
 * `di up` must not become a thing that needs the network: the whole product is
 * that a laptop at a venue behaves the same as one at a desk. So this runs after
 * the app is already up and printed, swallows every failure, and remembers when
 * it last looked so an offline machine is not retrying on every start. It only
 * ever prints one dim line — installing is still something the artist types.
 */
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000
const UPDATE_CHECK_TIMEOUT_MS = 3000
const noticeNewVersion = async (home) => {
    try {
        const state = readState(home)
        const last = Date.parse(state.lastUpdateCheck || '') || 0
        if (Date.now() - last < CHECK_EVERY_MS) return
        // Recorded BEFORE the request, not after it. Written after, a failed
        // check never records — so the machine that has no network is exactly
        // the machine that retries on every single start, which is the opposite
        // of what the comment above promises. "We looked" is the fact worth
        // remembering; whether anyone answered is not.
        await writeState(home, { lastUpdateCheck: new Date().toISOString() })
        // Bounded, like every other network probe in this CLI (probe.mjs's
        // NET_TIMEOUT_MS). Without it a captive portal — the normal state of
        // venue wifi — holds `di up` for the OS TCP timeout, after the app is
        // already running and printed.
        const release = await latestRelease({ timeoutMs: UPDATE_CHECK_TIMEOUT_MS })
        const current = installedVersion(home)
        if (release.version && current && isNewerVersion(release.version, current)) {
            say(ui.updateAvailable(current, release.version))
        }
    } catch {
        // No network, a rate limit, a captive portal — none of that is the
        // artist's problem while their di.iiii is already running.
    }
}

/**
 * Renew this install's name certificate when it is under 30 days, at most once a day, after the app is up and printed.
 * Never touches the server or http://diiii.localhost/; a failure is one line in ~/.di/logs/name.log (and `di status`
 * keeps saying the date). The daily tick while nobody types `di up` is `di autoupdate run`, below.
 */
const noticeNameRenewal = async (home) => {
    try {
        const result = await maybeRenewName({
            home, loginHome: os.homedir(), env: process.env, fetchImpl: globalThis.fetch, now: Date.now, loadAcme: (await import('./networkName.mjs')).loadAcme
        })
        if (result.outcome === 'renewed') say(style.dim(`name certificate renewed — until ${String(result.info.notAfter).slice(0, 10)}`))
        if (result.outcome === 'failed') say(style.dim(`name certificate not renewed: ${result.error} — di status has the date`))
    } catch { /* never in the way of a running di */ }
}

const cmdDown = async () => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const runner = runnerFor(home)
    const was = await runner.stop({ home })
    await stopName(home)
    await stopKeeper(home)
    say(was ? ui.stopped(runner.describe(home).dataDir) : ui.notRunning())
    // On a stage machine this stop does not last: the supervisor puts the
    // server back within a tick, which from the room looks like a wall coming
    // on by itself. Better said than discovered.
    if (isStageMachine(home)) warn(ui.downOnStage())
}

const cmdStatus = async () => {
    const home = HOME()
    if (!isInstalled(home)) { say(ui.notInstalled()); return }
    const port = resolvePort(home)
    const runner = runnerFor(home)
    const info = runner.describe(home)
    const held = await heldByStranger(home, port)
    const healthy = !held && await alive(home, port)

    // Asked of systemd when it keeps this install up: "not running" alone
    // hides the one case that will not fix itself — a unit systemd gave up on.
    const svc = info.mode === 'node' ? activeService(home) : null
    const unit = svc ? unitStatus(svc) : null
    const autoLines = () => { for (const l of autoupdate.statusLines(autoupdate.statusOf({ home }))) say(style.dim(l)) }

    if (!healthy) {
        if (held) { say(ui.portTaken(port, await freePortNear(port))); process.exitCode = 1 }
        say(`${held ? style.dim('this install is not the one answering') : ui.notRunning()}  ${style.dim(`${info.version || '?'} · ${info.dataDir}`)}`)
        if (svc) say(ui.supervisorLine(svc, unit))
        say(style.dim(nameStatusLine(home)))
        autoLines()
        return
    }
    const size = info.mode === 'node' ? humanSize(await dirSize(paths(home).data)) : null
    const reach = await probeReach(home, port)
    // ONE address in what is printed: the one link every machine with di shares when
    // it was asked and answered as this di.iiii (the certificate's name then moves to
    // the phones and headsets line); else what this install has always printed, and why.
    const address = await printedAddress(home, port)
    say([
        `running (${info.mode})`,
        info.version,
        address.url,
        reach ? reachText(reach, port) : null,
        `data ${info.dataDir}${size ? ` (${size})` : ''}`
    ].filter(Boolean).join(style.dim(' · ')))
    if (address.phones) say(ui.phonesLine(address.phones))
    if (address.why) say(ui.oneAddressWhy(address.why))
    // Whether the other di.iiii on this network can see this one — asked on
    // the same terms as the bind above (the certificate's name over https,
    // else loopback), never inferred from it: a bind to every interface with
    // the device routes closed is reachable and still invisible to the rig.
    const cert = readCert(home)
    // A 403 on the name is still an answer (only a private copy refuses), but
    // loopback may give the whole one, so it is asked before settling for it.
    const onName = cert ? await probeRig(port, cert.name, '/serverXR', 'https') : null
    const rig = (onName && !onName.refused) ? onName : ((await probeRig(port)) || onName)
    say(ui.rigVisibility(rig))
    say(style.dim(nameStatusLine(home)))
    if (svc) say(unit.active ? ui.supervisorLine(svc, unit) : ui.unsupervisedWhileInstalled(svc))
    autoLines()
}

const cmdOpen = async (args) => {
    // Another di.iiii needs no install on this machine, only a file and a login.
    if (args.flags.token !== undefined && args.flags.token !== '-') { fail(ui.openToBareToken()); process.exitCode = 1; return }
    const rawTimeout = process.env.DI_OPEN_TO_TIMEOUT_MS
    if (rawTimeout !== undefined && rawTimeout !== '' && !(Number.isInteger(Number(rawTimeout)) && Number(rawTimeout) > 0)) {
        fail(ui.openToBadTimeout(rawTimeout)); process.exitCode = 1; return
    }
    const toOther = args.flags.to !== undefined || args.flags.token === '-'
    if (toOther && !args._[1]) { fail(ui.openToNeedsFile()); process.exitCode = 1; return }
    if (args._[1] && toOther) { await cmdOpenFile(args, args._[1]); return }
    const home = HOME()
    if (!requireInstalled(home)) return
    // `di open` opens di.iiii; `di open my-show.diiii` opens that work inside
    // it. Both read as English and neither is ambiguous — a file argument is
    // either there or it is not.
    if (args._[1]) { await cmdOpenFile(args, args._[1]); return }
    const port = resolvePort(home)
    if (!(await ownAlive(home, port))) { await cmdUp({ ...args, flags: { ...args.flags, 'no-open': false } }); return }
    // The one local address when it is this di.iiii (asked, see oneAddress);
    // else the address this install has always opened. printedAddress is the one
    // function that decides, here as in `di status` and `di up`.
    const { url } = await printedAddress(home, port)
    say(url)
    openBrowser(url)
}

/**
 * THE FILE MENU.
 *
 * Blender is the model, and it is closer than it looks: a space bundle already
 * held everything a piece of work is made of — its scene, its whole op-log,
 * every project document, its assets, its blobs — portable to any other
 * install, with host bindings and secrets stripped on the way out. What it did
 * not have was a door. It was `node scripts/space-bundle.mjs export <id>`, a
 * maintenance script, which is not a thing anyone saves their work with.
 *
 * So: `di new`, `di save`, `di open FILE`, `di spaces`.
 *
 * Where the model deliberately stops: a space is LIVE, and someone else may be
 * standing in it. There is no unsaved buffer to lose and no moment where the
 * work is only in memory — the server keeps it, continuously. A file is the
 * PORTABLE FORM of the work, not the place it lives. `di save` therefore never
 * means "flush", it means "give me a copy I can carry".
 */

/** The bundle tool, shipped inside the runtime, run against this install's data. */
const runBundleTool = async (home, toolArgs, { verbose = false } = {}) => {
    const script = path.join(currentVersionDir(home), 'scripts', 'space-bundle.mjs')
    if (!fs.existsSync(script)) {
        fail('this install predates di save/open — run `di update` first.')
        return 1
    }
    const child = spawn(node.nodeBinary(home), [script, ...toolArgs], {
        stdio: verbose ? 'inherit' : ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, DATA_ROOT: paths(home).data }
    })
    let output = ''
    if (!verbose) {
        child.stdout?.on('data', (chunk) => { output += chunk })
        child.stderr?.on('data', (chunk) => { output += chunk })
    }
    const code = await new Promise(resolve => child.on('exit', resolve))
    if (code !== 0 && !verbose) process.stderr.write(output.replace(/^\[space-bundle\] /gm, '  '))
    return code
}

const cmdSave = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const spaceId = args._[1]
    if (!spaceId) {
        fail('which space? — di save my-space')
        const port = resolvePort(home)
        const names = await spaceNames(port)
        if (names.length) say(ui.spacesHere(names))
        process.exitCode = 1
        return
    }
    const out = path.resolve(args.flags.out || `${spaceId}.diiii`)
    // Reading, not writing: the server can stay up and the artist can keep
    // working while a copy is taken.
    const code = await runBundleTool(home, ['export', spaceId, '--out', out], { verbose: Boolean(args.flags.verbose) })
    if (code !== 0) { fail(`could not save ${spaceId} — run again with --verbose`); process.exitCode = 1; return }
    let size = null
    try { size = humanSize((await fsp.stat(out)).size) } catch { /* printed without it */ }
    say(ui.saved(spaceId, out, size))
}

/**
 * The door the browser's "Open a file" uses — POST /api/spaces/bundle, which
 * hands the file to the same bundle tool. A running server imports in place;
 * nobody else on this machine notices.
 *
 * The file is streamed, not read into memory: a .diiii can be hundreds of MB.
 * The server caps what it takes over the wire (MAX_UPLOAD_MB) and answers 413
 * — or, when the cap trips mid-stream, drops the connection before any answer
 * — so both come back as `tooLarge` and the caller takes the path with no cap.
 */
const openThroughServer = async ({ home, port, file, as }) => {
    const form = new FormData()
    form.append('bundle', await fs.openAsBlob(file), path.basename(file))
    if (as) form.append('as', as)
    try {
        const response = await fetch(`${apiBase(home, port)}/api/spaces/bundle`, { method: 'POST', body: form })
        const body = await response.json().catch(() => ({}))
        if (response.ok) return { ok: true, spaceId: body?.spaceId || null }
        if (response.status === 413) return { ok: false, tooLarge: true }
        return { ok: false, error: body?.error || `the server answered ${response.status}` }
    } catch (error) {
        if (await alive(home, port)) return { ok: false, tooLarge: true }
        return { ok: false, error: String(error?.message || error) }
    }
}

/** Above this a file goes in parts. 90 MB: under the 100 MB a proxy takes per request. */
const openToSingleMax = () => Number(process.env.DI_OPEN_TO_SINGLE_MAX_BYTES) || 90 * 1024 * 1024
const OLD_SERVER_LIMIT_MB = 100

/**
 * The file in parts (scripts/di/partsUpload.mjs, shared with `propose`): this
 * adds the words `di open` says while it goes.
 */
const sendInParts = (options) => uploadInParts({ ...options, say: (line) => say(style.dim(line)), words: ui, olderMb: OLD_SERVER_LIMIT_MB })

/**
 * `di open FILE --to URL` — the same file, into ANOTHER di.iiii. Same rules as
 * `di move --from`: the address's own /serverXR, the token from stdin
 * (`--token -`), else DI_TOKEN, else the login `di login --to URL` stored for
 * that very address. There is no local fallback here: a file too big for that
 * di.iiii's wire is said so, never opened on this machine instead.
 */
const openOnAnother = async (args, resolved) => {
    const target = resolveTarget({ to: args.flags.to })
    if (target.error) { fail(target.error); process.exitCode = 1; return }
    const { site, base, host } = target
    // A token in clear text over http is a leak; only this machine may use it.
    const hostname = new URL(site).hostname
    if (new URL(site).protocol !== 'https:' && hostname !== 'localhost' && !hostname.endsWith('.localhost')) {
        fail(ui.openToNeedsHttps(site)); process.exitCode = 1; return
    }
    let token
    let how
    if (args.flags.token === '-') { token = (await readStdin()).trim(); how = ui.openToTokenFrom('stdin', host) }
    else {
        token = moveToken({ from: site, env: process.env })
        how = String(process.env.DI_TOKEN || '').trim() ? ui.openToTokenFrom('DI_TOKEN', host) : ui.openToLoginFor(host)
    }
    if (!token) { fail(ui.openToSignIn(site)); process.exitCode = 1; return }
    const name = path.basename(resolved)
    try {
        const size = fs.statSync(resolved).size
        const headers = withUserAgent({ Authorization: `Bearer ${token}` })
        const timeout = () => AbortSignal.timeout(Number(process.env.DI_OPEN_TO_TIMEOUT_MS) || 30 * 60 * 1000)
        let response = null
        let body = {}
        // Over one safe request (Cloudflare refuses a body over 100 MB): in parts.
        if (size > openToSingleMax()) {
            const sent = await sendInParts({ base, headers, resolved, name, size, host, as: args.flags.as, timeout })
            if (sent.fallback) { /* an older server: the one POST below, if the file fits it */ }
            else if (sent.stop) { fail(sent.stop); fail(ui.openToNothing(name, host)); process.exitCode = 1; return }
            else { response = sent.response; body = sent.body }
        }
        if (!response) {
            const form = new FormData()
            form.append('bundle', await fs.openAsBlob(resolved), name)
            if (args.flags.as) form.append('as', String(args.flags.as))
            say(style.dim(ui.openToSending(size, host)))
            response = await fetch(`${base}/api/spaces/bundle`, { method: 'POST', headers, body: form, signal: timeout() })
            body = await response.json().catch(() => ({}))
        }
        if (response.ok) {
            const id = body?.spaceId || args.flags.as || name.replace(/\.diiii$|\.space-bundle\.tar\.gz$/, '')
            say(ui.opened(id, `${site}/${id}`))
            say(`  ${how}`)
            return
        }
        if (body?.error === 'not_through_cli') {
            // A policy refusal, not a missing login: signing in again does not fix it.
            fail([body.reason, body.rule].filter(Boolean).join(' — ') || 'this di.iiii does not take this from the command line')
        } else if ((response.status === 401 || response.status === 403) && (body?.code === 'auth_required' || body?.error === 'auth_required')) {
            fail(ui.openToSignIn(site))
        } else if (body?.code === 'space_exists') {
            fail(`${body.error || 'a space of that name is already there'}`)
            fail(ui.openToTryAs(args._[1], site))
        } else if (response.status === 413) {
            fail(ui.openToTooLarge(name, host))
        } else {
            fail(body?.error || `${host} answered ${response.status}`)
        }
    } catch (error) {
        if (error?.name === 'TimeoutError' || error?.name === 'AbortError') fail(ui.openToTimedOut(host))
        else fail(`${String(error?.message || error)} — ${ui.openToDropped(host)}`)
    }
    fail(ui.openToNothing(name, host))
    process.exitCode = 1
}

const cmdOpenFile = async (args, file) => {
    if (args.flags.to !== undefined || args.flags.token === '-') {
        if (args.flags.to === undefined) { fail(ui.openToNeedsAddress()); process.exitCode = 1; return }
        const resolvedTo = path.resolve(file)
        if (!fs.existsSync(resolvedTo)) { fail(`no such file: ${resolvedTo}`); process.exitCode = 1; return }
        await openOnAnother(args, resolvedTo)
        return
    }
    const home = HOME()
    if (!requireInstalled(home)) return
    const resolved = path.resolve(file)
    if (!fs.existsSync(resolved)) { fail(`no such file: ${resolved}`); process.exitCode = 1; return }

    const port = resolvePort(home)
    const was = await howItStands(home, port)
    const named = args.flags.as || path.basename(resolved).replace(/\.diiii$|\.space-bundle\.tar\.gz$/, '')

    // A running server takes the file through its own API, the way the
    // browser does. Stopping it would close every tab open on this machine for
    // an import the server does in place. Two cases still need the stop below:
    // --force, because the space being replaced may be open in one of those
    // tabs; and a file the server will not take over the wire.
    if (was.up && !args.flags.force) {
        const result = await openThroughServer({ home, port, file: resolved, as: args.flags.as })
        if (result.ok) {
            const opened = result.spaceId || named
            say(ui.opened(opened, `${await ownBase(home, port)}/${opened}`))
            return
        }
        if (!result.tooLarge) {
            fail(result.error)
            fail(ui.openedNothing(path.basename(resolved)))
            process.exitCode = 1
            return
        }
        say(ui.tooLargeForWire(path.basename(resolved)))
    } else if (was.up) {
        say(ui.forceStops())
    }

    // Nothing is running, or the file needs the server out of the way:
    // import against the database directly, and put the server back if it was
    // up — the artist asked to open a file, not to manage a server.
    // `was` was asked before the stop: a `--lan` start comes back as a `--lan`
    // start, or the phones in the room drop silently on the restart.
    if (was.up) { try { await runnerFor(home).stop({ home }) } catch { /* already down */ } }

    const toolArgs = ['import', resolved]
    if (args.flags.as) toolArgs.push('--as', args.flags.as)
    if (args.flags.force) toolArgs.push('--force')
    // A forced replace that removes media is refused by the tool unless it is
    // told the exact count (it prints the number). Passed through as given.
    if (args.flags['accept-loss'] !== undefined) toolArgs.push('--accept-loss', String(args.flags['accept-loss']))
    const code = await runBundleTool(home, toolArgs, { verbose: Boolean(args.flags.verbose) })

    if (was.up) await bringBack(was)
    if (code !== 0) {
        // The tool has already said what was wrong — a space of that name
        // already here, or a file from a newer di.iiii — and said it in its own
        // words, which are better than a summary of them. But the server's
        // restart banner printed after that, so the last thing on screen would
        // otherwise be "di.iiii is running" on a run that opened nothing.
        fail(ui.openedNothing(path.basename(resolved)))
        process.exitCode = 1
        return
    }
    say(ui.opened(named, `${await ownBase(home, resolvePort(home))}/${named}`))
}

const cmdNew = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const name = args._.slice(1).join(' ').trim()
    if (!name) { fail('what should it be called? — di new "my show"'); process.exitCode = 1; return }

    // Through the API rather than straight into the database: the server owns
    // what a legal space id is, which words are reserved, and what a new space
    // starts out containing. A second implementation here would drift from it.
    const port = resolvePort(home)
    if (!(await ownAlive(home, port))) {
        await cmdUp({ _: [], flags: { 'no-open': true } })
        // cmdUp said why and set the exit code (port held by another program): stop here
        // instead of sending this install's request to a stranger's server.
        if (process.exitCode || !(await ownAlive(home, port))) return
    }
    try {
        // Continue, never recreate (N1880): the server answers space_exists_similar
        // when a space with the same stem is already here; only --new-anyway "<why>" goes on.
        if (args.flags['new-anyway'] !== undefined && !reasonFromFlags(args.flags)) {
            fail('--new-anyway needs a reason — di new "my show" --new-anyway "why a second space"')
            process.exitCode = 1
            return
        }
        const made = await createSpace({
            base: apiBase(home, port),
            label: name,
            newAnyway: reasonFromFlags(args.flags),
            how: `${CMD} move PROJECT --to <space>`
        })
        if (made.status === 'continue') { fail(made.message); process.exitCode = EXIT_CONTINUE; return }
        if (made.status === 'error') { fail(made.error); process.exitCode = 1; return }
        const id = made.space?.id || name
        say(ui.made(id, `${await ownBase(home, port)}/${id}`))
    } catch (error) {
        fail(String(error?.message || error))
        process.exitCode = 1
    }
}

/**
 * `di move PROJECT --to SPACE` — move a project into another space.
 *
 * Through the server's own route (POST /api/projects/:id/move), never the
 * database: the server owns who may do it (an admin, or the owner of both
 * spaces), what a clash is, and the all-or-nothing order of the files and the
 * row. Here by default means THIS install; `--from URL` aims it at another
 * di.iiii, with a token read from DI_TOKEN or from stdin (`--token -`), never
 * from an argument that a process list would show.
 */
const cmdMove = async (args) => {
    const project = args._[1]
    const to = args.flags.to
    const from = args.flags.from
    if (!project || !to || to === true) {
        fail(`which project, and into which space? — ${CMD} move my-project --to other-space  (add --dry-run to look first)`)
        process.exitCode = 1
        return
    }
    let base
    const headers = { 'Content-Type': 'application/json' }
    if (from && from !== true) {
        base = `${String(from).replace(/\/+$/, '')}/serverXR`
        // stdin, else DI_TOKEN, else the login `di login` stored for that very address
        const token = args.flags.token === '-' ? (await readStdin()).trim() : moveToken({ from, env: process.env })
        if (token) headers.Authorization = `Bearer ${token}`
    } else {
        const home = HOME()
        if (!requireInstalled(home)) return
        const port = resolvePort(home)
        if (!(await ownAlive(home, port))) { await sayNotRunning(home, port); return }
        base = apiBase(home, port)
    }
    const dryRun = Boolean(args.flags['dry-run'])
    try {
        const response = await fetch(`${base}/api/projects/${encodeURIComponent(project)}/move`, {
            method: 'POST',
            // `--from` aims this at another di.iiii: it says who it is there too (userAgent.mjs).
            headers: withUserAgent(headers),
            body: JSON.stringify({ toSpace: to, unpublish: Boolean(args.flags.unpublish), dryRun })
        })
        const body = await response.json().catch(() => ({}))
        if (!response.ok) { fail(body?.error || `could not move "${project}" (${response.status})`); process.exitCode = 1; return }
        say(dryRun
            ? `would move "${body.projectId}" from ${body.fromSpaceId} into ${body.toSpaceId} — nothing changed (--dry-run)`
            : `moved "${body.projectId}" from ${body.fromSpaceId} into ${body.toSpaceId} — the stable link is ${body.stableLink}`)
        if (body.wasPublished) say(`  ${body.fromSpaceId} no longer shows it as its front door`)
    } catch (error) {
        fail(String(error?.message || error))
        process.exitCode = 1
    }
}

/** `di post draft|show|send|channels` — the share door; same address and login rules as `di move`. */
const cmdPost = async (args) => {
    const from = args.flags.from
    const headers = {}
    let base
    if (from && from !== true) {
        base = `${String(from).replace(/\/+$/, '')}/serverXR`
        const token = args.flags.token === '-' ? (await readStdin()).trim() : moveToken({ from, env: process.env })
        if (token) headers.Authorization = `Bearer ${token}`
    } else {
        const home = HOME()
        if (!requireInstalled(home)) return
        const port = resolvePort(home)
        if (!(await ownAlive(home, port))) { await sayNotRunning(home, port); return }
        base = apiBase(home, port)
    }
    process.exitCode = await runPost(args, { base, headers: withUserAgent(headers), say, fail })
}

const cmdSpaces = async () => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const port = resolvePort(home)
    if (!(await ownAlive(home, port))) { await sayNotRunning(home, port); return }
    try {
        const response = await fetch(`${apiBase(home, port)}/api/spaces`)
        const body = await response.json()
        const spaces = (body?.spaces || []).map((space) => space.id)
        say(spaces.length ? ui.spacesHere(spaces) : ui.noSpacesYet())
    } catch {
        fail('could not ask this di.iiii what it has.')
        process.exitCode = 1
    }
}

const cmdLogs = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const runner = runnerFor(home)
    if (args.flags.f || args._.includes('-f')) {
        const child = runner.followLog(home)
        await new Promise(resolve => child.on('exit', resolve))
        return
    }
    say(await runner.readLog(home, 200))
}

const cmdWhere = async () => {
    const home = HOME()
    const p = paths(home)
    const runner = runnerFor(home)
    const port = resolvePort(home)
    // Asked of the running server, not read from a file — there is no file:
    // `--lan` is per start.
    const running = await ownAlive(home, port)
    const reach = running ? await probeReach(home, port) : null
    say([
        `app    ${currentVersionDir(home) || style.dim('not installed')}`,
        `work   ${isInstalled(home) ? runner.describe(home).dataDir : p.data}`,
        `di     ${p.shim}`,
        `reach  ${reach ? reachText(reach, port) : style.dim(running ? 'running' : 'not running')}`
    ].join('\n'))
}

/**
 * Must work when nothing is installed — an artist who cannot get a report
 * because the report needs an install has no way back.
 */
const cmdDoctor = async () => {
    const home = HOME()
    const probes = await probeAll({ home })
    const keeper = await keeperStatus(home)
    const ndi = await ndiStatus(home)
    const decision = decideMode(probes)
    const tick = (ok) => (ok ? style.cyan('ok  ') : style.dim('--  '))

    say([
        `${tick(probes.dockerRunning)}docker        ${probes.dockerRunning ? 'running' : 'not running'}`,
        `${tick(probes.imagesPullable)}images        ${probes.imagesPullable ? 'pullable' : 'not public — docker path skipped'}`,
        `${tick(Boolean(probes.systemNode))}node (system) ${probes.systemNode || 'none'}`,
        `${tick(Boolean(probes.vendoredNode))}node (di)     ${probes.vendoredNode || 'none'}`,
        `${tick(probes.canReachNodeOrg)}nodejs.org    ${probes.canReachNodeOrg ? 'reachable' : 'unreachable'}`,
        '',
        `${tick(isInstalled(home))}installed     ${installedVersion(home) || 'no'}`,
        `${tick(keeper.installed)}keeper        ${keeper.installed ? `${MODEL.name}${keeper.running ? ` — answering on ${keeper.port}` : ' — not running'}` : `not fetched — ${CMD} keeper get`}`,
        `${tick(ndi.installed)}ndi           ${ndi.installed ? `${ndi.version}${ndi.wired ? '' : ' — di.env points elsewhere'}` : (ndi.supported ? `not fetched — ${CMD} ndi get` : `no runtime for ${ndi.platform}`)}`,
        `${tick(true)}home          ${home}`,
        '',
        decision.mode === 'none'
            ? ui.noRuntime()
            : style.dim(`would run in ${decision.mode} mode — ${decision.reason}`)
    ].join('\n'))
}

const cmdBackup = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const versionDir = currentVersionDir(home)
    const script = path.join(versionDir, 'scripts', 'install-bundle.mjs')
    const stamp = new Date().toISOString().slice(0, 10)
    const out = path.resolve(args.flags.out || `di-backup-${stamp}.tar.gz`)

    const child = spawn(node.nodeBinary(home), [script, 'export', '--out', out], {
        stdio: args.flags.verbose ? 'inherit' : 'ignore',
        env: { ...process.env, DATA_ROOT: paths(home).data }
    })
    const code = await new Promise(resolve => child.on('exit', resolve))
    if (code !== 0) { fail('backup failed — run again with --verbose'); process.exitCode = 1; return }

    let size = null
    try { size = humanSize((await fsp.stat(out)).size) } catch { /* printed without it */ }
    // What the line says is inside is read off the data root, by the same two
    // facts install-bundle.mjs packs by: a show file, a chat folder with
    // something in it. Saying "your whole di.iiii" was the lie this replaces.
    const data = paths(home).data
    say(ui.backed(out, size, {
        lightShow: fs.existsSync(path.join(data, 'lighting', 'show.json')),
        agentChat: hasFiles(path.join(data, 'agent-chat'))
    }))
}

const hasFiles = (dir) => {
    try {
        return fs.readdirSync(dir, { withFileTypes: true }).some((entry) =>
            entry.isFile() || (entry.isDirectory() && hasFiles(path.join(dir, entry.name))))
    } catch {
        return false
    }
}

const cmdRestore = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return

    // `di restore --snapshot [name]` — the automatic copies, taken before an
    // update that changes how work is stored. Listed rather than guessed at:
    // restoring the wrong one is a bad afternoon, and the names carry dates.
    if (args.flags.snapshot !== undefined) {
        const snapshots = listSnapshots(home)
        const wanted = typeof args.flags.snapshot === 'string' ? args.flags.snapshot : args._[1]
        if (!wanted) { say(ui.snapshotList(snapshots)); return }
        const found = snapshots.find((entry) => entry.name === wanted)
        if (!found) {
            fail(`no snapshot called "${wanted}".`)
            say(ui.snapshotList(snapshots))
            process.exitCode = 1
            return
        }
        say(ui.restoreWarning(paths(home).data))
        if (!args.flags.yes) { say(style.dim('add --yes when you are sure.')); return }
        try { await runnerFor(home).stop({ home }) } catch { /* already down */ }
        await restoreSnapshot({ home, dir: found.dir })
        say(ui.snapshotRestored(found.name))
        return
    }

    const file = args._[1]
    if (!file) { fail('which file? — di restore my-backup.tar.gz'); process.exitCode = 1; return }

    say(ui.restoreWarning(paths(home).data))
    if (!args.flags.yes) { say(style.dim('add --yes when you are sure.')); return }

    // Out of the way first, like the snapshot path above. A running lighting
    // desk holds its show in memory and writes it back on the next change, so
    // a show restored underneath it would last until the first fader move.
    const was = await howItStands(home, resolvePort(home))
    if (!was.up && await heldByStranger(home, resolvePort(home))) say(ui.portTaken(resolvePort(home), await freePortNear(resolvePort(home))))
    if (was.up) { try { await runnerFor(home).stop({ home }) } catch { /* already down */ } }

    const versionDir = currentVersionDir(home)
    const script = path.join(versionDir, 'scripts', 'install-bundle.mjs')
    const child = spawn(node.nodeBinary(home), [script, 'import', path.resolve(file), '--force'], {
        stdio: 'inherit',
        env: { ...process.env, DATA_ROOT: paths(home).data }
    })
    const code = await new Promise(resolve => child.on('exit', resolve))
    if (was.up) await bringBack(was)
    process.exitCode = code === 0 ? 0 : 1
}

const cmdUninstall = async (args) => {
    const home = HOME()
    const p = paths(home)
    // BEFORE anything is deleted. The autostart entry `di stage join` wrote
    // lives OUTSIDE DI_HOME — a scheduled task, a LaunchAgent, a systemd user
    // unit — so removing the install first would leave an entry pointing at a
    // CLI that no longer exists, waking up at every login forever.
    if (isStageMachine(home)) {
        const left = await leaveStage({ home })
        if (left.ok) say(ui.stageLeft(left.done, false))
    }
    if (isInstalled(home)) { try { await runnerFor(home).stop({ home }) } catch { /* already down */ } }
    // The systemd unit lives outside DI_HOME too, and names this install's
    // `current` — left behind it would restart nothing, forever, at every login.
    if (readState(home).service) { try { await removeService({ home }) } catch { /* reported by systemctl itself */ } }

    // credentials.json holds live editor keys — secrets are not "your work"
    // and must not outlive the install that minted their links
    // The keeper goes with it: a fetched model is a component like the node
    // runtime, not the artist's work, and leaving 859 MiB behind after an
    // uninstall is not a kindness.
    for (const target of [p.versions, p.current, p.previous, p.bin, p.runtime, p.run, p.state, p.env, p.credentials, keeperPaths(home).root, chatPaths(home).root, ndiPaths(home).root]) {
        await fsp.rm(target, { recursive: true, force: true })
    }
    if (args.flags['with-data']) {
        await fsp.rm(p.data, { recursive: true, force: true })
        say('removed di.iiii, and your work with it.')
        return
    }
    say(ui.uninstalled(p.data))
}

// Every option `di update` reads. Add a new one here too, or it is refused.
const UPDATE_FLAGS = new Set(['channel', 'from', 'rollback', 'force', 'allow-downgrade', 'auto', 'verbose'])
// The first thing on the line it does not know, as typed, or null. A stray word counts too
// (`-h` and `check` arrive as words): whoever typed it did not ask for an install.
const unknownUpdateOption = (args) => {
    const flag = Object.keys(args.flags).find((name) => !UPDATE_FLAGS.has(name))
    return flag === undefined ? (args._[1] ?? null) : `--${flag}`
}

// One update at a time per install: the timer and a hand `di update` (or --from) both read the
// running version first and flip `current` last, so two at once could put the older build back.
const cmdUpdate = async (args) => {
    // Looked at before anything else: `di update --check` and `di update -h` used to install.
    const unknown = unknownUpdateOption(args)
    if (unknown) {
        fail(`no such option: ${unknown}. Nothing was installed. di update takes: ${[...UPDATE_FLAGS].map((flag) => `--${flag}`).join(', ')}`)
        process.exitCode = 1
        return
    }
    // `di update --from` with the file forgotten used to install the newest build instead.
    const empty = ['from', 'channel'].find((name) => name in args.flags && !args.flags[name])
    if (empty) {
        fail(`--${empty} needs a value after it. Nothing was installed.`)
        process.exitCode = 1
        return
    }
    const home = HOME()
    if (!requireInstalled(home)) return
    // The timer never waits (its next tick comes in 5 minutes); a hand update queues behind the
    // running one (one install queue, 2026-12-07) and says what happened, instead of failing.
    const before = installedVersion(home)
    let saidMinute = 0
    const lock = args.flags.auto ? await takeUpdateLock({ home }) : await waitForUpdateLock({
        home,
        onWait: (holder) => say(`another install is running (pid ${holder?.pid ?? '?'} since ${holder?.at ?? '?'}) — waiting for it to finish (at most 20 min), then this one goes on`),
        onTick: (waitedMs) => { const m = Math.floor(waitedMs / 60000); if (m > saidMinute) { saidMinute = m; say(`still waiting for the other install (${m} of 20 min)`) } }
    })
    if (!lock.ok) {
        const text = `another install is running (pid ${lock.holder?.pid ?? '?'} since ${lock.holder?.at ?? '?'}; lock file ${lock.file})`
        if (args.flags.auto) say(`held: ${text} — trying again next tick`)
        else { fail(`${text} — still running after ${Math.round((lock.waitedMs || 0) / 60000)} min; nothing was changed by this one`); process.exitCode = 1 }
        return
    }
    if (lock.waited && installedVersion(home) !== before) say(`joined: the install that was running moved ${before} to ${installedVersion(home)}${args.flags.rollback ? '; --rollback now goes back from that one' : args.flags.from ? '; now installing your file over it' : '; now checking for anything newer'}`)
    else if (lock.waited) say('the other install is done; this one goes on')
    try { await cmdUpdateLocked(args, home) } finally { await lock.release() }
}

const cmdUpdateLocked = async (args, home) => {
    const verbose = Boolean(args.flags.verbose)
    const from = installedVersion(home)
    // --channel for this run; otherwise the one `di channel` remembered.
    const channel = args.flags.channel || readState(home).channel || DEFAULT_CHANNEL
    if (!isChannel(channel)) {
        fail(`no such channel: ${channel} — one of ${CHANNELS.join(', ')}`)
        process.exitCode = 1
        return
    }

    if (args.flags.rollback) {
        // Going back to a build that cannot read the data it is going back TO
        // is the failure this whole arrangement exists for. Say it before
        // moving anything, and name the snapshot that fixes it.
        const p = paths(home)
        const previousDir = fs.existsSync(p.previous) ? fs.realpathSync(p.previous) : null
        const dataSchema = dataSchemaVersion(home)
        const targetSchema = previousDir ? buildSchemaVersion(previousDir) : null
        if (dataSchema !== null && targetSchema !== null && targetSchema < dataSchema) {
            const snapshots = listSnapshots(home)
            fail(ui.rollbackCrossesSchema(dataSchema, targetSchema, snapshots[0]?.name || null))
            process.exitCode = 1
            return
        }
        const to = await rollback({ home })
        say(to ? ui.rolledBack(to) : ui.noPrevious())
        if (!to) process.exitCode = 1
        return
    }

    let release
    let decision = null
    try {
        // --from is the venue case: a machine with no network, an artifact on a
        // USB stick. It skips the feed entirely, and with it the "is this newer"
        // question — someone who names a file has chosen that file.
        if (args.flags.from) {
            release = await releaseFromFile(args.flags.from)
            const warning = await fileUpdateWarning({
                fileVersion: release.version,
                channel,
                autoOn: autoupdate.statusOf({ home }).active,
                hubReader: () => hubCommit({ hub: hubUrl(readState(home)), version: from, timeoutMs: 8000 })
            })
            if (warning) say(warning)
        } else if (channel === 'dev') {
            // The dev channel is the hub's own commit, not "newest": an install
            // must not run ahead of or behind dev.diiii.xyz.
            const picked = await devRelease({ hub: hubUrl(readState(home)), installed: from })
            if (picked.current) { say(ui.upToDate(from)); return }
            if (!picked.release) { say(picked.pending); return }
            release = picked.release
            // The hub can serve an OLDER commit than the one running (a file install ran ahead of it, 2026-11-26).
            // The timer (`--auto`) never steps back by itself; a hand `di update` warns and goes on.
            decision = await decideDevUpdate({
                installedVersion: from,
                runningCommit: runningCommitOf(home),
                targetVersion: release.version,
                auto: Boolean(args.flags.auto),
                allowDowngrade: Boolean(args.flags['allow-downgrade']),
                order: cachedOrder({ read: () => readState(home).orderCache, write: (orderCache) => writeState(home, { orderCache }) })
            })
            if (decision.action === 'hold') { say(decision.note); return }
            if (decision.note) say(style.dim(`note: ${decision.note}`))
        } else {
            release = await latestRelease()
        }
    } catch (error) {
        fail(String(error.message || error))
        process.exitCode = 1
        return
    }
    if (release.version === from) { say(ui.upToDate(from)); return }
    // A machine can be AHEAD of the release feed — a build installed from a
    // file, an rc, a test install. "Not the same version" is not "newer", and
    // walking someone backwards is not an update.
    // Dev builds are matched to the hub by commit, not ordered by version; their
    // order comes from the commits (decideDevUpdate above), and the timer never steps back.
    if (!args.flags.from && channel !== 'dev' && !isNewerVersion(release.version, from) && !args.flags.force) {
        say(ui.aheadOfRelease(from, release.version))
        return
    }

    say(ui.installing(release.version))
    let staged
    try {
        staged = await stageVersion({ home, release, verbose })
        // The rehearsal: the new build opens a COPY of the artist's own data and
        // runs its migrations there. An empty scratch directory only ever proved
        // the binary starts, which is not what an update risks. The copy is
        // thrown away on every path, success or not; the real database is
        // migrated afterwards, by the build that has now proved it can.
        await withRehearsal({ home }, async (rehearsal) => {
            if (rehearsal) say(ui.rehearsing())
            const healthy = await smokeTest({
                home,
                versionDir: staged.partialDir,
                nodeBinary: node.nodeBinary(home),
                dataRoot: rehearsal
            })
            if (!healthy) {
                throw new Error(rehearsal
                    ? 'the new version could not open your work — nothing has been changed'
                    : 'the new version did not answer on a test port')
            }
        })
    } catch (error) {
        // Nothing has been stopped and `current` has not moved, so the artist
        // is exactly where they were — say so plainly rather than leaving them
        // to wonder what state their work is in.
        if (staged?.partialDir) await fsp.rm(staged.partialDir, { recursive: true, force: true })
        fail(String(error.message || error))
        say(ui.updateFailed(from))
        process.exitCode = 1
        return
    }

    // Another install must not have moved `current` while this one downloaded (the lock makes it rare; this makes it loud).
    const movedUnderUs = () => installedVersion(home) !== from
    if (movedUnderUs()) {
        await fsp.rm(staged.partialDir, { recursive: true, force: true }).catch(() => {})
        fail(`another install changed ${from} to ${installedVersion(home)} while this update was staging — nothing has been changed`)
        process.exitCode = 1
        return
    }
    // The timer read the desk at the start of its tick; staging takes minutes. Look again right before the
    // stop: a desk that lit up meanwhile keeps its light (review 2026-12-07, topic 12).
    if (args.flags.auto) {
        const live = autoupdate.deskLit(await autoupdate.readDeskSummary({ port: resolvePort(home), name: readCert(home)?.name || null }))
        if (live.lit) {
            await fsp.rm(staged.partialDir, { recursive: true, force: true }).catch(() => {})
            say(`held-live: ${live.why} — it lit up while this update was staging; nothing has been changed, trying again next tick`)
            return
        }
    }
    const runner = runnerFor(home)
    const was = await howItStands(home, resolvePort(home))
    if (!was.up && await heldByStranger(home, resolvePort(home))) say(ui.portTaken(resolvePort(home), await freePortNear(resolvePort(home))))
    try { await runner.stop({ home }) } catch { /* already down */ }

    // After the server has stopped (its last write is in the file), before the flip:
    // if this update moves the schema, `--rollback` alone cannot undo it, so the
    // way back has to exist first.
    const dataSchema = dataSchemaVersion(home)
    const nextSchema = buildSchemaVersion(staged.partialDir)
    const movesSchema = dataSchema !== null && nextSchema !== null && nextSchema > dataSchema
    if (movesSchema) {
        try {
            const snapshot = await snapshotData({ home, label: `before-${release.version}` })
            if (snapshot) say(ui.snapshotTaken(snapshot))
        } catch (error) {
            // No way back, so no update: the old version is still `current`; bring it back up.
            await fsp.rm(staged.partialDir, { recursive: true, force: true }).catch(() => {})
            fail(`could not save a snapshot of your work first — nothing has been changed: ${String(error.message || error)}`)
            say(ui.updateFailed(from))
            process.exitCode = 1
            if (was.up) await bringBack(was)
            return
        }
    }

    if (movedUnderUs()) {
        await fsp.rm(staged.partialDir, { recursive: true, force: true }).catch(() => {})
        fail(`another install changed ${from} to ${installedVersion(home)} while this update was stopping the server — nothing has been changed`)
        process.exitCode = 1
        if (was.up) await bringBack(was)
        return
    }
    await activate({ home, ...staged, version: release.version, mode: readState(home).mode })
    // A step back is written down only once it has happened (a failed install logs nothing).
    if (decision?.stepsBack) await autoupdate.logLine({ home, outcome: 'downgrade-allowed', detail: `${decision.note} (${args.flags.auto ? 'timer' : 'hand'})` })
    await pruneVersions({ home, keep: [release.version, from].filter(Boolean) })

    await writeState(home, { lastUpdate: { at: new Date().toISOString(), from, to: release.version, channel: args.flags.from ? 'file' : channel } })
    say(ui.updated(from, release.version))
    if (was.up) await bringBack(was)
}

/**
 * Connect one local space to the same space on an online di.iiii.
 *
 * Writes two local files and nothing else: the key into credentials.json
 * (0600), and an empty ledger whose null cursors make every later audit
 * answer "unknown" until a real sync establishes a baseline. The key is
 * verified against the remote before either write — including that the remote
 * can serve a verbatim scene, because a peer that cannot is one no future
 * sync may safely copy from.
 */
const cmdLink = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const spaceId = args._[1]
    if (!spaceId) { fail(`which space? — ${CMD} link my-space --remote https://dev.diiii.xyz`); process.exitCode = 1; return }
    const remote = args.flags.remote
    if (!remote) { fail(`where is it online? — add --remote <url>`); process.exitCode = 1; return }
    const key = args.flags.key || await promptSecret(ui.askForKey())
    if (!key) { fail('a sync key is required — mint one in the space settings online'); process.exitCode = 1; return }

    say(ui.checkingKey())
    const verified = await verifyLink({ remote, spaceId, key })
    if (!verified.ok) {
        fail(ui.linkRefused(verified.reason, spaceId))
        process.exitCode = 1
        return
    }

    writeLink(home, spaceId, { remote: verified.base, key })
    const installId = await ensureInstallId(home)
    if (!readLedger(home, verified.base, spaceId)) {
        writeLedger(home, verified.base, spaceId, createLedger({ installId, remote: verified.base, spaceId }))
    }
    say(ui.linked(spaceId, verified.base))
}

/**
 * The audit `di sync <space>` — reads both sides, prints what it can prove,
 * and writes NOTHING. There is no default direction because there is no
 * correct one; --push/--pull are later PRs and each will refuse every case
 * this report marks unprovable.
 */
const cmdSync = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const spaceId = args._[1]
    if (!spaceId) { fail(`which space? — ${CMD} sync my-space`); process.exitCode = 1; return }

    const link = readLink(home, spaceId)
    if (!link) { say(ui.notLinked(spaceId)); process.exitCode = 1; return }

    const port = resolvePort(home, args.flags.port)
    const local = (await ownAlive(home, port))
        ? await gatherLocalSide({ port, spaceId, token: link.key })
        : { reachable: false }
    const remote = await gatherSide({ base: link.remote, spaceId, token: link.key })
    const ledger = readLedger(home, link.remote, spaceId)

    const audit = buildSyncAudit({ local, remote, ledger })
    say(ui.syncReport({ spaceId, remote: link.remote, local, remote_: remote, audit }))
    if (audit.refusals.length) process.exitCode = 1
}

// A terminal hands over one line at a time. `pasteMs` waits that long for the rest of a paste, so a
// second line is read here and does not run in the shell afterwards. Ctrl-D answers with nothing.
const promptSecret = (question, { pasteMs = 0 } = {}) => new Promise((resolve) => {
    process.stdout.write(question)
    const chunks = []
    let timer = null
    const finish = () => {
        process.stdin.off('data', take)
        process.stdin.off('end', ended)
        process.stdin.pause()
        resolve(String(Buffer.concat(chunks)).trim())
    }
    const take = (data) => {
        chunks.push(data)
        clearTimeout(timer)
        if (pasteMs) timer = setTimeout(finish, pasteMs)
        else finish()
    }
    const ended = () => {
        clearTimeout(timer)
        process.stdout.write('\n')
        finish()
    }
    process.stdin.on('data', take)
    process.stdin.once('end', ended)
    process.stdin.resume()
})

// `di version` prints the label: the base version plus +<id> per overlay in the live release's PATCHES (hot swaps,
// scripts/show/hot-swap.mjs). `--json` adds the overlays, for GO and checkpoints. installedVersion() stays the base.
const cmdVersion = (args) => {
    const v = versionLabel(HOME())
    if (args?.flags?.json) { say(JSON.stringify(v ? { label: v.label, base: v.base, overlays: v.overlays, dir: v.dir } : { installed: false }, null, 2)); return }
    say(v?.label || 'not installed')
}

// `di mcp` — hand this di.iiii to an agent.
//
// Not a server you leave running: an MCP client starts it, speaks to it over
// stdin, and it dies with the conversation. Public moves are refused unless
// DI_MCP_ALLOW_PUBLIC=1 is in the environment the client launched it with, so
// the decision to let an agent publish is made once, by a person, outside the
// conversation that would ask for it.
const cmdMcp = async (args) => {
    if (args.flags.help) { say(ui.mcpUsage()); return }
    // The installed SDK first — it is the one that matches the server it will
    // talk to and the release.json it introduces itself with. Then beside
    // cli/ (an install run some other way), then two levels up (a checkout).
    const here = path.dirname(fileURLToPath(import.meta.url))
    const installed = currentVersionDir(HOME())
    const candidates = [
        installed ? path.join(installed, 'sdk', 'mcp.mjs') : null,
        path.join(here, '..', 'sdk', 'mcp.mjs'),
        path.join(here, '..', '..', 'sdk', 'mcp.mjs')
    ].filter(Boolean)
    const entry = candidates.find((p) => fs.existsSync(p))
    if (!entry) { fail('this di.iiii has no sdk/ — it was packed before `di mcp` existed'); process.exitCode = 1; return }
    const port = resolvePort(HOME(), args.flags?.port)
    const child = spawn(process.execPath, [entry, ...mcpArgs({ flags: args.flags, port })], { stdio: 'inherit' })
    await new Promise((resolve) => child.on('exit', resolve))
}

// ── routing ───────────────────────────────────────────────────────────────

/**
 * `di invite <space>` — hand one space to another artist's di.iiii.
 *
 * Prints the single line they type on their machine. The key is per-space,
 * editor-scoped and revocable; it is shown once, here, and not written into
 * anything this install would ever hand out.
 */
const cmdInvite = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const spaceId = args._[1]
    if (!spaceId) { fail(`which space? — ${CMD} invite my-space`); process.exitCode = 1; return }

    const port = resolvePort(home)
    const cert = readCert(home)
    const base = apiBase(home, port)
    if (!await probeHealth(port, cert ? cert.name : '127.0.0.1', '/serverXR', cert ? 'https' : 'http')) {
        fail(`${CMD} is not running — start it first: ${CMD} up --lan`)
        process.exitCode = 1
        return
    }

    const token = readEnv(home).ADMIN_API_TOKEN || null

    // `--revoke` — the control the invite itself advertises. It was printed
    // before it existed, which made the one promise attached to a credential
    // handed to another person a lie.
    if (args.flags.revoke) {
        const keys = await listInvites({ base, spaceId, token })
        if (!keys.length) { say(ui.noInvites(spaceId)); return }
        let revoked = 0
        for (const key of keys) {
            if (await revokeInvite({ base, spaceId, keyId: key.id, token })) revoked += 1
        }
        say(ui.invitesRevoked(spaceId, revoked))
        return
    }

    // `--actions` — what this space's keys did to its projects (the key log).
    if (args.flags.actions) {
        const answer = await listKeyActions({ base, spaceId, token })
        if (!answer.ok) { fail(ui.inviteRefused(spaceId, answer.reason)); process.exitCode = 1; return }
        say(ui.inviteActions(spaceId, answer.actions))
        return
    }

    // `--undo KEYID` — take that key back and undo what it did (the key log names the id).
    if (args.flags.undo) {
        const answer = await undoKey({ base, spaceId, keyId: String(args.flags.undo), token })
        if (!answer.ok) { fail(ui.inviteRefused(spaceId, answer.reason)); process.exitCode = 1; return }
        say(ui.keyUndone(spaceId, answer))
        return
    }

    // `--manage` — a key that may also trash, hide and move this space's
    // projects (SPEC_space_sync_keys.md §13). Off unless asked, every time.
    const manage = Boolean(args.flags.manage)
    const minted = await mintInvite({ base, spaceId, token, label: manage ? 'follow (manage)' : 'follow', manage })
    if (!minted.ok) {
        fail(ui.inviteRefused(spaceId, minted.reason))
        process.exitCode = 1
        return
    }
    // The line is typed on ANOTHER machine, so it must name an address that
    // machine can reach. The certificate's name is one; `localhost` never is —
    // under --lan without a certificate, print tonight's first LAN address.
    const reach = cert ? null : await probeReach(home, port)
    const from = reach?.lan && reach.addresses[0]
        ? lanUrl(reach.addresses[0], port)
        : base.replace(/\/serverXR$/, '')
    say(ui.invited(spaceId, from, minted.key, { manage }))
}

/** The bare hostname out of whatever a person typed for --from, for a message
 * that wants the NAME rather than the whole URL. Never throws — a value that
 * does not parse is printed back exactly as typed. */
const hostnameOf = (value) => {
    try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`).hostname } catch { return value }
}

/**
 * `di follow <space> --from <url> --key <key> [--at <address>]` — join a space
 * that lives on another di.iiii. Both sides keep the whole work; the edits
 * travel.
 *
 * `--at` is the ADDRESS PIN: the name in --from keeps doing its job — Host
 * header, SNI, the certificate check — but the socket goes to this address
 * instead of whatever the name resolves to here. It exists for the case found
 * on a real rig: `--from https://local.thedi.studio` resolved, on the
 * follower, to an address it could not reach — the host was only reachable at
 * its Tailscale IP — and the only fix without this was a hand edit of the OS
 * hosts file, which needs admin.
 */
/**
 * The key, however it was given: `--key K`, `--key -` from the pipe, or
 * DI_FOLLOW_KEY. A key on the command line lands in shell history and in `ps`
 * for every other account on the machine, so the other two exist.
 */
const readKeyFlag = async (args) => (args.flags.key === '-' || args.flags.key === true
    ? (await readStdin()).trim()
    : (args.flags.key || String(process.env.DI_FOLLOW_KEY || '').trim() || null))

/** `--at`, checked. Returns `false` when it was given and is not an address. */
const readAtFlag = (args) => {
    const at = args.flags.at !== undefined ? String(args.flags.at).trim() : null
    if (at !== null && !isIP(at)) { fail(ui.badAddress(at)); return false }
    return at
}

/** The one place a refusal from followSpace becomes words. */
const sayFollowRefusal = (reason, from, at) => {
    if (reason === 'merge') fail(ui.followWouldMerge(from.spaceId))
    else fail(ui.followRefused(reason, reason === 'cert-mismatch' ? hostnameOf(from.url) : from.url, at))
}

const cmdFollow = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const spaceId = args._[1]
    const from = args.flags.from
    const key = await readKeyFlag(args)

    const at = readAtFlag(args)
    if (at === false) { process.exitCode = 1; return }

    // The answer to a refusal, never a default (audit F4): at most one.
    const takeHost = Boolean(args.flags['take-host'])
    const takeMine = Boolean(args.flags['take-mine'])
    if (takeHost && takeMine) { fail(ui.followBothDirections()); process.exitCode = 1; return }

    // `--take-mine` / `--take-host` alone may name a space already followed:
    // followSpace takes that follow's remote. Anything else needs --from.
    if (!spaceId || (!from && !takeHost && !takeMine)) {
        fail(`which space, and where from? — ${CMD} follow their-space --from https://local.thedi.studio --key dii_sync_… (or --from show-laptop-k7q2, a network name)`)
        process.exitCode = 1
        return
    }
    // `--from-now` is the default start, accepted so it can be said out loud;
    // `--replay` is the old one — read both logs from the beginning.
    if (args.flags['from-now'] && args.flags.replay) { fail(ui.followBothStarts()); process.exitCode = 1; return }

    say(ui.checkingFollow())
    const result = await followSpace({
        home, spaceId, from, key, into: args.flags.into, address: at, port: resolvePort(home),
        direction: takeHost ? 'take-host' : (takeMine ? 'take-mine' : null),
        start: args.flags.replay ? 'replay' : 'now',
        insecure: Boolean(args.flags.insecure)
    })
    if (!result.ok) {
        // The short form asked the stored follow's remote, through its pin:
        // name those — not "undefined", and no --at hint when a pin was used.
        const stored = from ? null : (readFollows(paths(home).data)[spaceId] ?? null)
        const where = from || stored?.remote
        const pin = at || stored?.address || null
        if (result.reason === 'no-from') fail(ui.followNotFollowed(spaceId))
        else if (result.reason === 'remote-differs') fail(ui.followRemoteDiffers(spaceId, result.stored, result.base))
        else if (result.reason === 'name-not-found') fail(ui.nameNotFound(result.label, result.zone, result.tried))
        else sayFollowRefusal(result.reason, { spaceId, url: where }, pin)
        process.exitCode = 1
        return
    }
    if (result.keptKey) say(ui.followKeptKey())
    // result.address is the pin used: typed with --at, or the stored follow's.
    say(ui.following(spaceId, result.base, result.running, result.address, result.name))
}

/** `di wifi` / `--stop` / `--status` — open or close this install's door on the wifi. */
const cmdWifi = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const result = await runWifi({ flags: args.flags, home, base: apiBase(home, resolvePort(home)) })
    for (const line of result.lines) (result.code ? fail : say)(line)
    process.exitCode = result.code
}

/** `di door` / `add NAME` / `rm NAME` — the buttons on this install's home page. */
const cmdDoor = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const asked = Boolean(process.stdin.isTTY)
    const { dataDir } = runnerFor(home).describe(home)
    const result = await runDoor({
        words: args._.slice(1),
        home,
        base: apiBase(home, resolvePort(home)),
        asked,
        readAddress: () => (asked ? promptSecret('Address (http or https): ', { pasteMs: 80 }) : readStdin()),
        listFile: path.isAbsolute(dataDir) ? path.join(dataDir, 'home-doors.json') : `home-doors.json in the ${dataDir}`
    })
    for (const line of result.lines) (result.code ? fail : say)(line)
    process.exitCode = result.code
}

/** `di follows` — what this install is following, and whether it is keeping up. */
const cmdFollows = async () => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const follows = readFollows(paths(home).data)
    const port = resolvePort(home)
    const live = await fetch(`${apiBase(home, port)}/api/follows`)
        .then(response => (response.ok ? response.json() : null))
        .catch(() => null)
    say(ui.followList(follows, live?.follows || [], live))
}

/** `di connect` — sign in once, follow every space the account owns or edits (scripts/di/connect.mjs). */
const runConnect = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const controller = new AbortController()
    const stop = () => controller.abort()
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    try {
        process.exitCode = await cmdConnect(args, { ...(await connectDeps(home)), signal: controller.signal })
    } finally {
        process.off('SIGINT', stop)
        process.off('SIGTERM', stop)
    }
}

/** `di disconnect` — stop every follow `di connect` made and end its keys. No work is deleted. */
const runDisconnect = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    process.exitCode = await cmdDisconnect(args, { home })
}

/** `di unfollow <space>` — stop carrying edits. Your copy of the space is not touched; the follower's saved place is dropped. */
const cmdUnfollow = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const spaceId = args._[1]
    if (!spaceId) { fail(`which space? — ${CMD} unfollow their-space`); process.exitCode = 1; return }
    let removed
    try {
        ;({ removed } = await removeFollow(paths(home).data, spaceId))
    } catch (error) {
        if (error?.code !== 'FOLLOWS_CORRUPT') throw error
        fail(ui.followRefused('corrupt', spaceId))
        process.exitCode = 1
        return
    }
    say(removed ? ui.unfollowed(spaceId) : ui.notFollowing(spaceId))
}

/**
 * The small model that comes with di.iiii, and the one command that fetches it.
 *
 * Nothing is downloaded until this is typed: 859 MiB is not something a CLI
 * helps itself to, and the install's promise is that the only outbound request
 * nobody asked for is the daily version check.
 */
const cmdKeeper = async (args) => {
    const home = HOME()
    const what = args._[1] || 'status'

    if (what === 'status') {
        const status = await keeperStatus(home)
        say(ui.keeperStatus(status, MODEL))
        return
    }

    if (what === 'get') {
        const before = await keeperStatus(home)
        if (before.installed && before.modelComplete && !args.flags.force) {
            say(ui.keeperAlreadyHere(MODEL.name, before.root))
        } else {
            say(ui.keeperGetting(MODEL, LLAMA_BUILD))
            try {
                await getKeeper(home, {
                    build: String(args.flags.build || LLAMA_BUILD),
                    onStep: (line) => say(style.dim(`  ${line}`)),
                    onProgress: progressLine()
                })
            } catch (error) {
                fail(String(error.message || error))
                process.exitCode = 1
                return
            }
        }
        // Starting it here rather than waiting for the next `di up`: somebody
        // who just waited out a 859 MiB download is owed the thing working,
        // not a second command to discover.
        const started = await startKeeper(home)
        say(ui.keeperReady(MODEL.name, started?.port ?? KEEPER_PORT, isInstalled(home)))
        return
    }

    if (what === 'remove') {
        await removeKeeper(home)
        say(ui.keeperRemoved())
        return
    }

    fail(`${CMD} keeper get | status | remove`)
    process.exitCode = 1
}

/**
 * A chat in this terminal: OpenCode in di's look, the models of this machine first (chat.mjs).
 * Everything after `chat` but `get` goes to OpenCode as it was typed, so it is read from the line itself, not from `args`.
 */
const cmdChat = async () => {
    const home = HOME()
    const typed = process.argv.slice(process.argv.indexOf('chat') + 1)
    const here = process.stdin.isTTY && process.stdout.isTTY

    if (!chatInstalled(home)) {
        const before = chatHere(home)
        say(ui.chatGetting(OPENCODE))
        // npm says nothing while it fetches: a line that moves shows it is not stuck.
        const since = Date.now()
        const moving = here && setInterval(() => process.stdout.write(`\r${ui.chatComing(Math.round((Date.now() - since) / 1000))}`), 1000)
        const still = () => { clearInterval(moving); if (here) process.stdout.write('\r\x1b[K') }
        try {
            await getChat(home, before ? { tries: 1 } : {})
            still()
        } catch (error) {
            still()
            fail(String(error.message || error))
            if (!before || typed[0] === 'get') { process.exitCode = 1; return }
            say(ui.chatBefore(before))
        }
        if (typed[0] === 'get' && !process.exitCode) say(ui.chatReady())
    }
    if (typed[0] === 'get') return

    const wake = async () => {
        if (!await startKeeper(home)) return localModels()
        const slow = setTimeout(() => say(ui.chatWaking(MODEL)), 1000)
        const keeper = await keeperHasItsPlace(home)
        clearTimeout(slow)
        return localModels({ keeper })
    }
    let places = await wake()
    const { declined } = chatPaths(home)
    const { installed } = await keeperStatus(home)
    if (!places.length && installed) {
        say(ui.chatKeeperSilent(KEEPER_PORT))
        if (here && !await askEnter()) return
    }
    if (!places.length && !installed && here && !fs.existsSync(declined)) {
        say(ui.chatOfferKeeper(MODEL))
        if (await askEnter()) {
            await cmdKeeper({ _: ['keeper', 'get'], flags: {} })
            if (process.exitCode) return
            places = await wake()
        } else {
            await fsp.writeFile(declined, '')
        }
    }
    writeChat(home, places)
    process.exitCode = await openChat(home, typed)
}

/**
 * The NDI runtime — the library that lets di.iiii be a video source on the
 * network, and take one in.
 *
 * Fetched, never bundled: di.iiii is AGPL-3.0 and the runtime is Vizrt's under
 * their own EULA, so the bytes come from Vizrt and this command is the one
 * doing the clicking. Nothing is downloaded until this is typed — the same
 * promise keeper get makes, and for the same reason.
 */
const cmdNdi = async (args) => {
    const home = HOME()
    const what = args._[1] || 'status'

    if (what === 'status') {
        say(ui.ndiStatus(await ndiStatus(home)))
        return
    }

    if (what === 'get') {
        if (!ndiDownloadFor()) {
            say(ui.ndiUnsupported(process.platform))
            process.exitCode = 1
            return
        }
        const before = await ndiStatus(home)
        if (before.installed && !args.flags.force) {
            say(ui.ndiAlreadyHere(before.library))
        } else {
            say(ui.ndiGetting(ndiDownloadFor()))
            try {
                await getNdi(home, {
                    variant: args.flags.variant ? String(args.flags.variant) : null,
                    expectSha256: args.flags.sha256 ? String(args.flags.sha256) : null,
                    force: Boolean(args.flags.force),
                    onStep: (line) => say(style.dim(`  ${line}`)),
                    onProgress: progressLine()
                })
            } catch (error) {
                fail(String(error.message || error))
                process.exitCode = 1
                return
            }
        }
        // Loaded through serverXR's own loader rather than declared ready on
        // the strength of a file existing. A library on disk that will not
        // dlopen is the failure this command exists to prevent, and it costs
        // one short-lived process to know.
        const versionDir = isInstalled(home) ? currentVersionDir(home) : null
        const verified = await verifyNdi(home, {
            versionDir,
            nodeBinary: versionDir ? node.nodeBinary(home) : process.execPath
        })
        say(ui.ndiReady(await ndiStatus(home), verified))
        return
    }

    if (what === 'remove') {
        await removeNdi(home)
        say(ui.ndiRemoved())
        return
    }

    if (what === 'scan') {
        // The running server's autoscan, never a finder of our own. --url reaches a
        // di.iiii other than this install (a dev server on another port).
        let base = args.flags.url ? String(args.flags.url).replace(/\/+$/, '') : null
        if (!base) {
            if (!requireInstalled(home)) return
            base = publicUrl(home, resolvePort(home))
        }
        const first = await readNdiScan(base)
        if (!first.ok) { fail(ui.ndiScanFailed(first.why)); process.exitCode = 1; return }
        say(ui.ndiScan(first.scan))
        if (!args.flags.watch) return
        const controller = new AbortController()
        process.once('SIGINT', () => controller.abort())
        let skipFirst = true // the feed opens with the snapshot just printed
        const ended = await watchNdiScanFeed(base, (scan) => {
            if (skipFirst && !scan.change) { skipFirst = false; return }
            skipFirst = false
            say(ui.ndiScanEvent(scan))
        }, { signal: controller.signal })
        if (!ended.ok) { fail(ui.ndiScanFailed(ended.why)); process.exitCode = 1 }
        return
    }

    fail(`${CMD} ndi get | status | remove | scan [--watch]`)
    process.exitCode = 1
}

// One line, rewritten in place, and only when stdout is a terminal — a
// progress bar redirected into a log file is thousands of useless lines.
const progressLine = () => {
    if (!process.stdout.isTTY) return null
    let last = 0
    return (seen, total) => {
        const now = Date.now()
        if (now - last < 250 && seen !== total) return
        last = now
        const mb = (seen / 1e6).toFixed(0)
        const all = total ? ` / ${(total / 1e6).toFixed(0)} MB` : ' MB'
        process.stdout.write(`\r  ${mb}${all}${total && seen >= total ? '\n' : ''}`)
    }
}

/**
 * `di stage` — this machine becomes the one under the projector.
 *
 * Everything it does is in stage.mjs, and everything it DECIDES is in
 * stagePlan.mjs. This routes, prints, and sets the exit code — the same rule
 * the rest of this file follows.
 */
const cmdStage = async (args) => {
    const home = HOME()
    const what = args._[1] || 'status'

    if (what === 'join') {
        if (!requireInstalled(home)) return
        const spaceId = args._[2]
        const from = args.flags.from
        if (!spaceId || !from) {
            fail(`which space, and where from? — ${CMD} stage join stage --from https://local.thedi.studio --key dii_sync_…`)
            process.exitCode = 1
            return
        }
        const at = readAtFlag(args)
        if (at === false) { process.exitCode = 1; return }

        const plan = {
            spaceId,
            from,
            at,
            project: typeof args.flags.project === 'string' ? args.flags.project : null,
            browser: typeof args.flags.browser === 'string' ? args.flags.browser : null,
            name: typeof args.flags.name === 'string' ? args.flags.name : null
        }
        if (args.flags['dry-run']) { say(ui.stagePlanned(joinPlan({ home, ...plan }))); return }

        say(ui.checkingFollow())
        const result = await joinStage({
            home, ...plan,
            key: await readKeyFlag(args),
            into: args.flags.into,
            lan: Boolean(args.flags.lan),
            insecure: Boolean(args.flags.insecure)
        })
        if (!result.ok) {
            if (result.reason === 'no-browser') fail(ui.stageNoBrowser())
            else sayFollowRefusal(result.why, { spaceId, url: from }, at)
            process.exitCode = 1
            return
        }
        // The supervisor, detached, is what brings the server up — one path to
        // a running server, and it outlives the terminal that typed this.
        startSupervisor(home)
        say(ui.stageJoined({
            spaceId,
            remote: result.base,
            url: result.url,
            at,
            browser: result.browser,
            autostart: result.autostart,
            autostartWhy: result.autostartWhy
        }))
        return
    }

    if (what === 'leave') {
        const keepSpace = Boolean(args.flags['keep-space'])
        const result = await leaveStage({ home, keepSpace })
        if (!result.ok) { say(ui.stageNotJoined()); process.exitCode = 1; return }
        say(ui.stageLeft(result.done, keepSpace))
        return
    }

    if (what === 'status') {
        const status = await stageStatus(home)
        if (args.flags.json) { say(JSON.stringify(status, null, 2)) } else { say(ui.stageStatus(status)) }
        if (!status.ok) process.exitCode = 1
        return
    }

    // Hidden: this is what the autostart entry calls, and it does not return.
    if (what === 'run') {
        const result = await runSupervisor({
            home,
            once: Boolean(args.flags.once),
            log: (line) => say(`${new Date().toISOString()} ${line}`)
        })
        if (!result.ok) { fail(ui.stageNotJoined()); process.exitCode = 1 }
        return
    }

    if (what === 'restart') {
        if (!readManifest(home)) { say(ui.stageNotJoined()); process.exitCode = 1; return }
        const result = await restartSupervisor(home)
        say(`${result.was ? 'restarted' : 'started'} the stage supervisor — pid ${result.pid}`)
        return
    }

    fail(`${CMD} stage join | leave | status | restart`)
    process.exitCode = 1
}

/**
 * `di service` — hand the installed server to systemd, so it is restarted
 * whenever it dies. Everything it does is in service.mjs; this routes, prints
 * and sets the exit code.
 */
const cmdService = async (args) => {
    const home = HOME()
    const what = args._[1] || 'status'

    if (what === 'install') {
        if (!requireInstalled(home)) return
        if (readState(home).mode === 'docker') { fail(ui.serviceNotInDocker()); process.exitCode = 1; return }
        const name = typeof args.flags.name === 'string' ? args.flags.name : DEFAULT_UNIT
        if (!validUnitName(name)) { fail(ui.serviceBadName(name)); process.exitCode = 1; return }
        const existing = readState(home).service?.name
        if (existing && existing !== name) { fail(ui.serviceOtherName(existing)); process.exitCode = 1; return }
        if (!systemdUsable()) { fail(ui.serviceNoSystemd()); process.exitCode = 1; return }

        // The hand-over: a server this install started detached is stopped
        // and started again under the unit, on the same terms (`--lan` asked
        // of the running server, like update and restore do). Seconds down,
        // once, and from then on systemd holds it.
        const port = resolvePort(home)
        const was = await howItStands(home, port)
        if (was.up) { try { await node.stop({ home }) } catch { /* already down */ } }

        let svc
        try {
            svc = await installService({
                home,
                name,
                node: node.nodeBinary(home),
                serverEnv: node.serverEnv({ home, port, base: node.unitBaseEnv(home) })
            })
        } catch (error) {
            fail(String(error.message || error))
            process.exitCode = 1
            if (was.up) await bringBack(was)
            return
        }
        say(ui.serviceInstalled(svc, was.up))
        if (was.up) await bringBack(was)
        return
    }

    if (what === 'remove') {
        if (!readState(home).service) { say(ui.serviceNone()); return }
        // Asked before the unit goes: removing the supervisor is not a request
        // to stop di.iiii, so a running server comes back, unsupervised.
        const port = resolvePort(home)
        const was = isInstalled(home) ? await howItStands(home, port) : { up: false }
        const svc = await removeService({ home })
        say(svc ? ui.serviceRemoved(svc) : ui.serviceNone())
        if (was.up) await bringBack(was)
        return
    }

    if (what === 'status') {
        const svc = activeService(home)
        if (!svc) {
            say(readState(home).service ? `${ui.serviceNone()} ${style.dim(`(state.json names ${readState(home).service.name}, but its unit file or systemd is missing)`)}` : ui.serviceNone())
            return
        }
        say(ui.serviceStatus(svc, unitStatus(svc)))
        return
    }

    fail(`${CMD} service install | remove | status`)
    process.exitCode = 1
}

const cmdChannel = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const wanted = args._[1]
    if (!wanted) {
        say(`channel ${readState(home).channel || DEFAULT_CHANNEL}  (${CHANNELS.join(' | ')})`)
        return
    }
    if (!isChannel(wanted)) {
        fail(`no such channel: ${wanted} — one of ${CHANNELS.join(', ')}`)
        process.exitCode = 1
        return
    }
    await writeState(home, { channel: wanted })
    say(`channel ${wanted} — ${wanted === 'dev' ? 'this install follows the build dev.diiii.xyz serves' : 'this install follows published releases'}. apply it now with: ${CMD} update`)
}

const cmdAutoupdate = async (args) => {
    const home = HOME()
    if (!requireInstalled(home)) return
    const action = args._[1] || 'status'
    if (action === 'run') {
        // The timer's job. One log line, always; exit 1 only when it failed (a hub that is down is `hub-down`, exit 0, for the first hour).
        const { outcome, detail, failed } = await autoupdate.runAutoUpdate({
            home,
            // the light desk on this install: a tick waits while it lights a rig (autoupdate.mjs deskLit)
            desk: () => autoupdate.readDeskSummary({ port: resolvePort(home), name: readCert(home)?.name || null }),
            update: ({ channel }) => new Promise((resolve) => {
                const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'update', '--channel', channel, '--auto'], { stdio: ['ignore', 'pipe', 'pipe'] })
                let output = ''
                child.stdout.on('data', (d) => { output += d })
                child.stderr.on('data', (d) => { output += d })
                child.on('error', (e) => resolve({ code: 1, output: String(e.message) }))
                child.on('exit', (code) => resolve({ code, output }))
            })
        })
        say(`${outcome} ${detail}`)
        if (failed) process.exitCode = 1 // hub-down (5xx / no network) is a logged wait, exit 0, until it lasts an hour
        try {
            const timer = await autoupdate.refreshTimer({ home })
            if (timer.changed) say(timer.ok ? `timer rewritten — now every ${autoupdate.EVERY_MINUTES} minutes` : `timer rewrite failed: ${timer.why}`)
        } catch { /* a timer that cannot be refreshed keeps its old interval; the tick itself is logged */ }
        await noticeNameRenewal(home)
        await syncConnectedHere(home)
        return
    }
    if (action === 'status') { for (const l of autoupdate.statusLines(autoupdate.statusOf({ home }))) say(l); return }
    if (action !== 'on' && action !== 'off') {
        fail(`${CMD} autoupdate on | off | status`)
        process.exitCode = 1
        return
    }
    if (!autoupdate.supported()) { say(autoupdate.unsupportedText()); process.exitCode = 1; return }
    if (action === 'off') { await autoupdate.disable(); say('automatic updates off — timer and units removed.'); return }
    const result = await autoupdate.enable({ home })
    if (!result.ok) { fail(`could not install the timer: ${result.why}`); process.exitCode = 1; return }
    say(`automatic updates on — every ${autoupdate.EVERY_MINUTES} minutes, channel ${readState(home).channel || DEFAULT_CHANNEL}. log: ${autoupdate.logFile(home)}`)
    say(style.dim('  to run with nobody logged in:  loginctl enable-linger $USER'))
}

const COMMANDS = {
    channel: cmdChannel,
    autoupdate: cmdAutoupdate,
    up: cmdUp,
    service: cmdService,
    invite: cmdInvite,
    follow: cmdFollow,
    stage: cmdStage,
    show: () => import('../show/cli.mjs').then(
        (m) => m.runFromDi(process.argv.slice(2)),
        (error) => { fail(`this copy of di has no show tools (${error.code || error.message}): update di`); process.exitCode = 1 }
    ),
    follows: cmdFollows,
    wifi: cmdWifi,
    door: cmdDoor,
    post: cmdPost,
    tell: async (args) => { process.exitCode = await runAgentMail(args, { say, fail }) },
    inbox: async (args) => { process.exitCode = await runAgentMail(args, { say, fail }) },
    contacts: async (args) => { process.exitCode = await runAgentMail(args, { say, fail }) },
    monitor: async (args) => { process.exitCode = await runMonitor(args, { say, fail }) },
    agents: (args) => { process.exitCode = runAgents(args, { say, fail }) },
    unfollow: cmdUnfollow,
    down: cmdDown,
    stop: cmdDown,
    status: cmdStatus,
    open: cmdOpen,
    logs: cmdLogs,
    doctor: cmdDoctor,
    where: cmdWhere,
    backup: cmdBackup,
    restore: cmdRestore,
    new: cmdNew,
    save: cmdSave,
    spaces: cmdSpaces,
    move: cmdMove,
    link: cmdLink,
    sync: cmdSync,
    update: cmdUpdate,
    uninstall: cmdUninstall,
    version: cmdVersion,
    keeper: cmdKeeper,
    chat: cmdChat,
    ndi: cmdNdi,
    mcp: cmdMcp,
    name: (args) => runName(args, { home: HOME() }),
    login: (args) => runLogin(args, {
        version: installedVersion(HOME()),
        // A fresh machine is one command: after the sign-in, one Enter connects it (only on a terminal, only when di is installed here).
        ...(process.stdin.isTTY && process.stdout.isTTY && isInstalled(HOME()) ? { confirm: askEnter, offerConnect: async (a) => { await runConnect(a); return process.exitCode || 0 } } : {})
    }),
    connect: (args) => runConnect(args),
    disconnect: (args) => runDisconnect(args),
    logout: (args) => runLogout(args),
    whoami: (args) => runWhoami(args),
    help: (args) => say(ui.usageFor(args._[1]) || ui.help())
}

// The flags a bare `di` (which is `di up`) understands. Anything else typed
// on a bare `di` used to fall through to the default action — `di --version`
// started the server — so an unknown flag is refused with the usage instead.
const BARE_FLAGS = new Set(['port', 'no-open', 'verbose'])

const main = async () => {
    const args = parseArgs(process.argv.slice(2))
    const name = args._[0]

    if (args.flags.version || name === '-v' || name === '-V') { cmdVersion(); return }
    if (name === '-h' || (args.flags.help && !COMMANDS[name])) { say(ui.help()); return }

    // Bare `di` starts it if it can, and explains itself if it cannot.
    if (!name) {
        const unknown = Object.keys(args.flags).find((flag) => !BARE_FLAGS.has(flag))
        if (unknown) {
            fail(`no such option: --${unknown}`)
            say(ui.help())
            process.exitCode = 1
            return
        }
        if (isInstalled(HOME())) { await cmdUp(args); return }
        say(ui.help())
        return
    }
    const command = COMMANDS[name]
    if (!command) {
        fail(`no such command: ${name}`)
        say(ui.help())
        process.exitCode = 1
        return
    }
    if (args.flags.help) { say(ui.usageFor(name) || ui.help()); return }
    await command(args)
}

// Only when run as `di`. The shim reaches this file through the `current`
// symlink while Node reports the real path, so both sides are resolved before
// they are compared; a test importing this module must not start a server.
const invokedDirectly = (() => {
    try {
        return fs.realpathSync(process.argv[1] || '') === fs.realpathSync(fileURLToPath(import.meta.url))
    } catch {
        return false
    }
})()

if (invokedDirectly) {
    main().catch((error) => {
        fail(String(error?.stack || error?.message || error))
        process.exitCode = 1
    })
}

export { BARE_FLAGS, COMMANDS, main, parseArgs, UPDATE_FLAGS }
