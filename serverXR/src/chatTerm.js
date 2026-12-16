// The chats' own terminals, on the owner's OWN di only (N9201 "the same chat but there", N9213, N9217).
// Every agent chat started by di-chat runs in tmux on its own socket (di-chat). This module is one more
// tmux client of that socket, in CONTROL MODE (tmux's documented protocol for programs that are terminals:
// `tmux -C`, man tmux "CONTROL MODE"), so the page shows the very same pane and types into it — not a copy.
// No native pty module: control mode speaks over plain pipes, and works the same on Linux and macOS.
//
// What a page can do here, and nothing else: list the chats, watch one (its screen, live), send it keys,
// type one line into it, close it the way it closes itself (/exit), start a new one (di-chat --bg), and
// start a stopped dev stack (di-dev up). The routes that reach this are gated in routes/chatTermRoutes.js:
// the local tier, an admin, a browser on this same machine at di's own address, di's own page.
//
// Size: a chat someone already looks at (his terminal window holds the lead) keeps ITS size — this client
// sets ignore-size and the page draws the pane at the pane's size. A chat nobody looks at takes the
// page's size. (A4: what he uses is never resized under him.)
const { spawn, execFile } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/
const PANE_RE = /^%\d+$/
const LINE_MAX = 2000
const KEYS_MAX = 4096
// A printable separator: with a \u001f one, CI's tmux 3.4 (Ubuntu 24.04) listed no chats at all, while
// tmux 3.8 did — 3.4 prints command output through utf8_stravisx (VIS_OCTAL), so \u001f
// came back as the text \037. Never go back to a control-character separator. The title, which may hold anything,
// is the LAST field, so a separator inside it cannot shift the others.
const SEP = '~|di|~'
const PANE_FIELDS = ['session_name', 'pane_id', 'pane_current_path', 'pane_width', 'pane_height', 'session_attached', 'session_activity', 'pane_dead', 'pane_title']
const START_EXIT = {
    2: 'the name or the wait was refused',
    3: 'a chat with this name already runs',
    4: 'it stopped at the folder-trust question: start it in a folder a chat already uses',
    5: 'no input box came up in time (another start question?): it was ended',
    1: 'it died at start'
}

// a title another tool left in the pane (di-show's window marker, 12-14): never a chat's name
const MARKER_RE = /^dishow-mark-\d+-\d+$/
const SESSION_TMUX_RE = /^([A-Za-z0-9][A-Za-z0-9_.-]{0,63}):@\d+\.(%\d+)$/

const isName = (name) => NAME_RE.test(String(name || ''))
const alive = (pid) => {
    try { process.kill(pid, 0); return true } catch (error) { return error?.code === 'EPERM' }
}

