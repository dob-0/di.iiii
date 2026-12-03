import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { CONTACT_EMAIL, KNOWN_PROBLEMS, matchProblem, pickAnswerer } from './startGuide.js'
import { STEP_COUNT } from './startSteps.js'

const repoDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const read = (path) => readFileSync(join(repoDir, path), 'utf8')

// What the screen really says -> the problem the helper must recognise.
const SAID = [
    ['di.iiii needs `curl` to install, and this machine does not have it.', 'curl-missing'],
    ['bash: curl: command not found', 'curl-missing'],
    ['bash: di: command not found', 'command-not-found'],
    ['zsh: command not found: di', 'command-not-found'],
    ["di : The term 'di' is not recognized as the name of a cmdlet", 'command-not-found'],
    ['port 4000 is held by another program — not by this di.iiii', 'port-held'],
    ['Error: listen EADDRINUSE: address already in use :::4000', 'port-held'],
    ['Error: spawn xdg-open ENOENT', 'no-screen-open'],
    ['already running — http://localhost:4000', 'already-running'],
    ['Server storage is nearly full', 'disk-full'],
    ['no such command: login', 'login-missing'],
    ['node.js     not found, and nodejs.org could not be reached', 'no-node'],
    ['node v18.19.0 is too old — di.iiii needs 22.15 or newer.', 'node-too-old'],
    ['di.iiii downloaded node, but it needs two system libraries this machine does not have.', 'alpine-libraries'],
    ['di.iiii does not install on MINGW64_NT-10.0 yet.', 'wrong-system'],
    ['di.iiii does not have a build for armv7l.', 'no-build'],
    ['could not read the release feed — is github.com reachable?', 'release-feed'],
    ['checksum mismatch — refusing to install.', 'checksum'],
    ['another install is running (pid 4242 since 12:00; lock file x)', 'install-busy'],
    ['where do I type this?', 'find-terminal'],
    ['how do I stop it', 'stop']
]

describe('/start helper — the known problems', () => {
    it.each(SAID)('"%s" -> %s', (text, id) => {
        expect(matchProblem(text)?.id).toBe(id)
    })

    it('every known problem is reached by at least one real line above', () => {
        const reached = new Set(SAID.map(([, id]) => id))
        expect(KNOWN_PROBLEMS.map((p) => p.id).filter((id) => !reached.has(id))).toEqual([])
    })

    it('every problem has a fix, a source, and a step that exists', () => {
        for (const p of KNOWN_PROBLEMS) {
            expect(p.fix.length, p.id).toBeGreaterThan(20)
            expect(p.from, p.id).toBeTruthy()
            if (p.step !== null) expect(p.step >= 0 && p.step < STEP_COUNT, p.id).toBe(true)
        }
    })

    it('the fixes the brief names carry their exact commands', () => {
        expect(matchProblem('port 4000 is held by another program').command).toBe('di up --port 4171')
        expect(matchProblem('spawn xdg-open ENOENT').command).toBe('di up --no-open')
        expect(matchProblem('di: command not found').command).toBe('di --version')
        const join = read('docs/ai/public/join.md')
        expect(join).toContain('di up --port 4171')
        expect(join).toContain('di up --no-open')
    })

    it('nothing typed, or something unknown, matches nothing', () => {
        expect(matchProblem('')).toBeNull()
        expect(matchProblem('   ')).toBeNull()
        expect(matchProblem('my cat walked on the keyboard')).toBeNull()
    })
})

describe('/start helper — who answers (the seam)', () => {
    it('a known problem: the guide', () => {
        expect(pickAnswerer({ text: 'di: command not found' }).who).toBe('guide')
    })
    it("unknown, with a Claude connected or on the machine: the visitor's Claude", () => {
        expect(pickAnswerer({ text: 'something odd', providers: { keyConnected: true } }).who).toBe('claude')
        expect(pickAnswerer({ text: 'something odd', providers: { keyConnected: false, localClaude: true } }).who).toBe('claude')
    })
    it('unknown, no Claude: a person from us, at the address the site already gives', () => {
        expect(pickAnswerer({ text: 'something odd', providers: { keyConnected: false, localClaude: false } }).who).toBe('person')
        expect(pickAnswerer({ text: 'something odd' }).who).toBe('person')
        expect(read('src/pages/AiSetupPage.jsx')).toContain(`'${CONTACT_EMAIL}'`)
    })
    it('a problem only a person can solve goes past the guide', () => {
        expect(pickAnswerer({ text: 'does not have a build for armv7l' }).who).toBe('person')
    })
})
