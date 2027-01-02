/**
 * Every string an artist reads, in one file.
 *
 * Voice, from the brand guide: spec-sheet, not sales copy. Short fragments.
 * Lowercase headlines, no exclamation. In practice that means an imperative or
 * a plain statement, and `state — next action` joined by an em dash. No Docker
 * or npm words unless --verbose. Nobody is congratulated for installing
 * software.
 */

import process from 'node:process'

import { doorUsage } from './doorCmd.mjs'

const canColor = () => {
    if (process.env.NO_COLOR) return false
    if (process.env.DI_NO_COLOR) return false
    return Boolean(process.stdout.isTTY)
}

const ESC = String.fromCharCode(27)
const wrap = (code) => (text) => (canColor() ? `${ESC}[${code}m${text}${ESC}[0m` : text)

export const style = {
    cyan: wrap('36'),
    dim: wrap('2'),
    bold: wrap('1'),
    red: wrap('31'),
    yellow: wrap('33')
}

/**
 * What the artist actually types. The installer falls back to `dii` when a
 * foreign `di` already exists on the machine, so a message hardcoding "di down"
 * would send them to somebody else's binary. The shim exports its own basename.
 */
export const CMD = (() => {
    const name = String(process.env.DI_COMMAND || '').trim()
    return /^[A-Za-z0-9_.-]+$/.test(name) ? name : 'di'
})()

/**
 * `di status | head -1` closes our stdout early; Node then raises EPIPE as an
 * unhandled 'error' event and prints a stack trace. Closing a pipe is how the
 * reader says "enough", so it ends quietly with success (the convention of
 * every Unix tool that ignores SIGPIPE). Anything else is still fatal.
 */
for (const stream of [process.stdout, process.stderr]) {
    stream.on('error', (error) => {
        if (error && error.code === 'EPIPE') process.exit(0)
        throw error
    })
}

export const say = (message = '') => { process.stdout.write(`${message}\n`) }
export const warn = (message = '') => { process.stderr.write(`${style.yellow(message)}\n`) }
export const fail = (message = '') => { process.stderr.write(`${style.red(message)}\n`) }

/**
 * The files a follow carries, in a person's words. Nothing at all when there is
 * nothing to say — a follow whose files have all arrived is just a follow. An
 * install too old to report files sends no `files`, and says nothing either.
 */