// Each Claude chat keeps a small file ~/.claude*/sessions/<pid>.json with its name, its session id and, when it
// runs in tmux, "tmux": "<session>:@<window>.%<pane>". That names the chat as the chat names itself (the pane title
// can be anything a tool wrote) and ties the pane to the Monitor's chat report (the report's id is the session id).
// Only a live process counts: after a reboot pane numbers start again.
function readSessionFiles(dirs) {
    const byPane = new Map()
    for (const dir of dirs) {
        let names
        try { names = fs.readdirSync(dir) } catch { continue }
        for (const file of names) {
            if (!/^\d+\.json$/.test(file)) continue
            let s
            try { s = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) } catch { continue }
            const m = SESSION_TMUX_RE.exec(String(s?.tmux || ''))
            const pid = Number(s?.pid)
            if (!m || !Number.isInteger(pid) || pid < 2 || !alive(pid)) continue
            byPane.set(`${m[1]} ${m[2]}`, {
                // eslint-disable-next-line no-control-regex -- control and direction characters are exactly what a name must not carry
                name: String(s.name || '').replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 120) || null,
                sessionId: /^[0-9a-f-]{8,64}$/i.test(String(s.sessionId || '')) ? String(s.sessionId) : null
            })
        }
    }
    return byPane
}
const defaultSessionDirs = () => {
    const home = os.homedir()
    let names
    try { names = fs.readdirSync(home) } catch { return [] }
    return names.filter((n) => /^\.claude[A-Za-z0-9_-]*$/.test(n)).map((n) => path.join(home, n, 'sessions'))
}
// eslint-disable-next-line no-control-regex -- control characters are exactly what a typed line must not carry
const oneLine = (text) => String(text ?? '').replace(/[\r\n]+/g, ' ').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, LINE_MAX)
const clamp = (n, lo, hi, fallback) => {
    const v = Math.round(Number(n))
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// %output data: bytes below 32 and the backslash come as \ooo octal; everything else is the raw byte.
// The line is read as latin1 so each byte stays one char, and turned back into bytes the same way.
function decodeOutput(data) {
    return Buffer.from(String(data).replace(/\\([0-7]{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8))), 'latin1')
}

function createChatTerm({
    socket = process.env.DI_CHAT_SOCKET || 'di-chat',
    tmux = process.env.DI_TMUX || 'tmux',
    diChat = process.env.DI_CHAT_BIN || 'di-chat',
    diDev = process.env.DI_DEV_BIN || 'di-dev',
    spawnImpl = spawn,
    execFileImpl = execFile,
    typePauseMs = (text) => 400 + Math.round(text.length / 2),
    closeWaitMs = 6000,
    sessionDirs = defaultSessionDirs
} = {}) {
    const run = (bin, args, { timeout = 5000, env, cwd } = {}) => new Promise((resolve) => {
        execFileImpl(bin, args, { timeout, env: env ? { ...process.env, ...env } : process.env, cwd, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
            resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), missing: error?.code === 'ENOENT' })
        })
    })
    const tm = (args, opts) => run(tmux, ['-L', socket, ...args], opts)

    async function list() {
        const [out, clients] = await Promise.all([
            tm(['list-panes', '-a', '-F', PANE_FIELDS.map((f) => `#{${f}}`).join(SEP)]),
            tm(['list-clients', '-F', `#{client_session}${SEP}#{client_control_mode}`])
        ])
        if (out.missing) return { ok: false, error: 'tmux is not installed on this computer' }
        // no tmux server on the socket = no chats yet; that is an empty list, not a failure
        if (out.code !== 0) return /no server running|error connecting|No such file/i.test(out.stderr) ? { ok: true, chats: [] } : { ok: false, error: out.stderr.trim().slice(0, 200) || 'tmux did not answer' }
        // who looks at each chat: a terminal window (his), or a page's watch (a control-mode client like this door's own)
        const terminals = {}
        const watches = {}
        for (const line of clients.code === 0 ? clients.stdout.split('\n') : []) {
            const [sess, control] = line.split(SEP)
            if (!sess) continue
            if (control === '1') watches[sess] = (watches[sess] || 0) + 1
            else terminals[sess] = (terminals[sess] || 0) + 1
        }
        let sessions = new Map()
        try { sessions = readSessionFiles(typeof sessionDirs === 'function' ? sessionDirs() : sessionDirs) } catch { /* names fall back to the pane */ }
        const seen = new Set()
        const chats = []
        for (const line of out.stdout.split('\n')) {
            if (!line.trim()) continue
            const split = line.split(SEP)
            const v = [...split.slice(0, PANE_FIELDS.length - 1), split.slice(PANE_FIELDS.length - 1).join(SEP)]
            const row = Object.fromEntries(PANE_FIELDS.map((f, i) => [f, v[i] ?? '']))
            if (seen.has(row.session_name) || !isName(row.session_name)) continue // the first pane of a session is the chat
            seen.add(row.session_name)
            const session = sessions.get(`${row.session_name} ${row.pane_id}`) || null
            const paneTitle = String(row.pane_title || '').replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 120)
            chats.push({
                name: row.session_name,
                pane: row.pane_id,
                title: session?.name || (MARKER_RE.test(paneTitle) ? '' : paneTitle) || row.session_name,
                sessionId: session?.sessionId || null,
                folder: row.pane_current_path,
                cols: Number(row.pane_width) || 0,
                rows: Number(row.pane_height) || 0,
                // terminal windows only: a page's watch is no window of his (12-14: six stuck watches made a chat look "held")
                watchers: clients.code === 0 ? terminals[row.session_name] || 0 : Number(row.session_attached) || 0,
                watches: watches[row.session_name] || 0,
                activity: Number(row.session_activity) || 0,
                ended: row.pane_dead === '1'
            })
        }
        return { ok: true, chats }
    }

    async function find(name) {
        if (!isName(name)) return null
        const all = await list()
        return all.ok ? all.chats.find((c) => c.name === name) || null : null
    }

    // One line, typed as keys (send-keys -l, never a paste: a paste reaches the chat as pasted content, not
    // as his turn), a pause the length of the text, then Enter. The same way di-chat-say types.
    async function typeLine(name, text) {
        const line = oneLine(text)
        if (!line) return { ok: false, status: 400, error: 'nothing to send' }
        const chat = await find(name)
        if (!chat) return { ok: false, status: 404, error: 'no such chat' }
        const typed = await tm(['send-keys', '-t', chat.pane, '-l', '--', line])
        if (typed.code !== 0) return { ok: false, status: 502, error: typed.stderr.trim() || 'tmux refused the keys' }
        await sleep(typePauseMs(line))
        const enter = await tm(['send-keys', '-t', chat.pane, 'Enter'])
        if (enter.code !== 0) return { ok: false, status: 502, error: enter.stderr.trim() || 'tmux refused Enter' }
        return { ok: true, chat: chat.name, typed: line }
    }

    // The chat closes itself: /exit, the way he would close it. Nothing is killed; if it is still there
    // after the wait (busy: the /exit waits in its box), that is said.
    async function close(name) {
        const sent = await typeLine(name, '/exit')
        if (!sent.ok) return sent
        const until = Date.now() + closeWaitMs
        while (Date.now() < until) {
            await sleep(500)
            if (!(await find(name))) return { ok: true, closed: true, chat: name }
        }
        return { ok: true, closed: false, chat: name, note: 'still open: it is busy, the /exit waits in its box' }
    }

    // A new chat in the background (di-chat --bg). The folder must be one a chat already runs in: those
    // passed the folder-trust question already, and a page never names a path of its own.
    async function start({ name, folder, first }) {
        if (!isName(name)) return { ok: false, status: 400, error: 'a short name: letters, digits, dot, dash, underscore' }
        const all = await list()
        if (!all.ok) return { ok: false, status: 502, error: all.error }
        if (all.chats.some((c) => c.name === name)) return { ok: false, status: 409, error: START_EXIT[3] }
        const folders = [...new Set(all.chats.map((c) => c.folder).filter(Boolean))]
        const cwd = folder && folders.includes(folder) ? folder : null
        if (!cwd) return { ok: false, status: 400, error: 'pick a folder a chat already runs in' }
        const out = await run(diChat, ['--bg'], { timeout: 60000, env: { DI_CHAT_NAME: name, DI_CHAT_SOCKET: socket }, cwd })
        if (out.missing) return { ok: false, status: 502, error: 'di-chat is not installed on this computer' }
        if (out.code !== 0) return { ok: false, status: 502, error: START_EXIT[out.code] || `di-chat stopped (exit ${out.code})`, detail: out.stderr.trim().slice(-400) }
        const line = oneLine(first)
        if (line) {
            const typed = await typeLine(name, line)
            if (!typed.ok) return { ok: true, chat: name, started: true, firstTyped: false, note: `started, but the first message was not typed: ${typed.error}` }
        }
        return { ok: true, chat: name, started: true, firstTyped: Boolean(line) }
    }

    // di-dev: is a tree's stack up, and start it. The tree is only ever a name di-dev already lists.
    async function stacks() {
        const out = await run(diDev, ['ls'], { timeout: 15000 })
        if (out.missing) return { ok: false, error: 'di-dev is not installed on this computer' }
        const trees = {}
        let current = null
        for (const line of out.stdout.split('\n')) {
            const head = line.match(/^ {2}([A-Za-z0-9][A-Za-z0-9_.-]*)\s{2,}/)
            if (head) { current = head[1]; trees[current] = { tree: current, up: false }; continue }
            if (current && /web\s+active\/running/.test(line)) trees[current].up = true
        }
        return { ok: true, trees }
    }

    async function stackUp(tree) {
        if (!isName(tree)) return { ok: false, status: 400, error: 'no such tree' }
        const known = await stacks()
        if (!known.ok) return { ok: false, status: 502, error: known.error }
        if (!known.trees[tree]) return { ok: false, status: 404, error: 'di-dev does not know this tree' }
        if (known.trees[tree].up) return { ok: true, tree, up: true, already: true }
        const out = await run(diDev, ['up', tree], { timeout: 120000 })
        if (out.code !== 0) return { ok: false, status: 502, error: (out.stderr || out.stdout).trim().split('\n').slice(-2).join(' ').slice(0, 300) || `di-dev up stopped (exit ${out.code})` }
        return { ok: true, tree, up: true }
    }

    // Watch one chat: a control-mode client. onOut(Buffer) gets the screen bytes, onSize({cols, rows})
    // the pane's size, onEnd(reason) once.
    function attach(name, { cols, rows, onOut, onSize, onEnd }) {
        let ended = false
        let pane = null
        let lead = false // this client gives the size (nobody else looks at the chat)
        let ready = false // %output before the first screen is already in that screen: dropped
        const replies = [] // FIFO of { resolve, lines } for the commands sent on this client
        let block = null
        let pending = Buffer.alloc(0)
        const proc = spawnImpl(tmux, ['-L', socket, '-C', 'attach-session', '-t', `=${name}`], { stdio: ['pipe', 'pipe', 'pipe'] })
        const end = (why) => {
            if (ended) return
            ended = true
            try { proc.stdin.end() } catch { /* already gone */ }
            setTimeout(() => { try { proc.kill() } catch { /* already gone */ } }, 1000).unref?.()
            for (const r of replies.splice(0)) r.resolve(null)
            onEnd?.(why)
        }
        // onReply runs at the very line the reply ends, before any later %output of the same chunk
        const command = (line, onReply) => new Promise((resolve) => {
            if (ended) { resolve(null); return }
            replies.push({ resolve: (text) => { onReply?.(text); resolve(text) } })
            proc.stdin.write(`${line}\n`)
        })
        const onLine = (buf) => {
            const line = buf.toString('latin1')
            if (block) {
                // only the %end/%error with the %begin's own number closes it: a chat's text may hold such lines
                const close = line.match(/^%(end|error) \S+ (\S+) /)
                if (close && close[2] === block.num) {
                    const done = block
                    block = null
                    if (done.own === false) return // the attach's own reply (flags 0): no command of ours waits for it
                    const r = replies.shift()
                    r?.resolve(line.startsWith('%error') ? null : Buffer.from(done.join('\n'), 'latin1').toString('utf8'))
                } else block.push(line)
                return
            }
            if (line.startsWith('%begin ')) { const f = line.trim().split(' '); block = []; block.num = f[2]; block.own = f[3] !== '0'; return }
            if (line.startsWith('%output ')) {
                const sp = line.indexOf(' ', 8)
                if (sp > 0 && line.slice(8, sp) === pane && ready) onOut(decodeOutput(line.slice(sp + 1)))
                return
            }
            if (line.startsWith('%layout-change') || line.startsWith('%client-session-changed') || line.startsWith('%window-pane-changed')) { readSize(); return }
            if (line.startsWith('%exit')) end('the chat ended or the watch was closed')
        }
        proc.stdout.on('data', (chunk) => {
            pending = Buffer.concat([pending, chunk])
            let at
            while ((at = pending.indexOf(10)) >= 0) {
                onLine(pending.subarray(0, at))
                pending = pending.subarray(at + 1)
            }
        })
        // tmux gone while a write is on its way: EPIPE on stdin must end the watch, never crash di
        proc.stdin.on('error', () => end('tmux went away'))
        proc.on('error', (error) => end(error?.code === 'ENOENT' ? 'tmux is not installed on this computer' : 'tmux could not start'))
        proc.on('exit', () => end('the watch ended'))

        const readSize = async () => {
            if (!pane) return
            const out = await command(`display-message -p -t ${pane} '#{pane_width} #{pane_height}'`)
            const [c, r] = String(out || '').trim().split(' ').map(Number)
            if (c && r) onSize({ cols: c, rows: r })
        }

        ;(async () => {
            const info = await command(`display-message -p -t '=${name}:' '#{pane_id}'`)
            const id = String(info || '').trim()
            if (!PANE_RE.test(id || '')) { end('no such chat'); return }
            pane = id
            // this client gives the size unless a terminal window shows the chat; other pages' watches do not count
            const others = await command(`list-clients -t '=${name}' -F '#{client_control_mode}'`)
            // no answer = do not know: then this page never sizes the chat (A4: a window of his may show it)
            lead = others !== null && !String(others).split('\n').some((l) => l.trim() === '0')
            if (lead) await command(`refresh-client -C ${clamp(cols, 20, 400, 120)}x${clamp(rows, 5, 150, 40)}`)
            else await command('refresh-client -f ignore-size')
            const geo = await command(`display-message -p -t ${pane} '#{pane_width} #{pane_height} #{cursor_x} #{cursor_y}'`)
            const [w, h, cx, cy] = String(geo || '').trim().split(' ').map(Number)
            if (w && h) onSize({ cols: w, rows: h })
            // the first screen, sent at the line its reply ends; from there on every %output is new
            await command(`capture-pane -p -e -N -t ${pane}`, (screen) => {
                const lines = String(screen || '').split('\n').slice(0, h || undefined)
                onOut(Buffer.from(`\u001b[0m\u001b[H\u001b[2J${lines.join('\r\n')}\u001b[${(cy || 0) + 1};${(cx || 0) + 1}H`, 'utf8'))
                ready = true
            })
        })().catch(() => end('the watch could not start'))

        return {
            get lead() { return lead },
            keys(data) {
                const bytes = Buffer.from(String(data ?? ''), 'utf8').subarray(0, KEYS_MAX)
                if (!pane || ended || !bytes.length) return false
                for (let i = 0; i < bytes.length; i += 256) {
                    proc.stdin.write(`send-keys -t ${pane} -H ${[...bytes.subarray(i, i + 256)].map((b) => b.toString(16).padStart(2, '0')).join(' ')}\n`)
                    replies.push({ resolve: () => {} })
                }
                return true
            },
            resize(c, r) {
                if (!lead || ended) return false
                command(`refresh-client -C ${clamp(c, 20, 400, 120)}x${clamp(r, 5, 150, 40)}`).then(readSize)
                return true
            },
            close() { if (!ended) { try { proc.stdin.write('detach-client\n') } catch { /* gone */ } } end('closed') }
        }
    }

    return { list, find, typeLine, close, start, stacks, stackUp, attach }
}

module.exports = { createChatTerm, decodeOutput, oneLine, isName, readSessionFiles }
