import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { derivedName, needsBaseline, opencodeAsset, pickLocalModel, renderConfig, saveTeamKey, tuiArgs } from './code.mjs'

const KIT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'code', 'kit')
const GB = 2 ** 30
const values = {
    LOCAL_MODEL: 'di-code-qwen3-1.7b', LOCAL_LABEL: 'Qwen3 1.7B', LOCAL_CTX: 8192,
    TEAM_KEY_FILE: '/home/a b/.di/opencode/team.key', DEFAULT_AGENT: 'di',
    DI_PROMPT: 'line one\nsays "quoted"', ASK_PROMPT: 'ask'
}

describe('opencodeAsset', () => {
    it('names the published build for each machine', () => {
        expect(opencodeAsset({ platform: 'linux', arch: 'x64' })).toBe('opencode-linux-x64.tar.gz')
        expect(opencodeAsset({ platform: 'linux', arch: 'arm64', musl: true })).toBe('opencode-linux-arm64-musl.tar.gz')
        expect(opencodeAsset({ platform: 'darwin', arch: 'arm64' })).toBe('opencode-darwin-arm64.zip')
        expect(opencodeAsset({ platform: 'win32', arch: 'x64' })).toBe('opencode-windows-x64.zip')
        expect(opencodeAsset({ platform: 'win32', arch: 'x64', baseline: true })).toBe('opencode-windows-x64-baseline.zip')
        expect(opencodeAsset({ platform: 'darwin', arch: 'x64', baseline: true })).toBe('opencode-darwin-x64-baseline.zip')
        expect(opencodeAsset({ platform: 'linux', arch: 'x64', musl: true, baseline: true })).toBe('opencode-linux-x64-baseline-musl.tar.gz')
        expect(opencodeAsset({ platform: 'linux', arch: 'arm64', baseline: true })).toBe('opencode-linux-arm64.tar.gz')
    })
    it('says null for a machine OpenCode does not build for', () => {
        expect(opencodeAsset({ platform: 'freebsd', arch: 'x64' })).toBeNull()
        expect(opencodeAsset({ platform: 'linux', arch: 'ia32' })).toBeNull()
    })
})

describe('pickLocalModel (the team guide picks)', () => {
    it('an 8 GB PC reports 7.6 GB and gets the 1.7B', () => {
        expect(pickLocalModel({ totalBytes: 7.6 * GB, platform: 'linux', arch: 'x64' }).model).toBe('qwen3:1.7b')
    })
    it('an 8 GB Apple-chip Mac gets the 4B instruct', () => {
        expect(pickLocalModel({ totalBytes: 8 * GB, platform: 'darwin', arch: 'arm64' }).model).toBe('qwen3:4b-instruct')
    })
    it('an 8 GB Intel Mac gets the 1.7B', () => {
        expect(pickLocalModel({ totalBytes: 8 * GB, platform: 'darwin', arch: 'x64' }).model).toBe('qwen3:1.7b')
    })
    it('16 GB gets the 8B, 32 GB the 30B, each with more context', () => {
        expect(pickLocalModel({ totalBytes: 15.5 * GB, platform: 'win32', arch: 'x64' })).toMatchObject({ model: 'qwen3:8b', ctx: 16384 })
        expect(pickLocalModel({ totalBytes: 31 * GB, platform: 'linux', arch: 'x64' })).toMatchObject({ model: 'qwen3:30b-instruct', ctx: 32768 })
    })
    it('under 8 GB there is no local pick', () => {
        expect(pickLocalModel({ totalBytes: 4 * GB, platform: 'linux', arch: 'x64' })).toBeNull()
    })
    it('the di agent always gets at least 8k: its first request alone is ~1,940 tokens', () => {
        for (const gb of [7.6, 8, 16, 32, 64]) expect(pickLocalModel({ totalBytes: gb * GB }).ctx).toBeGreaterThanOrEqual(8192)
    })
})

describe('derivedName', () => {
    it('is a name Ollama accepts', () => {
        expect(derivedName({ model: 'qwen3:1.7b' })).toBe('di-code-qwen3-1.7b')
        expect(derivedName({ model: 'qwen3:30b-instruct' })).toMatch(/^[a-z0-9.-]+$/)
    })
})

