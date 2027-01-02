// @vitest-environment node
//
// What `di` does with what is typed at it, before any command runs. Three of
// these were found on the festival machine (docs/testing/FESTIVAL_MACHINE_2026-09-06.md):
// `di --version` started the server, because an unknown flag on a bare `di`
// fell through to the default action; `di mcp --help` silently started the
// MCP server on stdin; and nothing printed a usage for one command.
//
// Spawned, not imported, wherever the behaviour is "what the process does":
// the guard that keeps main() from running on import is itself under test.
import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { BARE_FLAGS, COMMANDS, parseArgs, UPDATE_FLAGS } from './cli.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CLI = path.join(HERE, 'cli.mjs')

const homes = []
afterEach(() => { while (homes.length) fs.rmSync(homes.pop(), { recursive: true, force: true }) })

const emptyHome = () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'di-routing-'))
    homes.push(home)
    return home
}

// An install as far as isInstalled() is concerned: `current` points at a
// directory. Nothing in it can start, which is the point — a routing mistake
// that reaches cmdUp shows up as a pid file and a failed start, not a hang.
const installedHome = (version = '7.7.7-test') => {
    const home = emptyHome()
    fs.mkdirSync(path.join(home, 'versions', version), { recursive: true })
    fs.symlinkSync(path.join(home, 'versions', version), path.join(home, 'current'))
    fs.writeFileSync(path.join(home, 'state.json'), JSON.stringify({ mode: 'node', version }))
    return home
}

const di = (home, args, { entry = CLI } = {}) => {
    const result = spawnSync(process.execPath, [entry, ...args], {
        encoding: 'utf8',
        timeout: 15000,
        env: { ...process.env, DI_HOME: home, DI_NO_COLOR: '1' },
        // stdin closed: a command that (wrongly) starts the stdio MCP server
        // would otherwise sit waiting on it until the timeout.
        stdio: ['ignore', 'pipe', 'pipe']
    })
    return { code: result.status, out: result.stdout, err: result.stderr, timedOut: Boolean(result.error) }
}

describe('importing the CLI runs nothing', () => {
    it('exports its table and its parser without having started anything', () => {
        expect(typeof COMMANDS.up).toBe('function')
        expect(parseArgs(['open', 'a.diiii', '--as', 'b', '--force'])).toEqual({
            _: ['open', 'a.diiii'], flags: { as: 'b', force: true }
        })
        // process.exitCode untouched: main() would have refused vitest's own
        // argv as "no such command" and marked the whole run as failed.
        expect(process.exitCode).toBeUndefined()
    })
})

describe('the version', () => {
    it('prints on --version, -v and `version`, and starts nothing', () => {
        const home = installedHome('7.7.7-test')
        for (const args of [['--version'], ['-v'], ['version']]) {
            const result = di(home, args)
            expect(result.out.trim(), args.join(' ')).toBe('7.7.7-test')
            expect(result.code, args.join(' ')).toBe(0)
        }
        expect(fs.existsSync(path.join(home, 'run', 'server.pid'))).toBe(false)
    })

    it('says "not installed" rather than failing where there is no install', () => {
        const result = di(emptyHome(), ['--version'])
        expect(result.out.trim()).toBe('not installed')
        expect(result.code).toBe(0)
    })
})

describe('`di update` with something it does not know', () => {
    it('refuses, says what it takes, and touches nothing', () => {
        for (const extra of ['--check', '--chanel', '-h', 'check', '--']) {
            const home = installedHome()
            const result = di(home, ['update', extra])
            expect(result.timedOut, extra).toBe(false)
            expect(result.code, extra).toBe(1)
            expect(result.err, extra).toContain(`no such option: ${extra}. Nothing was installed`)
            expect(result.err, extra).toContain('--channel')
            // No lock, no download folder, no changed state: as it was before.
            expect(fs.readdirSync(home).sort(), extra).toEqual(['current', 'state.json', 'versions'])
            expect(fs.readdirSync(path.join(home, 'versions')), extra).toEqual(['7.7.7-test'])
        }
    })

    it('refuses an option whose value was forgotten', () => {
        for (const name of ['--from', '--channel']) {
            const home = installedHome()
            const result = di(home, ['update', name])
            expect(result.timedOut, name).toBe(false)
            expect(result.code, name).toBe(1)
            expect(result.err, name).toContain(`${name} needs a value after it. Nothing was installed`)
            expect(fs.readdirSync(home).sort(), name).toEqual(['current', 'state.json', 'versions'])
        }
    })

    it('still takes every option the timer, a release and the show tools pass', () => {
        for (const flag of ['channel', 'from', 'rollback', 'force', 'allow-downgrade', 'auto', 'verbose']) expect(UPDATE_FLAGS.has(flag), flag).toBe(true)
        // And one all the way through: no build to go back to is its own answer, not a refused option.
        const result = di(installedHome(), ['update', '--rollback', '--verbose'])
        expect(result.out + result.err).not.toContain('no such option')
        expect(result.out).toContain('nothing to roll back to')
    })
})