export const followFileLines = (files) => {
    if (!files || typeof files !== 'object') return []
    const lines = []
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`
    if (files.pending > 0) {
        const mb = files.bytesPending > 0 ? ` (${Math.max(1, Math.round(files.bytesPending / 1024 / 1024))} MB)` : ''
        lines.push(style.dim(`${count(files.pending, 'file', 'files')} still coming${mb}${files.listed > files.pending ? `, of ${files.listed} listed` : ''}`))
    }
    const failures = Array.isArray(files.failures) ? files.failures : []
    if (files.failed > 0 || failures.length) {
        const total = files.failed || failures.length
        const named = failures.slice(0, 3).map(entry => `${entry.name || 'a file'}: ${entry.why || 'no reason given'}`).join('; ')
        const more = failures.length > 3 ? `; and ${failures.length - 3} more` : ''
        lines.push(style.yellow(`${count(total, 'file', 'files')} could not be carried${named ? ` — ${named}${more}` : ''}`))
    }
    if (files.notCarried > 0) {
        lines.push(style.dim(`${count(files.notCarried, 'older file is', 'older files are')} not carried — added before files had checkable names; add ${files.notCarried === 1 ? 'it' : 'them'} again to send ${files.notCarried === 1 ? 'it' : 'them'}`))
    }
    return lines
}

/**
 * What a follow says about the space's own settings (label, visibility, front
 * door — serverXR/src/follow/followSettings.js): only what it could not do, so
 * a quiet line means the settings agree. An install too old to report sends none.
 */
export const followSettingsLines = (settings) => (Array.isArray(settings?.notes) ? settings.notes : [])
    .map(note => style.dim(`settings: ${note}`))

/**
 * What a follow says about its projects' own lives (trash, restore, rename,
 * move — serverXR/src/follow/followProjects.js): only what it did not carry,
 * and why. A refusal to empty this copy is said in yellow.
 */
export const followProjectLines = (projects) => (Array.isArray(projects?.notes) ? projects.notes : [])
    .map(note => (/not carried/.test(note) ? style.yellow(`projects: ${note}`) : style.dim(`projects: ${note}`)))

// The one local address in what di prints (docs/ai/one-local-address.md §7, D1).
// The certificate's name is not the address any more when the one address is this
// di.iiii: it is the line for phones and headsets, which cannot use a .localhost name.
const phonesLine = (url, indent = '') => `${indent}phones and headsets: ${style.cyan(url)}`
// Only when the one address was asked and not answered as this di.iiii (judgeOneAddress says why).
const oneAddressWhy = (why, indent = '') => style.dim(`${indent}http://diiii.localhost/ is not this di.iiii yet: ${why}`)
const isLocalhostUrl = (url) => /^https?:\/\/(?:[^/:]+\.)?localhost(?::\d+)?\/?$/i.test(String(url))
/**
 * A follow's key, 14 days before it expires (owner, 2026-10-07: a manage key
 * lives 90 days, an ordinary one a year). Said in yellow, with what to do.
 */
export const followKeyLines = (spaceId, entry, key, now = Date.now()) => {
    if (!key?.expiresAt || !key.expiresSoon) return []
    const days = Math.max(0, Math.ceil((key.expiresAt - now) / (24 * 60 * 60 * 1000)))
    const from = String(entry?.remote || '').replace(/\/serverXR$/, '')
    return [style.yellow(`key: ${key.scope || 'edit'} key ${days === 0 ? 'expires today' : `expires in ${days} ${days === 1 ? 'day' : 'days'}`} — ask the host's owner for a new one, then: ${CMD} follow ${spaceId} --from ${from} --key - --into ${spaceId}`)]
}

/** The route that found a named install, in words. */
const routeWords = (route) => ({ beacon: 'the beacon on this wifi', dns: 'DNS', last: 'its last address', typed: '--at' }[route] || 'a stored route')

export const ui = {
    phonesLine,
    oneAddressWhy,

    // What a start prints. It used to be three lines — the address, six space
    // ids and how to stop — and everything else di.iiii can do was a thing you
    // had to already know: the tools room, the lighting desk, the wiki, and
    // above all that phones in the room need `--lan`. A person who has just
    // typed `di up` is exactly the person who does not know those, so they are
    // printed once, here, plainly.
    running: (url, spaces, { spaceCount = null, lan = false, prettyUrl = null, secure = false, one = false, phones = null, why = null } = {}) => {
        // The one address ends in a slash (http://diiii.localhost/); a door path must not add a second.
        const base = String(prettyUrl || url).replace(/\/+$/, '')
        // The note column is measured, not guessed: a certificate makes every
        // address longer and a fixed width silently ran the two together.
        const width = Math.max(...['/tools', '/spaces', '/light/', '/wiki'].map(path => `${base}${path}`.length)) + 3
        const door = (word, path, note) => `  ${style.cyan(word.padEnd(8))}${`${base}${path}`.padEnd(width)}${style.dim(note)}`
        const spacesNote = spaceCount === null
            ? (spaces?.length ? spaces.join(', ') : 'your spaces')
            : `${spaceCount} ${spaceCount === 1 ? 'space' : 'spaces'}${spaces?.length ? ` — ${spaces.slice(0, 4).join(', ')}…` : ''}`
        return [
            `di.iiii is running.  ${style.cyan(prettyUrl || url)}`,
            // The one address leads and the certificate's name is ONE line for phones and headsets;
            // otherwise what was always said, and one dim line for why the one address is not here yet.
            one
                ? (phones ? phonesLine(phones, '  ') : style.dim('  the same link on every machine with di — each opens its own.'))
                : (prettyUrl && secure
                    ? style.dim('  a real certificate — so the camera, the microphone, MIDI and XR all work.')
                    // a .localhost name answers on this machine only (RFC 6761); only the place's own name (di.local under --lan) reaches phones
                    : (prettyUrl ? style.dim(`  ${isLocalhostUrl(prettyUrl) ? 'this machine only.' : 'one address, here and on the phones.'} ${url} answers too.`) : null)),
            !one && why ? oneAddressWhy(why, '  ') : null,
            '',
            door('tools', '/tools', 'every tool, on one page'),
            door('spaces', '/spaces', spacesNote),
            door('light', '/light/', 'the lighting desk — output off until you say so'),
            door('wiki', '/wiki', 'how all of it works'),
            '',
            lan ? null : style.dim(`phones in the room cannot reach this — ${CMD} down, then ${CMD} up --lan`),
            style.dim(`${CMD} help for the rest · ${CMD} down to stop`)
        ].filter(value => value !== null).join('\n')
    },

    // The port answers, but not as this install: another program's server holds it.
    portTaken: (port, free = 4171) => [
        `port ${port} is held by another program — not by this di.iiii`,
        style.dim(`start on a free port instead: ${CMD} up --port ${free}`)
    ].join('\n'),

    alreadyRunning: (url, reach = null, wantedLan = false, { one = false, phones = null, why = null } = {}) => [
        `already running — ${style.cyan(url)}${reach ? style.dim(`  ${reach.lan ? 'on this network too' : 'this machine only'}`) : ''}`,
        one && phones ? phonesLine(phones, '  ') : null,
        !one && why ? oneAddressWhy(why, '  ') : null,
        wantedLan && reach && !reach.lan
            ? style.dim(`to let the room in: ${CMD} down, then ${CMD} up --lan`)
            : null
    ].filter(Boolean).join('\n'),

    // `--lan`. The room can open it, and with auth off the room can edit it —
    // said once, plainly, on every such start, because nothing writes the flag
    // down and nobody should inherit it by accident.
    // With a name published there is nothing left to say about addresses — the
    // card already printed the one everyone types. The numbers stay, dimmed,
    // for the phone whose resolver does not do mDNS.
    onThisNetwork: (urls, namedUrl = null, guests = false) => [
        urls.length
            ? [namedUrl ? style.dim('if a phone cannot find that name:') : 'on this network:',
                ...urls.map(({ url, iface }) => `  ${namedUrl ? style.dim(url) : style.cyan(url)}  ${style.dim(`(${iface})`)}`)].join('\n')
            : 'on this network:  no address yet — join a wifi or a hotspot and it answers there too.',
        guests
            ? ui.guestsOn()
            : style.yellow(`anyone on this network can open and edit it — auth is off. ${CMD} down when the room is done.`)
    ].filter(Boolean).join('\n'),

    lanNotInDocker: () => '--lan is not available in docker mode — that install answers on this machine only.',

    // ── one space, two installs ───────────────────────────────────────────
    // The words a person reads off one laptop and types into another. The key
    // is shown once and belongs to that space alone.
    invited: (spaceId, url, key, { manage = false } = {}) => [
        `${style.cyan(spaceId)} is open to one other di.iiii.`,
        // A manage key is said out loud, every time it is made: it can move this
        // space's projects to the trash (SPEC_space_sync_keys.md §13).
        manage ? style.yellow('this is a MANAGE key: their trash, hiding and moves of projects in this space reach here too (never purge, never public; limited per hour). undo all it did: the key log and undo on the host.') : null,
        '',
        'on their machine:',
        `  ${style.cyan(`${CMD} follow ${spaceId} --from ${url} --key ${key}`)}`,
        '',
        style.dim('or, to keep the key out of their shell history:'),
        style.dim(`  echo '${key}' | ${CMD} follow ${spaceId} --from ${url} --key -`),
        '',
        style.dim('that key opens this space and nothing else, and you can take it back:'),
        style.dim(`  ${CMD} invite ${spaceId} --revoke`)
    ].filter(line => line !== null).join('\n'),

    keyUndone: (spaceId, report) => [
        `took back key ${report.key?.id || ''} for ${style.cyan(spaceId)}${report.revoked ? '' : ' (it was already taken back)'}.`,
        `restored ${report.restored.length}, made public again ${report.madePublic.length}, moved back ${report.movedBack.length}.`,
        ...report.notUndone.map(row => style.yellow(`not undone: ${row.action} ${row.projectId} — ${row.why}`))
    ].join('\n'),

    /** The space's key log (GET …/sync-keys/actions), newest first. */
    inviteActions: (spaceId, actions) => (actions.length
        ? [`what the keys of ${style.cyan(spaceId)} did:`, ...actions.map(row => {
            const when = new Date(row.at).toISOString().replace('T', ' ').slice(0, 16)
            const what = `${row.action}${row.projectId ? ` ${row.projectId}` : ''}${row.toSpaceId ? ` → ${row.toSpaceId}` : ''}`
            const line = `  ${when}  ${row.keyId}  ${String(row.keyLabel || '').slice(0, 28).padEnd(28)}  ${what}`
            return row.outcome === 'done' ? line : style.yellow(`${line}  refused: ${row.reason || ''}`)
        })].join('\n')
        : `no key has trashed, hidden, moved or restored anything in ${spaceId}.`),

    inviteRefused: (spaceId, reason) => [
        `could not open ${spaceId} to anyone.`,
        style.dim(reason ? String(reason) : 'the server refused, and said nothing about why.')
    ].join('\n'),

    noInvites: (spaceId) => `${spaceId} has no keys out. ${style.dim('nothing to take back.')}`,
    invitesRevoked: (spaceId, count) => [
        `took back ${count} ${count === 1 ? 'key' : 'keys'} for ${style.cyan(spaceId)}.`,
        style.dim('any di.iiii following it with one of those stops carrying now.')
    ].join('\n'),

    // A space of this name is already here. Wiring someone else's log into it
    // would merge two people's work with no way to tell afterwards which was
    // whose — `main` is the front room on every install, and ids are short
    // words that collide.
    followWouldMerge: (spaceId) => [
        `you already have a space called ${style.cyan(spaceId)}.`,
        style.dim('following would join the two, both ways, and nothing here would say which edits were whose.'),
        style.dim(`if that is what you want, say so: ${CMD} follow ${spaceId} --from … --key … --into ${spaceId}`)
    ].join('\n'),

    checkingFollow: () => style.dim('looking for that di.iiii…'),

    // `at` is the pin: `--at <address>` was given (or not). Its presence
    // changes two things here — the "how do I fix this" hint on an ordinary
    // unreachable, and a whole different sentence when the pinned address DID
    // answer but under the wrong certificate.
    // A bare label that no route could find (beacon, DNS, last address).
    nameNotFound: (label, zone, tried = []) => [
        `could not find ${label} — nothing on this wifi announced it, ${label}.${zone} does not point at a shared install, and no earlier address worked${tried.length ? ` (tried: ${tried.join(', ')})` : ''}.`,
        style.dim(`on their machine: ${CMD} share  # opens the wifi door and announces the name; then try again within a minute`)
    ].join('\n'),

    followRefused: (reason, where, at = null) => {
        if (reason === 'cert-mismatch') return `something answers at ${at}, but not as ${where} — wrong machine.`
        const message = {
            unreachable: `nothing answers at ${where} — check the address, and that both machines are on the same wifi.`,
            missing: 'that di.iiii has no space by that name.',
            denied: 'that key was refused — ask for a fresh one: di invite <space> on their machine.',
            'local-space': 'this install could not make room for it — is di.iiii running here?',
            itself: 'that address is this di.iiii — a space cannot follow itself.',
            'remote-differs': 'that space is already followed from another remote, with an edit key, and no --key was given — nothing was changed. pass the new remote\'s key: --key dii_sync_…',
            cleartext: `that address is plain http on a network that is not yours — the key and every edit would travel in the clear. use https, or say so out loud: --insecure`,
            'manage-cleartext': 'that is a MANAGE key, and a manage key is sent only over https (or to this machine) — on any network, --insecure or not. use the https address, or ask for an ordinary key.',
            corrupt: `follows.json in this install's data folder cannot be read, so nothing was written — writing over it would drop every other follow and its key. it was left as it is, with a .corrupt copy beside it. look at it, fix or move it, then follow again.`
        }[reason] || `could not follow ${where}.`
        // Only on a plain, un-pinned "unreachable": the address pin is the fix
        // for the one failure it fixes, and there is no point suggesting it to
        // someone who already used it.
        return reason === 'unreachable' && !at
            ? `${message}\nif that name points somewhere this machine cannot reach, say where it is: --at <address>`
            : message
    },

    followKeptKey: () => 'kept the stored edit key — no --key was given, and the remote is the same.',
    followRemoteDiffers: (spaceId, stored, base) =>
        `${spaceId} is followed from ${stored}, with an edit key; ${base} is another remote, and no --key was given — nothing was changed.\n` +
        `to follow it from ${base}, pass that remote's key: --key dii_sync_… (or --key - to read it from stdin).`,
    followNotFollowed: (spaceId) =>
        `${spaceId} is not followed here, so there is no remote to take — say where from: --from https://…`,
    followBothDirections: () => '--take-host and --take-mine answer opposite questions — say one of them.',
    followBothStarts: () => '--from-now and --replay are opposite starts — say one of them.',

    badAddress: (value) => `${value} is not an address — --at wants an IPv4 or IPv6 literal, like --at 192.168.1.20`,

    following: (spaceId, remote, running, at = null, name = null) => [
        `following ${style.cyan(spaceId)} on ${remote.replace(/\/serverXR$/, '')}.`,
        name ? style.dim(`found ${name.label} by ${routeWords(name.route)}${name.lastAddress ? ` at ${name.lastAddress}` : ''}; the name ${name.label}.${name.zone} is checked on every request.`) : null,
        !name && at ? style.dim(`the name stays — the socket goes to ${at}.`) : null,
        style.dim('edits travel both ways — the space and every project in it. your copy stays on your disk.'),
        // Said plainly rather than discovered. Files named by a PROJECT are
        // carried (serverXR/src/follow/assets.js); files placed straight into
        // the space's own scene are not — that manifest never travels. Better a
        // sentence now than a grey wall later.
        style.dim('files in its projects travel too. files placed straight in the space itself are not carried yet — they stay where they were added.'),
        running ? null : style.dim(`start it to begin: ${CMD} up`)
    ].filter(Boolean).join('\n'),

    // `carrier` is what the server says about who carries this data folder's
    // follows (serverXR/src/follow/lease.js). When it is another server on the
    // same folder — the installed di beside a dev stack — the list says so
    // instead of calling every follow "not running".
    followList: (follows, live, carrier = null) => {
        const ids = Object.keys(follows || {})
        if (!ids.length) return `this di.iiii follows nothing. ${style.dim(`${CMD} follow <space> --from <url> --key <key>`)}`
        const byId = new Map((live || []).map(entry => [entry.spaceId, entry]))
        const elsewhere = carrier && carrier.carriedHere === false
        const by = elsewhere && carrier.carriedBy ? `pid ${carrier.carriedBy.pid}, port ${carrier.carriedBy.port}` : 'another server'
        const head = elsewhere ? [style.yellow(`another di.iiii server on this data folder carries these follows (${by}). ask that one how they are doing; this one takes over if it stops.`)] : []
        return [...head, ...ids.map((id) => {
            const entry = follows[id]
            const state = byId.get(id)
            const where = entry.name ? `${entry.name.label} ${style.dim(`(${routeWords(entry.name.route)}${entry.name.lastAddress ? ` · ${entry.name.lastAddress}` : ''})`)}` : String(entry.remote || '').replace(/\/serverXR$/, '')
            if (!state && elsewhere) return `  ${style.cyan(id.padEnd(18))}${where}  ${style.dim(`(carried by ${by})`)}`
            if (!state) return `  ${style.cyan(id.padEnd(18))}${where}  ${style.dim('(not running)')}`
            // The key's scope (SPEC_space_sync_keys.md §13): manage carries this
            // install's trash, hiding and moves to the host; edit does not.
            const scope = state.key?.scope ? ` · key: ${state.key.scope}` : ''
            const moving = `${state.status} · in ${state.carriedIn} · out ${state.carriedOut}${state.streams > 1 ? ` · ${state.streams} logs` : ''}${scope}`
            const line = `  ${style.cyan(id.padEnd(18))}${where}  ${state.lastError ? style.yellow(state.lastError) : style.dim(moving)}`
            return [line, ...followKeyLines(id, entry, state.key), ...followSettingsLines(state.settings), ...followProjectLines(state.projects), ...followFileLines(state.files)].map((text, index) => (index === 0 ? text : `  ${' '.repeat(18)}${text}`)).join('\n')
        })].join('\n')
    },

    unfollowed: (spaceId) => `no longer following ${spaceId}. ${style.dim('your copy stays exactly as it is.')}`,
    notFollowing: (spaceId) => `this di.iiii was not following ${spaceId}.`,

    guestsWithoutLan: () => `--guests only matters with --lan: on a loopback start nobody else can reach this. Try: ${CMD} up --lan --guests`,

    // Said in place of the "anyone can edit it" warning, because it is the
    // opposite fact and the room deserves to hear which one is true tonight.
    guestsOn: () => [
        'visitors arrive as guests: their own space and the open space, and nothing of yours.',
        style.dim(`you, on this machine, stay the owner — no sign-in. ${CMD} down when the room is done.`)
    ].join('\n'),

    // What `status` and `where` say about the bind in force. Asked of the
    // running server, never remembered: `--lan` is per start.
    reach: ({ lan, urls }) => lan
        ? `this network — ${urls.length ? urls.join(', ') : 'no address yet'}`
        : 'this machine only',

    // What `status` says about the rig: can the other di.iiii on this network
    // see this one. The one question nobody could answer on 2026-09-24, when
    // three copies sat on one network and one of them was invisible by design
    // and in silence. `v` is the server's answer (GET /api/rig/visibility).
    rigVisibility: (v) => {
        if (!v) return style.dim('rig: no answer — DI_RIG=0, or a server older than this di')
        const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
        const nearby = Array.isArray(v.nearby) ? v.nearby : []
        const privateOnes = nearby.filter((entry) => entry && entry.open === false)
        const openOnes = nearby.filter((entry) => entry && entry.open === true)
        const who = (entry) => `${entry.address || 'an unknown address'}${entry.name ? ` (${entry.name})` : ''}`
        if (v.visible) {
            return [
                `rig: visible on this network · discovery ${v.discovery || 'on'} · ${plural(v.members || 0, 'member', 'members')}${style.dim(`  (to make it private: ${CMD} down, then ${CMD} up)`)}`,
                ...privateOnes.map((entry) => style.yellow(`  a di.iiii at ${who(entry)} is on this network but private — on that machine: ${CMD} down, then ${CMD} up --lan`))
            ].join('\n')
        }
        return [
            style.yellow(`rig: private — other di.iiii on this network cannot see this one`),
            v.refused ? null : style.dim(`  discovery ${v.discovery || 'off'}${openOnes.length ? ` · heard ${openOnes.length} other di.iiii on this network: ${openOnes.map(who).join(', ')}` : ''}`),
            `  to change: ${CMD} down, then ${CMD} up --lan`
        ].filter(Boolean).join('\n')
    },

    stopped: (dataDir) => `stopped. your work is safe in ${dataDir}`,
    notRunning: () => 'not running.',

    starting: () => style.dim('starting…'),
    startedSlow: () => 'started. this machine is very busy, so it may take a few minutes to answer — see: di status',
    backForThisMachineOnly: () => `this di was open to the network, but it was too busy to say on what terms. it is back for this machine only. to open it again: ${CMD} up --lan (with --guests, visitors get their own space)`,
    installing: (version) => style.dim(`installing ${version}…`),

    // The file menu. A space bundle is one file holding everything a piece of
    // work is made of; these are the four sentences that make it feel like one.
    made: (id, url) => `made ${id}.\n  ${url}`,
    saved: (id, file, size) => `${id} → ${file}${size ? ` (${size})` : ''}\n`
        + `  one file, everything in it. open it on any di.iiii with: ${CMD} open ${file}`,
    opened: (id, url) => `opened ${id}.\n  ${url}`,
    openedNothing: (name) => `${name} was not opened — see above. Your di.iiii is unchanged.`,
    // The two reasons `open FILE` still stops a running di.iiii, said before
    // it happens: every tab on this machine is about to lose its connection.
    tooLargeForWire: (name) => style.dim(`${name} is more than the running di.iiii takes over the wire — stopping it to open the file directly.`),
    // `open FILE --to URL`: the same file, into another di.iiii.
    openToSignIn: (site) => `not signed in to ${site} — sign in first: ${CMD} login --to ${site}`,
    openToTokenFrom: (what, host) => `sign-in: token from ${what}${host ? `, sent to ${host}` : ''}`,
    openToBareToken: () => `a token on the command line is visible to every process on this machine — pipe it instead: --token -  (or set DI_TOKEN, or ${CMD} login)`,
    openToNeedsFile: () => `which file? — ${CMD} open FILE --to https://dev.diiii.xyz`,
    openToNeedsHttps: (site) => `${site} is not https — a token is never sent in clear text to another machine. use https://, or a localhost address.`,
    openToSending: (bytes, host) => `sending ${(bytes / 1048576).toFixed(1)} MB to ${host}…`,
    openToTimedOut: (host) => `${host} did not finish taking the file in time (a flat 30-minute cap for the whole upload, not an idle timeout — set DI_OPEN_TO_TIMEOUT_MS, in milliseconds, to change it).`,
    openToBadTimeout: (value) => `DI_OPEN_TO_TIMEOUT_MS must be a whole number of milliseconds above 0, not "${value}" (unset it for the 30-minute default).`,
    openToDropped: (host) => `the connection to ${host} was dropped; if the file is large, that di.iiii's upload cap may be the cause.`,
    openToTryAs: (file, site) => `try: ${CMD} open ${file} --to ${site} --as NEW-ID`,
    openToLoginFor: (host) => `sign-in: the login stored for ${host}`,
    openToTooLarge: (name, host) => `${name} is bigger than ${host} takes over the wire (its MAX_UPLOAD_MB). there is no other way to open it on another di.iiii from here, and it was not opened on this machine instead.`,
    openToPartSent: (n, parts, sent, total) => `part ${n}/${parts} sent (${(sent / 1048576).toFixed(0)} of ${(total / 1048576).toFixed(0)} MB)`,
    openToPartFailed: (n, parts, host, why) => `part ${n}/${parts} did not reach ${host} after several tries (${why}). What was sent was removed there; run the same command again to start over.`,
    openToOlderServer: (host, mb) => `this di.iiii (${host}) is older and takes only files up to ${mb} MB — it has no way to take a file in parts yet. Nothing was opened.`,
    openToJob: (state, host) => state === 'joining' ? `all parts are on ${host}; it is joining them…` : `${host} is importing the file…`,
    openToJobTimedOut: (host) => `${host} did not finish opening the file in time (set DI_OPEN_TO_FINISH_TIMEOUT_MS, in milliseconds, to wait longer). It may still be working there: look at its spaces before sending again.`,
    openToPollLost: (host, why) => `lost touch with ${host} while it was opening the file (${why}). It may still be working there: look at its spaces before sending again.`,
    openToNothing: (name, host) => `${name} was not opened on ${host} — see above. Nothing was opened on this machine either.`,
    openToNeedsAddress: () => `--token - is for another di.iiii — add its address: ${CMD} open FILE --to https://dev.diiii.xyz`,
    forceStops: () => style.dim('--force replaces a space that may be open in a browser — stopping di.iiii for it.'),
    spacesHere: (ids) => ['in this di.iiii:', ...ids.map((id) => `  ${id}`)].join('\n'),
    noSpacesYet: () => `nothing here yet. make one with: ${CMD} new "my show"`,

    updated: (from, to) => `${from} → ${to}. your work was not touched.`,
    upToDate: (version) => `${version} — already the newest.`,
    updateAvailable: (current, next) => style.dim(`${current} → ${next} available — ${CMD} update`),
    rolledBack: (to) => `back on ${to}. your work was not touched.`,
    noPrevious: () => 'nothing to roll back to — only one version is installed.',
    updateFailed: (version) => `update failed, still on ${version}. your work was not touched.`,

    // An update opens a copy of your work before it commits to anything. This
    // line is what that second or two is.
    rehearsing: () => style.dim('  checking it can open your work…'),

    snapshotTaken: (dir) => style.dim(`  this update changes how your work is stored — copy kept at ${dir}`),

    // "Not the same version" is not "newer". A machine installed from a file,
    // or running an rc, is ahead of the feed and must not be walked backwards.
    aheadOfRelease: (mine, theirs) =>
        `${mine} is newer than the published ${theirs} — nothing to update to.\n`
        + `  install it anyway with:  ${CMD} update --force`,

    // The one an update cannot undo by itself: the app goes back, the data
    // does not. Said BEFORE anything moves.
    rollbackCrossesSchema: (dataSchema, targetSchema, snapshot) =>
        `that version is older than your work.\n`
        + `  your work is stored in shape ${dataSchema}; that version reads ${targetSchema}\n\n`
        + `Rolling back would give you an app that misreads your own spaces rather\n`
        + `than one that fails — so nothing has been moved.\n`
        + (snapshot
            ? `  the copy taken before that update:  ${CMD} restore --snapshot ${snapshot}\n`
            : `  no snapshot was taken before that update\n`)
        + `  or, if you know the difference and accept it:  DI_ALLOW_OLDER_CODE=1`,

    snapshotList: (snapshots) => snapshots.length
        ? ['copies of your work, newest first:', ...snapshots.map((s) => `  ${s.name}`)].join('\n')
        : 'no snapshots yet — one is taken automatically before an update that changes how your work is stored.',

    snapshotRestored: (name) => `restored ${name}. what was there was moved aside, not deleted.`,

    // Says what is in the file and what is not. It used to say "your whole
    // di.iiii", and the light show was not in it; accounts still are not.
    backed: (file, size, { lightShow = false, agentChat = false } = {}) => [
        `saved ${file}${size ? ` (${size})` : ''}`,
        style.dim(`  inside: every space (scenes, projects, assets)${lightShow ? ', the light show' : ''}${agentChat ? ', the agent chat folder' : ''}, and this di.iiii's settings.`),
        style.dim('  not inside: accounts, sign-ins and the AI chat history — those stay with this machine.'),
        style.dim(`  read it back on any di.iiii with: ${CMD} restore FILE`)
    ].join('\n'),

    restoreWarning: (dataDir) => [
        `this replaces what is in ${dataDir}.`,
        style.dim('back it up first with: di backup')
    ].join('\n'),

    notInstalled: () => [
        'di.iiii is not installed here.',
        style.dim('install it with:  curl -fsSL https://diiii.xyz/get | sh')
    ].join('\n'),

    // The one screen an artist is asked to read when something is wrong. It
    // names the one way out, in the words install.sh and install.ps1 use:
    // Docker is not one, because the di command itself runs on node.
    noRuntime: () => [
        'di.iiii could not start on this machine.',
        '',
        '  node.js   not found, and nodejs.org could not be reached',
        '',
        `Install Node.js 22.15 or newer from ${style.cyan('https://nodejs.org')} (the LTS button),`,
        `then run:  ${CMD} up`,
        '',
        'Nothing was installed.'
    ].join('\n'),

    nodeTooOld: (found, needed) => [
        `node ${found} is too old — di.iiii needs ${needed} or newer.`,
        style.dim('di can download its own copy, or update yours from nodejs.org')
    ].join('\n'),

    pathHint: (binDir) => [
        style.dim('open a new terminal, or run:'),
        `  export PATH="${binDir}:$PATH"`
    ].join('\n'),

    // Printed even when the installer's own PATH already resolves: the shell
    // the artist ran curl|sh from predates the rc-file change and won't see
    // the command until a fresh one.
    freshTerminal: (cmd) => style.dim(`open a new terminal first — that puts ${cmd} on your PATH.`),

    pathHintWindows: () => style.dim('open a new terminal — PATH was updated for your user.'),

    nameTaken: (existing) => [
        `${existing} already exists on this machine and is not di.iiii.`,
        style.dim('installing as `dii` instead, so nothing of yours is shadowed.')
    ].join('\n'),

    uninstalled: (dataDir) => [
        'removed di.iiii.',
        style.dim(`your work is still at ${dataDir} — delete it yourself, or run: ${CMD} uninstall --with-data`)
    ].join('\n'),

    askForKey: () => 'paste the sync key for this space (minted in its settings online): ',
    checkingKey: () => style.dim('checking the key against the remote…'),

    linkRefused: (reason, spaceId) => ({
        unreachable: 'that address is not answering — check the url, and that you are online.',
        denied: 'the remote refused this key — mint a fresh one in the space settings online.',
        missing: `the remote answers, but has no space called ${spaceId}.`,
        'no-verbatim': 'that server is too old to read from safely — update it first.'
    })[reason] || `could not link: ${reason}`,

    linked: (spaceId, base) => [
        `${spaceId} is linked to ${style.cyan(base)}`,
        style.dim(`see where they stand with:  ${CMD} sync ${spaceId}`)
    ].join('\n'),

    notLinked: (spaceId) => [
        `${spaceId} is not linked to anything.`,
        style.dim(`link it with:  ${CMD} link ${spaceId} --remote <url>`)
    ].join('\n'),

    // The whole point of this report is what it refuses to claim: version
    // numbers are per-install counters and cannot be compared across sides,
    // so "in sync" is only ever said relative to a recorded baseline.
    syncReport: ({ spaceId, remote, local, remote_: online, audit }) => {
        const sideLine = (side) => !side?.reachable ? style.red('not answering')
            : !side.exists ? style.dim('no such space')
            : side.denied ? style.red('access refused')
            : [
                `v${side.version}`,
                `${side.objectCount} object${side.objectCount === 1 ? '' : 's'}`,
                `${side.assetIds.length} asset${side.assetIds.length === 1 ? '' : 's'}${side.missingAssetIds.length ? style.yellow(` (${side.missingAssetIds.length} missing here)`) : ''}`
            ].join(style.dim(' · '))
        const relationLine = {
            'unknown': 'unknown — nothing proves these two share history yet',
            'in-sync-as-of-last-sync': 'neither side has changed since the last sync',
            'local-ahead': 'this machine has changes the remote has not seen',
            'remote-ahead': 'the remote has changes this machine has not seen',
            'diverged': style.yellow('both sides changed since the last sync — they have diverged')
        }[audit.relation]
        const counts = (only, label) => only.length ? `${only.length} only ${label}` : null
        const direction = (name, d) => d.allowed
            ? `${name} — possible`
            : `${name} — refused: ${d.reasons[0] || 'unknown'}`
        return [
            `${style.bold(spaceId)}  ${style.dim(remote)}`,
            `  here    ${sideLine(local)}`,
            `  online  ${sideLine(online)}`,
            '',
            `  ${relationLine}`,
            [counts(audit.assets.onlyLocal, 'here'), counts(audit.assets.onlyRemote, 'online')].filter(Boolean).length
                ? `  assets: ${[counts(audit.assets.onlyLocal, 'here'), counts(audit.assets.onlyRemote, 'online')].filter(Boolean).join(style.dim(' · '))}`
                : null,
            [counts(audit.projects.onlyLocal, 'here'), counts(audit.projects.onlyRemote, 'online')].filter(Boolean).length
                ? `  projects: ${[`${audit.projects.common.length} shared`, counts(audit.projects.onlyLocal, 'here'), counts(audit.projects.onlyRemote, 'online')].filter(Boolean).join(style.dim(' · '))}`
                : null,
            '',
            `  ${style.dim(direction('push', audit.push))}`,
            `  ${style.dim(direction('pull', audit.pull))}`,
            '',
            style.dim('  nothing was written — this command only looks.')
        ].filter((line) => line !== null).join('\n')
    },

    // `di follow --help` and `di help follow`.
    followUsage: () => [
        style.bold(`${CMD} follow SPACE --from URL --key KEY`) + style.dim(' — join a space that lives on another di.iiii'),
        '',
        'both sides keep the whole work; edits travel both ways. The host\'s label, front door',
        'and visibility come too (never more public than either side has it).',
        `a new key for a follow that exists: ${CMD} follow SPACE --from URL --key - --into SPACE (takes effect while di runs)`,
        '',
        '  --from URL      where the other di.iiii answers, e.g. https://local.thedi.studio',
        `  --key KEY       the per-space sync key, minted on their machine with: ${CMD} invite SPACE`,
        `                  (${CMD} invite SPACE --manage: a key whose trash, hiding and moves of projects`,
        '                  made here reach the host too — the host\'s owner gives it on purpose;',
        `                  ${CMD} invite SPACE --actions on the host lists what keys did;`,
        `                  ${CMD} invite SPACE --undo KEYID takes one back and undoes what it did)`,
        '  --at ADDRESS    the ADDRESS PIN — the name in --from stays, but the socket goes',
        '                  to this address instead of whatever it resolves to. For when',
        '                  --from names a machine this one can only reach somewhere else —',
        '                  a Tailscale IP, say — and there is no hosts-file edit to make.',
        `  --into SPACE    merge into a space of that name that already exists here`,
        '  --from-now      the start, and the default: nothing from either side\'s past is',
        '                  replayed; the two copies are compared once and only what happens',
        '                  after is carried',
        '  --replay        the old start: read both logs from their beginning (for history',
        '                  the other side has never seen). Not for a space both already hold.',
        '  --take-host     when the two copies differ and this one holds work the host lacks,',
        '                  the host wins. A restore point is taken first; used once, then cleared',
        '  --take-mine     the same, the other way: this copy becomes the host\'s. Restore point',
        '                  taken on the host first; used once, then cleared',
        '                  (with neither, a difference where this copy is ahead is REFUSED and',
        `                  shown in ${CMD} follows). On a space already followed, either one`,
        `                  alone is enough: ${CMD} follow SPACE --take-mine uses that follow's address and key`,
        '  --insecure      allow a key to travel over plain http to a public address (http to',
        '                  localhost, .local, LAN and Tailscale addresses needs no flag)',
        '',
        style.dim(`  ${CMD} follows          what this install is following`),
        style.dim(`  ${CMD} wifi             open this install to the wifi for guests (--stop closes, --status asks)`),
        style.dim(`  ${CMD} unfollow SPACE   stop carrying edits`),
        style.dim(`  ${CMD} post draft|show|send|channels   share a post to Telegram, Bluesky, Mastodon`),
    ].join('\n'),

    // `di mcp --help` and `di help mcp`. Printed instead of starting the
    // server, which is what --help used to do — silently, on stdin.
    mcpUsage: () => [
        style.bold(`${CMD} mcp`) + style.dim(' — hand this di.iiii to an agent that speaks MCP'),
        '',
        'not a server you leave running: the agent starts it, talks to it over stdin,',
        'and it ends with the conversation.',
        '',
        `  claude mcp add di -- ${CMD} mcp`,
        `  ${CMD} mcp --port N       talk to a di.iiii running somewhere other than 4000`,
        `  ${CMD} mcp --tier dev     talk to dev.diiii.xyz, as the person ${CMD} login signed in (--base URL: any other)`,
        '',
        'reading and private moves just run. public moves — making a space public, minting',
        'an invite link, deleting a space — are refused unless the agent was started with',
        'DI_MCP_ALLOW_PUBLIC=1, and each one still has to carry confirm: true.'
    ].join('\n'),

    // ── the keeper ──────────────────────────────────────────────────────
    // Plain about size and about what it cannot do. A person deciding whether
    // to spend 859 MiB on a thing should be told what they get for it in the
    // same breath, and told that this small model is not the one that writes.
    keeperGetting: (model, build) => [
        `fetching the keeper — ${model.name}, ${(model.bytes / 1e6).toFixed(0)} MB`,
        style.dim(`${model.licence}. llama.cpp ${build} runs it.\nonce. then it is yours, offline, forever.`)
    ].join('\n'),

    keeperAlreadyHere: (name, root) => `${name} is already here — ${root}`,

    keeperReady: (name, port, installed) => [
        `${name} is answering on ${port}.`,
        installed
            ? style.dim('di.iiii will use it whenever there is no Claude key and no internet.')
            : style.dim(`install di.iiii and it will use this — ${CMD} up`)
    ].join('\n'),

    keeperRunning: (name, port) => style.dim(`keeper: ${name} on ${port}`),

    chatGetting: (version) => [
        `fetching the chat — OpenCode ${version}, once.`,
        style.dim('MIT, about 100 MB. it stays in di\'s own folder.\nan OpenCode of yours is not touched.')
    ].join('\n'),
    chatComing: (seconds) => style.dim(`coming, ${seconds} s`),
    chatBefore: (version) => `opening the one that is here, OpenCode ${version}.`,
    chatWaking: (model) => style.dim(`${model.name} wakes up…`),
    chatKeeperSilent: (port) => [
        'the keeper did not start.',
        `maybe another program has its place (${port}).`,
        style.dim('Enter  open with OpenCode\'s free models, online\nn      leave it')
    ].join('\n'),
    chatReady: () => `the chat is here. ${CMD} chat opens it.`,
    chatOfferKeeper: (model) => [
        'no model runs on this machine yet.',
        `get the small one? ${model.name}, ${(model.bytes / 1e6).toFixed(0)} MB, once.\nit answers with no internet and no account.`,
        style.dim(`Enter  yes, get it\nn      no, OpenCode's free models, online\nlater  ${CMD} keeper get`)
    ].join('\n'),
    chatUsage: () => [
        style.bold(`${CMD} chat`) + style.dim(' — a chat in this terminal, with the models of this machine'),
        '',
        'OpenCode in di\'s look. it finds what already answers here: the keeper, llama.cpp,',
        'Ollama, LM Studio. a small model gets the helper, which reads your files and',
        'changes nothing. Tab goes to Build, which can change them, and back.',
        '',
        `  ${CMD} chat              open it here`,
        `  ${CMD} chat FOLDER       open it in a folder`,
        `  ${CMD} chat --continue   go on with the last talk`,
        `  ${CMD} chat run "..."    one question, one answer`,
        `  ${CMD} chat get          fetch it now (about 100 MB, once) and open nothing`,
        '',
        'a model on another computer of yours: DI_CHAT_MODELS=http://ADDRESS:PORT',
        'OpenCode\'s own free models are in its list too. they run on its servers: what you',
        'type to them leaves this machine.'
    ].join('\n'),

    keeperRemoved: () => 'the keeper is gone. your work is untouched.',

    keeperStatus: (status, model) => {
        if (!status.installed) {
            return [
                `no keeper on this machine.`,
                style.dim(`${CMD} keeper get   ${model.name}, ${(model.bytes / 1e6).toFixed(0)} MB, ${model.licence} — answers with no internet and no account`)
            ].join('\n')
        }
        return [
            `${status.model}${status.modelComplete ? '' : style.dim(' — INCOMPLETE, run keeper get again')}`,
            `  ${status.running ? `answering on ${status.port}` : 'not running'}`,
            `  ${status.wired ? 'di.iiii is pointed at it' : style.dim('di.iiii is pointed somewhere else — check LLM_BASE_URL')}`,
            style.dim(`  ${status.root}`)
        ].join('\n')
    },

    // ── the NDI runtime ─────────────────────────────────────
    // Said plainly, because the reason di.iiii cannot just include this is a
    // licence and not a technical excuse, and a person is owed that in one
    // sentence rather than a link to a page about copyleft.
    ndiGetting: (download) => [
        `fetching the NDI runtime — ${(download.bytes / 1e6).toFixed(0)} MB, from Vizrt`,
        style.dim('di.iiii cannot ship it — the platform is AGPL, the runtime is Vizrt\'s. once,'),
        style.dim('then it is yours, and no admin password was needed for any of it.')
    ].join('\n'),

    ndiAlreadyHere: (library) => `the NDI runtime is already here — ${library}`,

    ndiReady: (status, verified) => {
        const lines = [`NDI is ready — ${(status.bytes / 1e6).toFixed(0)} MB${status.variant ? `, ${status.variant}` : ''}`]
        if (verified?.checked && verified.ok) lines.push(style.dim(`  ${verified.version}`))
        else if (verified?.checked) lines.push(style.dim(`  di.iiii could not load it: ${verified.reason || 'unknown'}`))
        else if (verified?.why) lines.push(style.dim(`  not loaded yet — ${verified.why}`))
        lines.push(style.dim(`  restart it to pick this up — ${CMD} down && ${CMD} up`))
        return lines.join('\n')
    },

    ndiRemoved: () => 'the NDI runtime is gone. your work is untouched.',

    // `di ndi scan` — the running di.iiii's autoscan. A count is printed only when
    // the server is actually looking: "no runtime" is never "no sources".
    ndiScan: (scan, { now = Date.now() } = {}) => {
        const ago = (at) => (typeof at === 'number' ? `${Math.max(0, Math.round((now - at) / 1000))} s ago` : '')
        if (scan.state === 'no-runtime') {
            return [
                'cannot look — this di.iiii has no NDI runtime.',
                style.dim(`  ${scan.how || `${CMD} ndi get, then ${CMD} down && ${CMD} up`}`)
            ].join('\n')
        }
        if (scan.state === 'error') return `cannot look — the NDI runtime would not start: ${scan.detail || scan.reason || 'no reason given'}`
        if (scan.state === 'off') return 'the autoscan is off on this di.iiii.'
        const present = (scan.sources || []).filter((source) => source.present)
        const gone = (scan.sources || []).filter((source) => !source.present)
        const head = scan.state === 'running'
            ? `NDI on the network: ${scan.count}`
            : `NDI on the network: unknown — the scan is ${scan.state}${present.length ? ' (the list below is the last reading)' : ''}`
        const lines = [head]
        for (const source of present) lines.push(`  ${source.name}${source.address ? style.dim(`  ${source.address}`) : ''}${style.dim(`  seen since ${ago(source.firstSeen)}`)}`)
        // The most recent departures only: the server remembers ten minutes of them.
        const recent = [...gone].sort((a, b) => (b.goneSince || 0) - (a.goneSince || 0))
        for (const source of recent.slice(0, 5)) lines.push(style.dim(`  ${source.name}  gone ${ago(source.goneSince)}`))
        if (recent.length > 5) lines.push(style.dim(`  … and ${recent.length - 5} more gone in the last ten minutes`))
        return lines.join('\n')
    },

    ndiScanEvent: (scan, { now = Date.now() } = {}) => {
        const at = new Date(now).toTimeString().slice(0, 8)
        const change = scan.change
        if (!change) return style.dim(`${at}  ${scan.state === 'running' ? `scanning — ${scan.count} on the network` : `scan ${scan.state}${scan.how ? ` — ${scan.how}` : ''}`}`)
        const lines = []
        for (const source of change.appeared || []) lines.push(`${at}  + ${source.name}${source.address ? style.dim(`  ${source.address}`) : ''}`)
        for (const source of change.gone || []) lines.push(`${at}  - ${source.name}`)
        for (const source of change.changed || []) lines.push(`${at}  ~ ${source.name}${style.dim(`  now ${source.address}`)}`)
        lines.push(style.dim(`${at}  ${scan.count ?? '?'} on the network`))
        return lines.join('\n')
    },

    ndiScanFailed: (why) => `could not read the NDI scan — ${why}`,

    ndiUnsupported: (platform) => [
        `NDI publishes no runtime for ${platform}.`,
        style.dim('linux, macOS and windows only.')
    ].join('\n'),

    ndiStatus: (status) => {
        if (!status.supported) return ui.ndiUnsupported(status.platform)
        if (!status.installed) {
            return [
                'no NDI runtime on this machine.',
                style.dim(`${CMD} ndi get   one download from Vizrt, then di.iiii can send and receive on the network`)
            ].join('\n')
        }
        const lines = [
            `NDI ${status.version}${status.variant ? ` — ${status.variant}` : ''}`,
            `  ${(status.bytes / 1e6).toFixed(0)} MB${status.fetchedAt ? `, fetched ${String(status.fetchedAt).slice(0, 10)}` : ''}`,
            `  ${status.wired ? 'di.iiii is pointed at it' : style.dim('di.iiii is pointed somewhere else — check DI_NDI_LIB')}`,
            style.dim(`  ${status.library}`)
        ]
        if (status.sha256) lines.push(style.dim(`  sha256 ${String(status.sha256).slice(0, 16)}…`))
        // Said, not hidden: this one was not put here by `ndi get`, so the
        // version is the line we look for and not the version we fetched.
        else lines.push(style.dim('  put here by hand — no receipt, so the version above is the runtime line, not a reading'))
        return lines.join('\n')
    },

    ndiUsage: () => [
        style.bold(`${CMD} ndi`) + style.dim(' — put di.iiii on the network as a video source'),
        '',
        'with this, a picture operator can be sent to any other machine on the wire,',
        'and another machine\'s source can be taken in as an operator. OBS, Resolume and',
        'a projector box all see it as a camera.',
        '',
        `  ${CMD} ndi get      fetch the runtime (9–225 MB once, depending on the machine)`,
        `  ${CMD} ndi status   whether it is here, and whether di.iiii can load it`,
        `  ${CMD} ndi remove   take it off this machine`,
        `  ${CMD} ndi scan     every NDI source on the network right now (--watch: follow it live)`,
        '',
        style.dim('  --force           fetch it again even if it is already here'),
        style.dim('  --variant NAME    a different linux build (a raspberry pi is not x86_64)'),
        style.dim('  --sha256 HEX      refuse the download unless it matches'),
        '',
        'it is fetched and never bundled, for the same reason the keeper is: di.iiii is',
        'AGPL-3.0 and this runtime is Vizrt\'s under their own terms. nothing is',
        'downloaded until you type get. it needs no admin rights — it lands in your',
        'own di folder, not in the system.',
        '',
        style.dim('NDI® is a registered trademark of Vizrt NDI AB — https://ndi.video')
    ].join('\n'),

    keeperUsage: () => [
        style.bold(`${CMD} keeper`) + style.dim(' — the small model that comes with di.iiii'),
        '',
        'a model on your own machine. no account, no key, and no internet after the',
        'first fetch. di.iiii uses it when there is no Claude key, or when the',
        'internet is gone — which at a venue is most of the time.',
        '',
        `  ${CMD} keeper get      fetch it and start it (about 920 MB, once)`,
        `  ${CMD} keeper status   whether it is here, and whether it is answering`,
        `  ${CMD} keeper remove   take it off this machine`,
        '',
        style.dim('  --force         fetch it again even if it is already here'),
        style.dim('  --build TAG     a different llama.cpp release than the pinned one'),
        '',
        'it is small on purpose: it answers a question and it routes a request. it is',
        'not the model that writes your show — that is what a Claude key is for.'
    ].join('\n'),

    // ── the stage machine ───────────────────────────────────────────────
    // A machine under a projector has nobody standing at it. Every line here
    // is written for someone reading it over ssh, or once, at the venue, before
    // they walk away from the box for three weeks.

    // What `join` prints. The §5 list — what this does NOT do — is said here,
    // once, plainly, because every one of those is a thing a person will
    // otherwise assume happened.
    stageJoined: ({ spaceId, remote, url, at = null, browser, autostart, autostartWhy = null }) => [
        `this machine is a stage — ${style.cyan(spaceId)} on ${remote.replace(/\/serverXR$/, '')}`,
        at ? style.dim(`  the name stays — the socket goes to ${at}.`) : null,
        '',
        `  ${style.cyan('server'.padEnd(10))}${url}${style.dim(' — the supervisor starts it, and starts it again if it stops')}`,
        `  ${style.cyan('screens'.padEnd(10))}black, then the mapping in that space — one kiosk per screen a mapping names on the desk, and never an error page`,
        `  ${style.cyan('autostart'.padEnd(10))}${autostart
            ? `${autostart.kind}${style.dim(` — ${autostart.note}`)}`
            : style.yellow(`none — ${autostartWhy || 'this machine refused every autostart entry'}`)}`,
        autostart && !autostart.restartsOnFailure
            ? style.yellow('             it starts at login and does NOT restart if it dies — di stage status will keep saying so')
            : null,
        `  ${style.cyan('awake'.padEnd(10))}held while the supervisor runs${style.dim(' — no power setting on this machine was changed')}`,
        `  ${style.cyan('browser'.padEnd(10))}${browser}`,
        '',
        'it does not:',
        style.dim('  sign this machine in, or switch it on after a power cut'),
        style.dim('  replace the desktop, or install a browser, OBS or NDI'),
        style.dim('  make the network between the machines'),
        '',
        style.dim(`  ${CMD} stage status   what each screen is showing, and why not`),
        style.dim(`  ${CMD} stage leave    put this machine back exactly as it was`)
    ].filter((line) => line !== null).join('\n'),

    // `--dry-run`: the same join, written down and not done.
    stagePlanned: (plan) => [
        `nothing was changed. this is what ${CMD} stage join would do:`,
        '',
        `  follow    ${plan.follow.spaceId} from ${plan.follow.from}${plan.follow.at ? ` (socket to ${plan.follow.at})` : ''}`,
        `  write     ${plan.writes.join('\n            ')}`,
        `  di.env    ${plan.env.map(([key, value]) => `${key}=${value}`).join(', ')}`,
        `  autostart ${plan.autostart ? `${plan.autostart.kind}\n            ${plan.autostart.path}` : 'none available on this platform'}`,
        `  browser   ${plan.browser || style.yellow('none found — name one with --browser')}`,
        `  run       ${plan.supervisor.join(' ')}`,
        '',
        style.dim('  every one of those is written into stage/stage.json, and stage leave removes only those.')
    ].join('\n'),

    stageNoBrowser: () => [
        'no Chromium on this machine, and di does not install one.',
        style.dim(`install Chrome, Chromium or Edge, or name the one you have: ${CMD} stage join … --browser /path/to/chrome`)
    ].join('\n'),

    stageNotJoined: () => [
        'this machine is not a stage.',
        style.dim(`${CMD} stage join <space> --from <url> --key <key>`)
    ].join('\n'),

    stageLeft: (done, keepSpace) => [
        'this machine is no longer a stage.',
        ...done.map((line) => style.dim(`  ${line}`)),
        style.dim(keepSpace
            ? '  the space stays, and keeps carrying edits.'
            : '  your work is where it was — only what join wrote was removed.')
    ].join('\n'),

    // The one screen an operator reads from somewhere else. Exit code 1 when a
    // screen is not showing, so it can be a health check rather than a look.
    stageStatus: (status) => {
        if (!status.joined) return ui.stageNotJoined()
        const label = (key) => (key.startsWith('screen:') ? key.slice(7) : key).padEnd(11)
        return [
            `${style.bold(status.space)}  ${style.dim(String(status.from || ''))}${status.at ? style.dim(` · ${status.at}`) : ''}`,
            '',
            ...status.rows.map((row) => `  ${row.ok ? style.cyan(label(row.key)) : style.yellow(label(row.key))}${row.text}`),
            status.version && status.version.known && !status.version.same
                ? `\n${style.yellow('  the version that joined is not the one running now — a mapping edited by an older build loses what that build does not know about.')}`
                : null
        ].filter((line) => line !== null).join('\n')
    },

    // `di down` on a stage machine stops a server the supervisor will put
    // straight back. Said, rather than left to be discovered by someone
    // watching a wall come back on by itself.
    downOnStage: () => [
        style.yellow('this machine is a stage — the supervisor will start it again within a few seconds.'),
        style.dim(`to stop for good: ${CMD} stage leave, then ${CMD} down`)
    ].join('\n'),

    stageUsage: () => [
        style.bold(`${CMD} stage join SPACE --from URL`) + style.dim(' — make this machine the one under the projector'),
        '',
        'one entry at login, one supervisor. it keeps the server up, keeps a black-first',
        'kiosk on the screen, and holds the machine awake for exactly as long as it runs.',
        'nothing on this OS is changed permanently, and `stage leave` removes only what',
        '`stage join` wrote down.',
        '',
        `  --from URL      where the other di.iiii answers, e.g. https://local.thedi.studio`,
        `  --key KEY       the per-space sync key (${CMD} invite SPACE on their machine); --key - reads the pipe`,
        '  --at ADDRESS    the address pin — the name in --from stays, the socket goes here',
        '  --project ID    which mapping the one screen shows when no mapping names this machine on the desk',
        '  --browser PATH  the Chromium to run. di never installs one',
        '  --name NAME     what this machine calls itself on the rig',
        '  --lan           answer on this wifi too, for phones in the room',
        '  --dry-run       print what it would do and change nothing',
        '',
        style.dim(`  ${CMD} stage status          the server, the follow, the autostart, each screen and what it shows`),
        style.dim(`  ${CMD} stage status --json   the same, for something that is not a person`),
        style.dim(`  ${CMD} stage restart         put the supervisor back`),
        style.dim(`  ${CMD} stage leave           undo exactly what join did`),
        style.dim(`  ${CMD} stage leave --keep-space   …but keep following the space`),
        '',
        'one screen, one mapping. which display shows which project is the next piece of',
        'work, and until it lands a stage machine drives the screen it is given.'
    ].join('\n'),

    serviceUsage: () => [
        style.bold(`${CMD} service install`) + style.dim(' — systemd keeps the server up, and starts it again if it dies'),
        '',
        'without it, the server runs on its own after `up` and nothing notices if it stops.',
        'with it, the server is a systemd user unit: started at login, restarted within',
        'seconds whenever it exits unasked (a crash, a stray kill), logged to the journal.',
        `${CMD} up, down, status, logs and update drive the unit from then on — nothing else changes.`,
        'linux with systemd only; on other machines di starts the server itself, as before.',
        '',
        `  --name NAME     the unit's name (default: the unit file ${'di-server.service'}), e.g. a second install on one machine`,
        '',
        style.dim(`  ${CMD} service status   the unit, its main pid, how often it was restarted`),
        style.dim(`  ${CMD} service remove   undo exactly what install did — the server keeps running, unsupervised`)
    ].join('\n'),

    serviceNoSystemd: () => 'this machine has no systemd user manager, so there is nothing to hand the server to.\n'
        + `${CMD} up keeps starting it itself, as before.`,
    serviceNotInDocker: () => 'this supervises the node install only; a docker install is started by docker compose and is not covered yet.',
    serviceBadName: (name) => `"${name}" is not a name di will give a unit — letters, digits, ".", "_" and "-", without ".service".`,
    serviceOtherName: (name) => `this install is already supervised as ${name}.service — ${CMD} service remove first.`,
    serviceInstalled: (svc, started) => [
        `installed ${svc.unit} — systemd now keeps di.iiii up, and starts it at login.`,
        style.dim(`  unit  ${svc.unitFile}`),
        style.dim(`  log   journalctl --user -u ${svc.unit}   (or ${CMD} logs)`),
        started ? null : style.dim(`  not started now — ${CMD} up starts it under systemd`),
        style.dim(`  undo  ${CMD} service remove`)
    ].filter(Boolean).join('\n'),
    serviceRemoved: (svc) => `removed ${svc.unit}. ${CMD} up starts the server itself again, unsupervised.`,
    serviceNone: () => `nothing supervises this install — ${CMD} service install hands it to systemd.`,
    serviceStatus: (svc, unit) => [
        `${svc.unit}  ${unit.state}${unit.sub ? ` (${unit.sub})` : ''}  ${unit.enabled || ''}`.trimEnd(),
        style.dim(`  main pid ${unit.mainPid || '-'} · restarted ${unit.restarts} time${unit.restarts === 1 ? '' : 's'} since it was started`),
        style.dim(`  unit ${svc.unitFile}`)
    ].join('\n'),
    // One line under `di status`. A unit systemd has given up on is the one
    // thing here a person must hear: it will not come back by itself.
    supervisorLine: (svc, unit) => {
        if (unit.state === 'failed') return `systemd gave up on ${svc.unit} (${unit.result || 'failed'}) — ${CMD} logs says why; ${CMD} up tries again.`
        if (unit.active) return style.dim(`kept up by systemd (${svc.unit}, pid ${unit.mainPid || '-'}, restarted ${unit.restarts}×)`)
        if (unit.sub === 'auto-restart') return `systemd is restarting ${svc.unit} (restarted ${unit.restarts}× so far) — ${CMD} logs says why.`
        return style.dim(`${svc.unit} is stopped — ${CMD} up starts it under systemd.`)
    },
    unsupervisedWhileInstalled: (svc) => `answering, but not under ${svc.unit} — a server started some other way. ${CMD} down && ${CMD} up puts it under systemd.`,

    // ── di login ────────────────────────────────────────────────────────
    // A person is asked for one thing: type a code in the browser they are
    // already signed in with. Nothing here says how that works underneath, and
    // nothing prints the login itself — only who it is, and where.
    loginAsk: ({ host, address, code, minutes, opening }) => [
        `sign in to ${host}`,
        '',
        `  1. open  ${style.cyan(address)}${opening ? style.dim('   (opening it for you)') : ''}`,
        `  2. type  ${style.bold(code)}`,
        '',
        style.dim(`waiting for you to approve it there — the code runs out in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} · Ctrl-C to stop`)
    ].join('\n'),
    connectAsk: ({ host, address, code, minutes, opening }) => [
        `connect this machine to ${host}`,
        '',
        `  1. open  ${style.cyan(address)}${opening ? style.dim('   (opening it for you)') : ''}`,
        `  2. type  ${style.bold(code)}   then tick your spaces and press "Connect this machine"`,
        '',
        style.dim(`waiting for you to approve it there — the code runs out in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} · Ctrl-C to stop`)
    ].join('\n'),
    connectFollowed: (spaceId) => `  ${style.bold(spaceId)} — following (from now on)`,
    connectSkippedWork: (spaceId, count) => `  ${style.bold(spaceId)} — skipped: this copy holds ${count} ${count === 1 ? 'project' : 'projects'} the host lacks. nothing was changed. choose: ${CMD} follow ${spaceId} --from HOST --take-host (host wins) or --take-mine (this copy wins)`,
    connectSkippedWhy: (spaceId, reason) => `  ${style.bold(spaceId)} — skipped: ${reason}. nothing was changed.`,
    connectDone: (host, name, followed, skipped) => `connected to ${host} as ${style.bold(name)}: following ${followed} ${followed === 1 ? 'space' : 'spaces'}${skipped ? `, skipped ${skipped}` : ''}. undo: ${CMD} disconnect`,
    connectNone: (host) => `nothing to connect on ${host}: this account owns or edits no space there.`,
    syncNothingNew: () => 'connected: no new spaces since the last check.',
    syncNoKey: () => `could not stay connected: no live connect key is kept here. run ${CMD} connect again.`,
    syncRefused: (host, status) => `could not check ${host} for new spaces (${status ? `answered ${status}` : 'no answer'}). nothing changed; ${CMD} connect --sync tries again.`,
    loginOfferConnect: () => `press Enter to connect this machine to all your spaces now (${CMD} connect), or type n to skip.`,
    connectNotInstalled: () => 'connect needs an installed di on this machine — run di install first.',
    disconnectDone: (stopped, kept) => `disconnected: stopped ${stopped} ${stopped === 1 ? 'follow' : 'follows'} and ended their keys. your work on this machine was not touched.${kept ? ` ${kept} left as they were (their key is not a connect key).` : ''}`,
    disconnectNothing: () => 'nothing was connected here — nothing changed.',
    loginDone: (host, name) => [
        `signed in as ${style.bold(name)} on ${host}.`,
        style.dim('this terminal can read and edit your spaces and projects. it cannot publish or delete a space, or change who owns or edits one — those stay in the browser.')
    ].join('\n'),
    loginAlready: (host, name) => `already signed in to ${host} as ${style.bold(name)} — nothing changed. ${CMD} login --force signs in again.`,
    loginEnded: (host) => `the login stored for ${host} has ended — signing in again.`,
    loginDenied: () => `it was denied in the browser — nothing was saved. ${CMD} login to try again.`,
    loginRanOut: () => `the code ran out — run ${CMD} login again.`,
    loginStopped: () => `${process.stdout.isTTY ? '\n' : ''}stopped — nothing was saved.`,
    loginNoAccounts: () => 'this di.iiii has no accounts to sign in to (it runs without sign-in).',
    loginNotHere: (host) => `${host} does not answer a sign-in — is it a di.iiii, and an up-to-date one?`,
    loginDown: (host, tries) => (tries > 1
        ? `could not reach ${host} — gave up after ${tries} tries in a row. check the network, then run ${CMD} login again.`
        : `could not reach ${host} — check the address and the network.`),
    loginRedirected: (host, to) => `${host} answered with a redirect${to ? ` to ${to}` : ''} — nothing was sent on. use the address it points to: ${CMD} login --to ADDRESS`,
    loginRateLimited: () => `too many tries just now — wait a minute, then run ${CMD} login again.`,
    loginRefused: (host, status, code) => `${host} refused the sign-in (${status}${code ? `, ${code}` : ''}).`,
    loginOdd: (host) => `${host} answered with something this ${CMD} does not understand — is it up to date? nothing was saved.`,
    loginNotSaved: (host, why) => `signed in to ${host}, but could not keep the login on this machine (${why}) — run ${CMD} login again once that is fixed.`,
    loginCleartext: (host) => `${host} is plain http on a network that is not yours — the login would travel in the clear. use https, or say so out loud: --insecure`,
    loginTargetBoth: () => `--tier or --to, not both — ${CMD} login --tier dev|prod|local, or ${CMD} login --to https://example.org`,
    loginBadTier: (tier) => `${tier ? `no such tier: ${String(tier).slice(0, 40)}` : '--tier wants a name'} — one of dev, prod, local. for any other di.iiii: ${CMD} login --to https://example.org`,
    loginBadAddress: (text) => `${text ? `"${String(text).slice(0, 60)}" is not an address` : '--to wants an address'} — for example ${CMD} login --to https://example.org`,
    loginAddressHasPath: (site) => `${String(site).slice(0, 60)} is an address with a path — a login is for the whole di.iiii, not one page. use just the address: ${CMD} login --to ${String(site).slice(0, 60)}`,
    loginEnvWins: () => style.yellow(`DI_TOKEN is set in this environment and wins: the SDK, ${CMD} mcp and ${CMD} move use that token, not the login ${CMD} login keeps.`),
    /** The command that signs in to this target again, flags included. */
    loginAgain: ({ key, site }) => `${CMD} login${key === 'dev' ? '' : (['local', 'prod'].includes(key) ? ` --tier ${key}` : ` --to ${site}`)}`,
    whoamiIs: ({ host, name, label, ends }) => [
        `signed in as ${style.bold(name)} on ${host}`,
        label ? style.dim(`  this terminal: ${label}`) : null,
        ends ? style.dim(`  ends ${ends} if it is not used before then — every use moves that date forward`) : null
    ].filter(Boolean).join('\n'),
    whoamiNone: (host, again) => `not signed in to ${host} — ${again}`,
    whoamiEnded: (host, again) => `this terminal's login to ${host} has ended (ended in the browser, or unused for too long) — ${again}`,
    whoamiDown: (host) => `could not reach ${host} to check — the login is still stored here, and may be fine.`,
    logoutDone: (host) => `signed out of ${host} — the login is ended there and removed here.`,
    logoutAlready: (host) => `signed out of ${host} — the host had already ended it; removed here.`,
    logoutNotTold: (host, list) => `removed here, but could not end it on ${host} — it stays valid there until it runs out or you end it in the browser: ${list}`,
    logoutNone: (host) => `not signed in to ${host} — nothing to do.`,
    logoutNotRemoved: (host, why) => `could not remove the login for ${host} from this machine (${why}) — it is still there.`,

    // `di login --help`, `di logout --help`, `di whoami --help` and `di help login`.
    connectUsage: () => [
        style.bold(`${CMD} connect`) + style.dim(' — one sign-in, every space of yours on this machine'),
        '',
        `same sign-in as ${CMD} login (no stored login needed). the terminal shows a short code; you type it in the browser you are signed in with,`,
        'see the spaces you own or edit (all ticked), and press "Connect this machine". this machine then follows each one.',
        'a space that already exists here with work the host lacks is skipped and named — never overwritten.',
        '',
        `  ${CMD} connect              connect to dev.diiii.xyz`,
        `  ${CMD} disconnect           stop every follow connect made and end its keys; your work is not touched`,
        '',
        '  --from URL   another di.iiii (default: the dev host, as for login)',
        '  --no-open    do not open the browser for you'
    ].join('\n'),
    loginUsage: () => [
        style.bold(`${CMD} login`) + style.dim(' — sign in once on this machine, from the terminal'),
        '',
        'the terminal shows a short code; you type it in the browser you are already signed',
        `in with. after that ${CMD}, ${CMD} mcp and the agents you start here act as you in your`,
        'spaces — no more trip to the browser for every space.',
        '',
        `  ${CMD} login                sign in to dev.diiii.xyz`,
        `  ${CMD} whoami               who this terminal is signed in as, and until when`,
        `  ${CMD} logout               end it — on the host and on this machine`,
        '',
        '  --tier dev|prod|local   another di.iiii of ours (default dev)',
        '  --to URL                any other di.iiii, e.g. https://example.org',
        '  --label NAME            what the browser lists this terminal as (default: this machine)',
        '  --no-open               do not open the browser for you',
        '  --force                 sign in again even if this terminal already is',
        '  --insecure              allow plain http to an address that is not yours',
        '',
        'a terminal login can read and edit your spaces and projects. it cannot publish or',
        'delete a space, or change who owns or edits one — those stay in the browser.',
        'it ends when you end it (here, or in the list at /device on that di.iiii), or after',
        '90 days unused (a year at most). DI_TOKEN, when set, still wins — for CI.'
    ].join('\n'),

    usageFor: (name) => ({ mcp: () => ui.mcpUsage(), keeper: () => ui.keeperUsage(), chat: () => ui.chatUsage(), ndi: () => ui.ndiUsage(), follow: () => ui.followUsage(), stage: () => ui.stageUsage(), show: () => 'di show <command>: the show tools, read from a venue profile. Full help: di show help', service: () => ui.serviceUsage(), door: () => doorUsage(), login: () => ui.loginUsage(), connect: () => ui.connectUsage(), disconnect: () => ui.connectUsage(), logout: () => ui.loginUsage(), whoami: () => ui.loginUsage() })[name]?.() || null,

    help: () => [
        style.bold(CMD) + style.dim(' — di.iiii on your own machine'),
        '',
        `  ${CMD} up            start it, and open it`,
        `  ${CMD} down          stop it`,
        `  ${CMD} status        what is running, where, and how big`,
        `  ${CMD} open          open it in your browser`,
        '',
        `  ${CMD} new NAME      start a new space`,
        `  ${CMD} save SPACE    save it as one file you can carry anywhere`,
        `  ${CMD} open FILE     open a file someone saved (or ${CMD} open, for di.iiii itself)`,
        `  ${CMD} open FILE --to URL   open it on another di.iiii, with your login there (--as ID names it)`,
        `  ${CMD} spaces        what is in this di.iiii`,
        `  ${CMD} door add NAME   put a button on your home page, the address on standard input (${CMD} door, ${CMD} door rm NAME)`,
        `  ${CMD} tell USER "TEXT"   message another person's agent (${CMD} inbox, ${CMD} contacts; ${CMD} agents remote on|off)`,
        `  ${CMD} monitor report [--once]   send this machine to the overview (${CMD} monitor install-timer: every 30 s)`,
        `  ${CMD} monitor feed add chats --command "..."   set where this machine's chats come from (${CMD} monitor feed remove chats: undo)`,
        `  ${CMD} move PROJECT --to SPACE   move a project into another space (--dry-run to look first)`,
        `  ${CMD} backup        every space and the light show, in one file`,
        `  ${CMD} restore FILE  read one back in`,
        `  ${CMD} restore --snapshot   the copies taken automatically before an update`,
        '',
        `  ${CMD} mcp           hand this di.iiii to Claude, or any agent that speaks MCP`,
        `  ${CMD} keeper get    a small model on this machine — works with no internet`,
        `  ${CMD} chat          talk to it in this terminal, in di's look (${CMD} help chat)`,
        `  ${CMD} ndi get       video in and out over the network — OBS, Resolume, a projector`,
        '',
        `  ${CMD} login         sign in from the terminal, once — then ${CMD} and Claude act as you`,
        `  ${CMD} whoami        who this terminal is signed in as · ${CMD} logout ends it`,
        `  ${CMD} connect       one sign-in, then follow every space you own or edit · ${CMD} disconnect undoes it`,
        `  ${CMD} name          this install's network name and its own certificate (after ${CMD} login) · --status --renew --forget`,
        '',
        `  ${CMD} stage join SPACE --from URL   make this machine the one under the projector`,
        `  ${CMD} stage status  what it is showing, and why not · ${CMD} stage leave to undo it`,
        '',
        `  ${CMD} link SPACE --remote URL   connect one space to an online di.iiii`,
        `  ${CMD} sync SPACE    compare it with its online copy — writes nothing`,
        '',
        `  ${CMD} service install   systemd keeps it up and restarts it if it dies (linux)`,
        '',
        `  ${CMD} update        get the newest version — never touches your work`,
        `  ${CMD} update --from FILE   update from an artifact on this machine (no network)`,
        `  ${CMD} update --channel dev|stable   one run on a channel (dev = the build dev.diiii.xyz serves)`,
        `  ${CMD} channel [dev|stable]   show or set which channel this install follows`,
        `  ${CMD} autoupdate on|off|status   keep it on its channel by itself, every 5 minutes (Linux)`,
        `  ${CMD} logs [-f]     what the server is saying`,
        `  ${CMD} doctor        what this machine can and cannot do`,
        `  ${CMD} where         the three paths that matter`,
        `  ${CMD} uninstall     remove it, keep your work`,
        `  ${CMD} version       which di.iiii this is (also --version, -v)`,
        `  ${CMD} help mcp      more on one command (also ${CMD} mcp --help, ${CMD} help keeper, ${CMD} help follow)`,
        '',
        style.dim('  --port N     run somewhere other than 4000'),
        style.dim('  --lan        answer on this wifi too, for phones in the room — anyone on it can edit'),
        style.dim('  --guests     with --lan: visitors get their own space, not yours'),
        style.dim('  --verbose    show the docker/npm/node underneath'),
        ''
    ].join('\n')
}
