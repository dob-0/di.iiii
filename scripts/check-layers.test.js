// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addedLines, parseDenylist, scan, HOME_LIST, NO_LIST_LINE } from './check-layers.mjs'

const script = path.resolve(__dirname, 'check-layers.mjs')
// made-up values only: a tailnet-range address written as pieces so this file never holds a literal one outside a fixture rule
const tailnet = ['100', '101', '2', '3'].join('.')
// the documentation address with its first pair changed to a "locally administered" one: no maker's device has it
const docCard = '00:00:5E:00:53:01'
const card = `02${docCard.slice(2)}`

describe('layer guard: pure parts', () => {
    it('reads added lines with their file and line number', () => {
        const diff = ['diff --git a/x.js b/x.js', '--- a/x.js', '+++ b/x.js', '@@ -1,0 +5,2 @@', '+one', '+two', '@@ -9 +12 @@', '+three'].join('\n')
        expect(addedLines(diff)).toEqual([{ file: 'x.js', line: 5, text: 'one' }, { file: 'x.js', line: 6, text: 'two' }, { file: 'x.js', line: 12, text: 'three' }])
    })
    it('the tailnet range is 100.64.0.0/10 only', () => {
        const hit = (ip) => scan([{ file: 'a.md', line: 1, text: `host ${ip}` }]).length
        expect(hit('100.64.0.1')).toBe(1)
        expect(hit('100.127.255.254')).toBe(1)
        expect(hit('100.63.0.1')).toBe(0)
        expect(hit('100.128.0.1')).toBe(0)
        expect(hit('1100.100.1.1')).toBe(0)
    })
    it('a test file may hold an address, a source file may not', () => {
        expect(scan([{ file: 'src/a.test.js', line: 1, text: tailnet }])).toEqual([])
        expect(scan([{ file: 'src/a.js', line: 3, text: tailnet }])).toEqual([{ file: 'src/a.js', line: 3, rule: 'tailnet-address' }])
    })
    it('a network card address is a hit in every file, a test file too, however it is written', () => {
        const rules = (file, text) => scan([{ file, line: 4, text }])
        for (const file of ['src/a.js', 'src/a.test.js', 'docs/a.md']) {
            expect(rules(file, `const mac = '${card}'`)).toEqual([{ file, line: 4, rule: 'network-card-address' }])
        }
        for (const text of [card.toLowerCase(), card.replaceAll(':', '-'), `mac:${card}`, `a\\n${card}: up`, `(${card})`, `x_${card}`]) {
            expect(rules('a.md', text), text).toHaveLength(1)
        }
    })
    it('what looks like a card address and is none passes: documentation range, none/everybody, fingerprint, date and time, five pairs', () => {
        const print = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).slice(-2)).join(':')
        for (const text of [docCard, docCard.toLowerCase(), docCard.replaceAll(':', '-'), '01:00:5e:90:10:07', '00:00:00:00:00:00', 'ff:FF:ff:ff:ff:ff',
            print, `"${print}"`, card.slice(3), `${card}:07`, 'shot-2026-12-25-03-45-12.png', 'log_2026-12-25-03-45-12-07.txt', '20261225-03-45-12-07-01-02', '03:45:12:07', '2001:db8::1']) {
            expect(scan([{ file: 'a.md', line: 1, text }]), text).toEqual([])
        }
    })
    it('private list: whole words, case-insensitive, # comments, re: lines', () => {
        const list = parseDenylist('# comment\nSecretName\nre:^zz-\\d+$\n')
        const hit = (text) => scan([{ file: 'a.md', line: 1, text }], { denylist: list }).length
        expect(hit('use secretname here')).toBe(1)
        expect(hit('secretnames')).toBe(0)
        expect(hit('zz-42')).toBe(1)
        expect(hit('nothing')).toBe(0)
    })
    it('private list: "_" is a word edge, so a name joined by "_" is a hit (review #4)', () => {
        const list = parseDenylist('SecretName\n')
        const hit = (text) => scan([{ file: 'a.md', line: 1, text }], { denylist: list }).length
        expect(hit('memory/project_secretname_notes.md')).toBe(1)
        expect(hit('const SECRETNAME_DISPLAYS = 2')).toBe(1)
        expect(hit('secretname_')).toBe(1)
        expect(hit('secretname2')).toBe(0)
        expect(hit('xsecretname_y')).toBe(0)
    })
})