describe('a bare `di` with a flag it does not know', () => {
    it('refuses with the usage instead of starting the server', () => {
        const home = installedHome()
        const result = di(home, ['--versoin'])
        expect(result.code).toBe(1)
        expect(result.err).toContain('no such option: --versoin')
        expect(result.out).toContain('di.iiii on your own machine')
        expect(result.out).not.toContain('starting')
        expect(fs.existsSync(path.join(home, 'run', 'server.pid'))).toBe(false)
        expect(result.timedOut).toBe(false)
    })

    it('still takes the flags `di up` takes', () => {
        // The allow-list is what the refusal is measured against; if `di
        // --port 4100` ever refused, the fix above would have broken `di`.
        for (const flag of ['port', 'no-open', 'verbose']) expect(BARE_FLAGS.has(flag)).toBe(true)
        expect(BARE_FLAGS.has('version')).toBe(false)
    })
})

describe('help for one command', () => {
    it('answers `di mcp --help` with a usage and exits, rather than serving MCP on stdin', () => {
        const result = di(installedHome(), ['mcp', '--help'])
        expect(result.timedOut).toBe(false)
        expect(result.code).toBe(0)
        expect(result.out).toContain('di mcp')
        expect(result.out).toContain('DI_MCP_ALLOW_PUBLIC=1')
        expect(result.out).toContain('claude mcp add di -- di mcp')
    })

    it('says the same for `di help mcp`', () => {
        const a = di(installedHome(), ['mcp', '--help'])
        const b = di(installedHome(), ['help', 'mcp'])
        expect(b.out).toBe(a.out)
    })

    it('falls back to the general usage for a command with no page of its own', () => {
        const result = di(installedHome(), ['help', 'status'])
        expect(result.code).toBe(0)
        expect(result.out).toContain('di.iiii on your own machine')
    })

    it('says what `di chat` is, and brings nothing for a question', () => {
        const home = installedHome()
        const result = di(home, ['help', 'chat'])
        expect(result.code).toBe(0)
        expect(result.out).toContain('di chat')
        expect(di(home, ['chat', '--help']).out).toBe(result.out)
        expect(fs.existsSync(path.join(home, 'chat'))).toBe(false)
    })

    it('names `--version` and `help mcp` in the general usage', () => {
        const result = di(emptyHome(), ['help'])
        expect(result.out).toContain('--version')
        expect(result.out).toContain('help mcp')
    })
})

// `di keeper get` downloads most of a gigabyte. The one thing routing has to
// guarantee is that it NEVER happens by accident: a bare `di keeper`, a typo
// after it, and `di keeper --help` must all be inert.
describe('the keeper command', () => {
    it('is a command', () => {
        expect(Object.keys(COMMANDS)).toContain('keeper')
    })

    it('reports rather than downloads when no sub-word is given', () => {
        const result = di(emptyHome(), ['keeper'])
        expect(result.code).toBe(0)
        expect(result.out).toContain('no keeper on this machine')
    })

    it('refuses a sub-word it does not know instead of guessing', () => {
        const result = di(emptyHome(), ['keeper', 'fetch'])
        expect(result.code).toBe(1)
        expect(`${result.out}${result.err}`).toContain('keeper get | status | remove')
    })

    it('has a page of its own, reachable both ways', () => {
        const a = di(emptyHome(), ['keeper', '--help'])
        const b = di(emptyHome(), ['help', 'keeper'])
        expect(a.out).toContain('the small model that comes with di.iiii')
        expect(b.out).toBe(a.out)
    })

    it('says the size out loud before anybody types get', () => {
        const result = di(emptyHome(), ['help', 'keeper'])
        expect(result.out).toMatch(/\d+ MB/)
    })
})

// `di login` writes a token into ~/.config/di. A typo must not: routing is held to the
// bar of the keeper and the stage — a bare word, an unknown flag or --help changes nothing.
describe('the login commands', () => {
    it('are commands, and the usage names them', () => {
        for (const name of ['login', 'logout', 'whoami']) expect(typeof COMMANDS[name], name).toBe('function')
        const help = di(emptyHome(), ['help']).out
        expect(help).toContain('di login')
        expect(help).toContain('di whoami')
    })

    it('read --tier, --label and --base as values', () => {
        expect(parseArgs(['login', '--tier', 'prod', '--label', 'my laptop', '--no-open']).flags)
            .toEqual({ tier: 'prod', label: 'my laptop', 'no-open': true })
        expect(parseArgs(['mcp', '--base', 'https://example.org/serverXR']).flags).toEqual({ base: 'https://example.org/serverXR' })
    })

    it('say what they do on --help, writing nothing and asking no one', () => {
        const home = emptyHome()
        const result = di(home, ['login', '--help'])
        expect(result.code).toBe(0)
        expect(result.out).toContain('sign in once on this machine')
        expect(fs.existsSync(path.join(home, '.config'))).toBe(false)
    })

    it('whoami and logout with no login stored say so and leave no file behind', () => {
        const home = emptyHome()
        const env = { HOME: home, USERPROFILE: home }
        const run = (args) => spawnSync(process.execPath, [CLI, ...args], {
            encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env, DI_HOME: home, DI_NO_COLOR: '1', DI_TOKEN: '', ...env }
        })
        const who = run(['whoami', '--to', 'http://127.0.0.1:9'])
        expect(who.status).toBe(1)
        expect(who.stdout).toContain('not signed in to 127.0.0.1:9')
        const out = run(['logout', '--to', 'http://127.0.0.1:9'])
        expect(out.status).toBe(0)
        expect(out.stdout).toContain('nothing to do')
        expect(fs.existsSync(path.join(home, '.config'))).toBe(false)
    })
})

