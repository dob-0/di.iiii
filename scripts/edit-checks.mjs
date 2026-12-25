#!/usr/bin/env node
// Claude Code hook (matcher Edit|Write): the reminders and checks for one edited file.
//
//   node scripts/edit-checks.mjs before   PreToolUse   what else has to change with this file
//   node scripts/edit-checks.mjs after    PostToolUse  lint, wiki, agent docs, platform/works boundary
//
// Claude Code hands a hook its input as JSON on stdin (tool_input.file_path). The eight inline hooks this
// replaces read an environment variable that Claude Code never sets, so all of them left at once, silently.
// A reminder goes back as additionalContext (plain stdout of these events never reaches Claude) and is said
// once per session; a failed check exits 2 with its text on stderr, every time.
// Docs: https://code.claude.com/docs/en/hooks
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SELF = 'scripts/edit-checks.mjs'
const LINTED = /^(src|serverXR|scripts|sdk|shared)\/.*\.(js|jsx|cjs|mjs)$|^(vite|eslint)\.config\.js$/

// The checkout the file is in, which may be a worktree beside the one the session was started in.
export function checkoutOf(file) {
    for (let dir = dirname(resolve(file)); ; dir = dirname(dir)) {
        if (existsSync(join(dir, SELF))) return dir
        if (dir === dirname(dir)) return null
    }
}

export function remindersBefore(path) {
    const out = []
    const schema = path.match(/^src\/shared\/(.*Schema)\.js$/)
    if (schema) {
        out.push(['schema', `Schema sync: ${path} has a CJS mirror, shared/${schema[1]}.cjs, and serverXR loads the mirror. Change both, or the server stops at startup (503 on deploy). Compare: diff ${path} shared/${schema[1]}.cjs`])
    }
    if (path === 'vite.config.js') {
        out.push(['vite', 'three-vendor chunk: every package that imports three must be in it (three, three-mesh-bvh, three-stdlib, @react-three/*, @react-spring/three, troika-*, camera-controls, detect-gpu, maath, @monogrid/gainmap-js, meshoptimizer, meshline, r3f-perf, @pmndrs/*, @iwer/*). A missing one crashes production only, never dev. After the edit: npx vite build 2>&1 | grep -i circular'])
    }
    return out
}

export function remindersAfter(path) {
    const out = []
    const isTest = /\.test\.[a-z]+$/.test(path)
    if (!isTest && /^serverXR\/.*(auth|session|db\.js|migrate|spaceStore|projectStore|config\.js)|(^|\/)Dockerfile/i.test(path)) {
        out.push(['signal', `High-signal file edited: ${path}. If it taught something non-obvious, record it: ./scripts/capture-rule.sh`])
    }
    if (!isTest && /^src\/(studio|landing|project|wccSite)\/.*\.jsx?$|^serverXR\/src\/.*routes.*\.js$/i.test(path)) {
        out.push(['wiki', `User-facing surface edited: ${path}. If visitors now use the platform differently, update src/wiki/wikiContent.js and that article's updated date.`])
    }
    return out
}

function run(root, command, args) {
    const r = spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 50_000 })
    const text = `${r.stdout || ''}${r.stderr || ''}`.trim() || r.error?.message || (r.signal ? `stopped by ${r.signal}` : '')
    return { ok: r.status === 0, text }
}

// { failures: [text], notes: [[key, text]] }
export function checksAfter(root, path) {
    const failures = []
    const notes = []
    const need = (what, r) => { if (!r.ok) failures.push(`${what} failed after the edit of ${path}:\n${r.text}`) }
    if (LINTED.test(path)) {
        const eslint = join(root, 'node_modules/eslint/bin/eslint.js')
        if (existsSync(eslint)) need('Lint', run(root, process.execPath, [eslint, '--no-warn-ignored', path]))
        else notes.push(['no-eslint', `Lint did not run: ${root} has no node_modules. Lint before you push.`])
    }
    if (path === 'AGENTS.md') {
        const sync = run(root, 'npm', ['run', '-s', 'docs:ai:sync'])
        need('docs:ai:sync', sync)
        if (sync.ok) need('docs:ai:check', run(root, 'npm', ['run', '-s', 'docs:ai:check']))
    }
    if (path === 'src/wiki/wikiContent.js') need('docs:wiki:check', run(root, 'npm', ['run', '-s', 'docs:wiki:check']))
    if (/^src\/.*\.(jsx?|css)$/.test(path)) {
        const r = run(root, process.execPath, ['scripts/works-boundary.mjs', path])
        // eslint-disable-next-line no-control-regex
        const text = r.text.replace(/\u001b\[\d+m/g, '')
        if (!r.ok) failures.push(`works-boundary did not run on ${path}:\n${text}`)
        else if (text) notes.push([`works:${path}`, text])
    }
    return { failures, notes }
}

// Said once per session: a reminder on every edit is noise, and noise is not read.
function unsaid(session, items) {
    if (!/^[\w-]+$/.test(session || '')) return items
    const dir = join(tmpdir(), `di-edit-checks-${process.getuid?.() ?? 'user'}`)
    const file = join(dir, session)
    try {
        mkdirSync(dir, { recursive: true, mode: 0o700 })
        const said = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []
        const fresh = items.filter(([key]) => !said.includes(key))
        if (fresh.length) writeFileSync(file, [...said, ...fresh.map(([key]) => key)].join('\n'))
        return fresh
    } catch {
        return items
    }
}

function main() {
    const mode = process.argv[2]
    if (mode !== 'before' && mode !== 'after') {
        console.error(`${basename(SELF)}: say "before" or "after"`)
        return 1
    }
    let input
    try {
        input = JSON.parse(readFileSync(0, 'utf8'))
    } catch (error) {
        console.error(`${SELF}: no JSON on stdin (${error.message}); the edit checks did not run`)
        return 1
    }
    const file = input?.tool_input?.file_path
    if (!file) {
        console.error(`${SELF}: the hook input has no tool_input.file_path; the edit checks did not run`)
        return 1
    }
    const full = resolve(input.cwd || '.', file)
    const root = checkoutOf(full)
    if (!root) return 0
    const path = relative(root, full).split('\\').join('/')
    if (path.includes('node_modules/')) return 0

    let notes = mode === 'before' ? remindersBefore(path) : remindersAfter(path)
    let failures = []
    if (mode === 'after') {
        const checked = checksAfter(root, path)
        failures = checked.failures
        notes = [...notes, ...checked.notes]
    }
    // Exit 2 shows stderr only, so an unsaid reminder waits for the next clean edit.
    if (failures.length) {
        console.error(failures.join('\n\n').slice(0, 9000))
        return 2
    }
    const fresh = unsaid(input.session_id, notes)
    if (fresh.length) {
        console.log(JSON.stringify({
            hookSpecificOutput: {
                hookEventName: mode === 'before' ? 'PreToolUse' : 'PostToolUse',
                additionalContext: fresh.map(([, text]) => text).join('\n\n').slice(0, 9000)
            }
        }))
    }
    return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main()