describe('layer guard: a temp git repo', () => {
    let dir
    let listFile
    let home
    // the list where our own machines keep it, under a made-up home folder
    const homeList = (body) => { fs.mkdirSync(path.dirname(path.join(home, HOME_LIST)), { recursive: true }); fs.writeFileSync(path.join(home, HOME_LIST), body) }
    const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.email=t@example.test', '-c', 'user.name=t', ...args], { encoding: 'utf8' })
    const guard = (env = {}) => spawnSync('node', [script, '--repo', dir, '--base', 'main'], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } })
    const commit = (name, body) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), body); git('add', '-A'); git('commit', '-q', '-m', name) }

    beforeAll(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'layers-'))
        listFile = path.join(dir, '..', `${path.basename(dir)}.list`)
        home = fs.mkdtempSync(path.join(os.tmpdir(), 'layers-home-'))
        git('init', '-q', '-b', 'main')
        commit('base.md', 'generic text\n')
        git('checkout', '-q', '-b', 'work')
    })
    afterAll(() => { for (const p of [dir, home, listFile]) fs.rmSync(p, { recursive: true, force: true }) })

    it('passes a clean diff and says the private list is not set', () => {
        commit('ok.md', 'nothing special\n')
        const r = guard()
        expect(r.status).toBe(0)
        expect(r.stdout).toContain(NO_LIST_LINE)
    })
    it('fails on a tailnet address in a source file with file:line, and never prints the text', () => {
        commit('src/a.js', `const a = 1\nconst host = '${tailnet}'\n`)
        const r = guard()
        expect(r.status).toBe(1)
        expect(r.stderr).toContain('src/a.js:2  tailnet-address')
        expect(r.stderr).not.toContain(tailnet)
    })
    it('lets the same address through in a test file', () => {
        git('reset', '-q', '--hard', 'HEAD~1')
        commit('src/a.test.js', `const host = '${tailnet}'\n`)
        expect(guard().status).toBe(0)
    })
    it('fails on a private-list hit from DI_LAYER_DENYLIST and from LAYER_DENYLIST, without printing the pattern', () => {
        commit('notes.md', 'line one\nvisited the Hidden Venue today\n')
        fs.writeFileSync(listFile, '# our names\nhidden venue\n')
        for (const env of [{ DI_LAYER_DENYLIST: listFile }, { LAYER_DENYLIST: 'hidden venue\n' }]) {
            const r = guard(env)
            expect(r.status).toBe(1)
            expect(r.stderr).toContain('notes.md:2  private-list')
            expect(r.stderr.toLowerCase()).not.toContain('hidden venue')
            expect(r.stdout).not.toContain(NO_LIST_LINE)
        }
    })
    it('with no variable set it takes the list from the home folder, says so in one line and prints no word of it', () => {
        expect(guard({ HOME: home }).stdout).toContain(NO_LIST_LINE)
        expect(guard({ HOME: home }).status).toBe(0)
        homeList('# our names\nhidden venue\n')
        const r = guard({ HOME: home })
        expect(r.status).toBe(1)
        expect(r.stderr).toContain('notes.md:2  private-list')
        expect(r.stdout.trim()).toBe(`layer guard: private list found at ~/${HOME_LIST} (1 patterns)`)
        for (const word of ['hidden venue', 'our names', home.toLowerCase()]) expect((r.stdout + r.stderr).toLowerCase()).not.toContain(word)
    })
    it('a variable wins over the list in the home folder', () => {
        const r = guard({ HOME: home, LAYER_DENYLIST: 'another word\n' })
        expect(r.status).toBe(0)
        expect(r.stdout).not.toContain('private list')
    })
    it('a home list that is emptied counts as not set, one that cannot be read stops the check', () => {
        homeList('# only a comment\n')
        expect(guard({ HOME: home }).stdout).toContain(NO_LIST_LINE)
        fs.rmSync(path.join(home, HOME_LIST))
        fs.mkdirSync(path.join(home, HOME_LIST))
        const r = guard({ HOME: home })
        expect(r.status).toBe(2)
        expect(r.stderr).toContain('cannot be read')
        fs.rmdirSync(path.join(home, HOME_LIST))
    })
    it('the push checks pass on the line about the list, although a green check is silent there', () => {
        const bin = path.join(home, 'bin')
        fs.mkdirSync(bin)
        fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh\n[ "$2" = check:layers ] || exit 0\nexec node '${script}' --repo '${dir}' --base main\n`, { mode: 0o755 })
        fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true })
        fs.copyFileSync(path.resolve(__dirname, 'push-checks.sh'), path.join(dir, 'scripts/push-checks.sh'))
        git('update-ref', 'refs/remotes/origin/dev', 'main')
        const push = () => spawnSync('bash', [path.join(dir, 'scripts/push-checks.sh')], { encoding: 'utf8', env: { PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: home } })
        const none = push()
        expect(none.status).toBe(0)
        expect(none.stderr).toContain(NO_LIST_LINE)
        homeList('some other word\n')
        expect(push().stderr).toContain('private list found at')
        homeList('hidden venue\n')
        const hit = push()
        expect(hit.status).toBe(1)
        expect(hit.stderr).toContain('notes.md:2  private-list')
    })
    it('stops loudly when the base cannot be read', () => {
        const r = spawnSync('node', [script, '--repo', dir, '--base', 'no-such-ref'], { encoding: 'utf8' })
        expect(r.status).toBe(2)
        expect(r.stderr).toContain('cannot diff against no-such-ref')
    })

    it('review fixes: a quoted non-ASCII file name is read, an added "++ " line is content, a 5-part version is no address', () => {
        const diff = ['diff --git a/x b/x', '--- a/x', '+++ b/x', '@@ -0,0 +1,2 @@', '+ok', '+++ also content 100.72.1.2',
            'diff --git "a/\\320\\237.md" "b/\\320\\237.md"', '--- /dev/null', '+++ "b/\u041f.md"', '@@ -0,0 +1 @@', '+ip 100.72.1.2'].join('\n')
        const lines = addedLines(diff)
        expect(lines.map((l) => [l.file, l.line])).toEqual([['x', 1], ['x', 2], ['\u041f.md', 1]])
        expect(scan(lines).map((h) => h.file)).toEqual(['x', '\u041f.md'])
        expect(scan([{ file: 'a.md', line: 1, text: 'version 100.72.1.3.9' }])).toEqual([])
    })

    it('a bad private pattern stops with its line number only, never the pattern', () => {
        expect(() => parseDenylist('fine\nre:(secret')).toThrow('private list line 2 is not a valid pattern')
        try { parseDenylist('fine\nre:(secret') } catch (e) { expect(String(e.message)).not.toContain('secret') }
    })
})

describe('a list line allowed under one folder only (a people list lives in spaces/network/)', () => {
    const list = parseDenylist('only-in:spaces/network/ Zzperson\nonly-in:spaces/network/ re:zz-user-\\d\nPlain\n')
    const at = (file, text) => scan([{ file, line: 1, text }], { denylist: list }).length
    it('is no hit under its folder and a hit everywhere else', () => {
        expect(at('spaces/network/people.json', 'by Zzperson')).toBe(0)
        expect(at('spaces/network/pages/a.html', 'zz-user-7')).toBe(0)
        expect(at('spaces/other/notes.md', 'by Zzperson')).toBe(1)
        expect(at('src/a.test.js', 'zz-user-7')).toBe(1)
        expect(at('spaces/networkx/a.md', 'Zzperson')).toBe(1)
    })
    it('leaves a plain line a hit everywhere, also under that folder', () => {
        expect(at('spaces/network/people.json', 'Plain')).toBe(1)
    })
    it('takes several folders, comma-separated, each ending in /', () => {
        const two = parseDenylist('only-in:spaces/network/,public/suite/ Zzperson\n')
        const at2 = (file) => scan([{ file, line: 1, text: 'by Zzperson' }], { denylist: two }).length
        expect(at2('spaces/network/people.json')).toBe(0)
        expect(at2('public/suite/index.html')).toBe(0)
        expect(at2('public/other.html')).toBe(1)
        expect(() => parseDenylist('only-in:spaces/network/,public Zzperson')).toThrow('private list line 1 is not a valid pattern')
    })
    it('refuses an only-in line without a folder and a pattern, naming only its line number', () => {
        expect(() => parseDenylist('ok\nonly-in:secret')).toThrow('private list line 2 is not a valid pattern')
        try { parseDenylist('ok\nonly-in:secret') } catch (e) { expect(String(e.message)).not.toContain('secret') }
    })
})