describe('reached through the shim', () => {
    it('runs when invoked through the `current` symlink, as the shim does', () => {
        // Node reports the main module by its real path; the shim names it
        // through a symlink. A guard comparing the two unresolved would make
        // every real `di` a silent no-op — the tests above would still pass.
        const home = installedHome()
        const cliDir = path.join(home, 'versions', '7.7.7-test', 'cli')
        fs.symlinkSync(HERE, cliDir)
        const result = di(home, ['--version'], { entry: path.join(home, 'current', 'cli', 'cli.mjs') })
        expect(result.out.trim()).toBe('7.7.7-test')
        expect(result.code).toBe(0)
    })
})

// `di stage` turns this machine into the one under the projector: it writes an
// autostart entry, a line in di.env and a follow. Every one of those is a thing
// a typo must NOT do. So routing is held to the same bar as `di keeper get`:
// nothing but `join` may write anything, and `join` needs a space and a --from
// before it does.
describe('the stage command', () => {
    it('is a command, and has a page of its own reachable both ways', () => {
        expect(Object.keys(COMMANDS)).toContain('stage')
        const a = di(emptyHome(), ['stage', '--help'])
        const b = di(emptyHome(), ['help', 'stage'])
        expect(a.out).toContain('make this machine the one under the projector')
        expect(a.out).toContain('--at ADDRESS')
        expect(b.out).toBe(a.out)
    })

    it('reports rather than joins when no sub-word is given, and writes nothing', () => {
        const home = installedHome()
        const result = di(home, ['stage'])
        expect(result.code).toBe(1)
        expect(result.out).toContain('this machine is not a stage')
        expect(fs.existsSync(path.join(home, 'stage'))).toBe(false)
        expect(fs.existsSync(path.join(home, 'di.env'))).toBe(false)
    })

    it('refuses a sub-word it does not know instead of guessing at one', () => {
        const home = installedHome()
        const result = di(home, ['stage', 'joinn', 'x', '--from', 'https://nowhere.invalid'])
        expect(result.code).toBe(1)
        expect(`${result.out}${result.err}`).toContain('stage join | leave | status | restart')
        expect(fs.existsSync(path.join(home, 'stage'))).toBe(false)
    })

    it('asks for the space and the address before it touches anything', () => {
        const home = installedHome()
        const result = di(home, ['stage', 'join', 'stage'])
        expect(result.code).toBe(1)
        expect(result.err).toContain('which space, and where from?')
        expect(fs.existsSync(path.join(home, 'stage'))).toBe(false)
    })

    it('refuses an --at that is not an address, before any network', () => {
        const result = di(installedHome(), ['stage', 'join', 'stage', '--from', 'https://x.invalid', '--at', 'team-laptop'])
        expect(result.code).toBe(1)
        expect(result.err).toContain('--at wants an IPv4 or IPv6 literal')
    })

    it('--dry-run prints the plan and changes nothing at all', () => {
        const home = installedHome()
        const result = di(home, ['stage', 'join', 'stage', '--from', 'https://local.thedi.studio', '--dry-run'])
        expect(result.code).toBe(0)
        expect(result.out).toContain('nothing was changed')
        expect(result.out).toContain('stage run')
        expect(result.out).toContain('stage/stage.json')
        expect(fs.existsSync(path.join(home, 'stage'))).toBe(false)
        expect(fs.existsSync(path.join(home, 'di.env'))).toBe(false)
    })

    it('says a machine that never joined is not a stage, rather than removing things', () => {
        const home = installedHome()
        const result = di(home, ['stage', 'leave'])
        expect(result.code).toBe(1)
        expect(result.out).toContain('this machine is not a stage')
    })

    it('answers --json with the same object a person is shown', () => {
        const result = di(installedHome(), ['stage', 'status', '--json'])
        expect(result.code).toBe(1)
        const parsed = JSON.parse(result.out)
        expect(parsed).toEqual({ ok: false, joined: false, rows: [] })
    })

    it('reads --project, --browser and --name as values, so a path with a space survives', () => {
        expect(parseArgs(['stage', 'join', 'stage', '--from', 'u', '--project', 'wall',
            '--browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '--name', 'win'])).toEqual({
            _: ['stage', 'join', 'stage'],
            flags: {
                from: 'u', project: 'wall', name: 'win',
                browser: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
            }
        })
    })

    it('names the stage in the general usage, so nobody has to already know', () => {
        expect(di(emptyHome(), ['help']).out).toContain('stage join')
    })
})