describe('renderConfig (the kit template)', () => {
    const template = fs.readFileSync(path.join(KIT, 'opencode.json'), 'utf8')

    it('fills every placeholder and stays valid JSON, quotes and newlines included', () => {
        const config = renderConfig(template, values)
        expect(JSON.stringify(config)).not.toMatch(/@[A-Z_]+@/)
        expect(config.agents.di.system).toBe('line one\nsays "quoted"')
        expect(config.provider.local.models['di-code-qwen3-1.7b'].limit.context).toBe(8192)
        expect(config.provider['di-team'].options.apiKey).toBe('{file:/home/a b/.di/opencode/team.key}')
    })
    it('the di agent denies everything first and then opens six tools, edits and commands on ask', () => {
        const rules = renderConfig(template, values).agents.di.permissions
        expect(rules[0]).toEqual({ action: '*', resource: '*', effect: 'deny' })
        const byAction = Object.fromEntries(rules.slice(1).map((r) => [r.action, r.effect]))
        expect(byAction).toEqual({ read: 'allow', grep: 'allow', glob: 'allow', edit: 'ask', write: 'ask', shell: 'ask' })
    })
    it('the ask agent runs on the team model with no tools at all', () => {
        const ask = renderConfig(template, values).agents.ask
        expect(ask.model).toEqual({ providerID: 'di-team', model: 'qwen3-4b' })
        expect(ask.permissions).toEqual([{ action: '*', resource: '*', effect: 'deny' }])
    })
    it('the team model is declared at its real 4096 context', () => {
        expect(renderConfig(template, values).provider['di-team'].models['qwen3-4b'].limit.context).toBe(4096)
    })
    it('without a team key there is no team provider and no ask agent', () => {
        const config = renderConfig(template, values, { team: false })
        expect(config.provider['di-team']).toBeUndefined()
        expect(config.agents.ask).toBeUndefined()
    })
    it('without a local model the team model is the default', () => {
        const config = renderConfig(template, { ...values, DEFAULT_AGENT: 'ask' }, { local: false })
        expect(config.provider.local).toBeUndefined()
        expect(config.model).toBe('di-team/qwen3-4b')
        expect(config.default_agent).toBe('ask')
    })
    it('refuses a placeholder nothing fills', () => {
        expect(() => renderConfig('{"a":"@NOPE@"}', {})).toThrow(/@NOPE@/)
    })
})

describe('saveTeamKey', () => {
    it('keeps the key 0600 and refuses junk', async () => {
        const home = fs.mkdtempSync(path.join(fs.realpathSync(process.cwd()), '.tmp-code-'))
        try {
            await expect(saveTeamKey(home, 'short')).rejects.toThrow(/team key/)
            await saveTeamKey(home, 'abcdefghijklmnop0123456789\n')
            const file = path.join(home, 'opencode', 'team.key')
            expect(fs.readFileSync(file, 'utf8')).toBe('abcdefghijklmnop0123456789\n')
            if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600)
        } finally {
            fs.rmSync(home, { recursive: true, force: true })
        }
    })
})

describe('tuiArgs', () => {
    const none = () => false
    it('the TUI gets a private server, so it never shares or blocks another OpenCode', () => {
        expect(tuiArgs([], none)).toEqual(['--standalone'])
        expect(tuiArgs(['-c'], none)).toEqual(['--standalone', '-c'])
        expect(tuiArgs(['my-show'], (p) => p === 'my-show')).toEqual(['--standalone', 'my-show'])
    })
    it('a subcommand is passed as typed', () => {
        expect(tuiArgs(['run', 'hi'], none)).toEqual(['run', 'hi'])
        expect(tuiArgs(['--standalone'], none)).toEqual(['--standalone'])
    })
})

describe('needsBaseline', () => {
    it('takes the baseline build only for an x64 CPU without AVX2, and always on Windows x64', () => {
        expect(needsBaseline({ platform: 'linux', arch: 'x64', cpuinfo: 'flags : fpu sse4_2 avx avx2 bmi2' })).toBe(false)
        expect(needsBaseline({ platform: 'linux', arch: 'x64', cpuinfo: 'flags : fpu sse4_2 avx' })).toBe(true)
        expect(needsBaseline({ platform: 'darwin', arch: 'x64', sysctl: 'RDWRFSGS TSC_THREAD_OFFSET BMI1 AVX2 SMEP BMI2' })).toBe(false)
        expect(needsBaseline({ platform: 'darwin', arch: 'x64', sysctl: 'RDWRFSGS TSC_THREAD_OFFSET' })).toBe(true)
        expect(needsBaseline({ platform: 'win32', arch: 'x64' })).toBe(true)
        expect(needsBaseline({ platform: 'darwin', arch: 'arm64' })).toBe(false)
        expect(needsBaseline({ platform: 'win32', arch: 'arm64' })).toBe(false)
    })
})
