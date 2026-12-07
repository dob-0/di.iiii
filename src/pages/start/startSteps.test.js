import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
    INSTALL_LINES, PROGRESS_KEY, STEP_COUNT, detectSystem, loadProgress, nextStep, previousStep, saveProgress, stepsFor
} from './startSteps.js'

const repoDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const read = (path) => readFileSync(join(repoDir, path), 'utf8')

const memoryStorage = () => {
    const data = new Map()
    return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data }
}

describe('/start — which computer the visitor has', () => {
    it.each([
        [{ platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' }, 'mac', false],
        [{ userAgentData: { platform: 'macOS' }, userAgent: '' }, 'mac', false],
        [{ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, 'windows', false],
        [{ userAgentData: { platform: 'Windows' } }, 'windows', false],
        [{ platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }, 'linux', false],
        [{ platform: 'iPhone', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }, 'mac', true],
        [{ platform: 'Linux armv8l', userAgent: 'Mozilla/5.0 (Linux; Android 14)' }, 'linux', true],
        [{}, 'mac', false],
        [null, 'mac', false]
    ])('%o -> %s (phone %s)', (nav, system, phone) => {
        expect(detectSystem(nav)).toEqual({ system, phone })
    })
})

describe('/start — the install lines are the documented ones', () => {
    const cli = read('docs/deploy/DI_CLI.md')
    it('Mac and Linux: the curl line from DI_CLI.md and join.md', () => {
        expect(INSTALL_LINES.mac).toBe('curl -fsSL https://diiii.xyz/get | sh')
        expect(INSTALL_LINES.linux).toBe(INSTALL_LINES.mac)
        expect(cli).toContain(INSTALL_LINES.mac)
        expect(read('docs/ai/public/join.md')).toContain(INSTALL_LINES.mac)
    })
    it('Windows: the PowerShell line from DI_CLI.md (install.sh names it too)', () => {
        expect(cli).toContain(INSTALL_LINES.windows)
        expect(read('install.sh')).toContain(INSTALL_LINES.windows)
    })
    it('the steps follow join.md: install, di --version, di up, di new', () => {
        const join = read('docs/ai/public/join.md')
        const steps = stepsFor('linux')
        expect(steps.map((s) => s.command)).toEqual([INSTALL_LINES.linux, 'di --version', 'di up', 'di new my-first-space'])
        for (const s of steps) expect(join).toContain(s.command)
        expect(stepsFor('windows')[0].command).toBe(INSTALL_LINES.windows)
    })
    it('what the person will see is what the installer and the CLI print', () => {
        const bootstrap = read('scripts/di/bootstrap.mjs')
        const ui = read('scripts/di/ui.mjs')
        expect(bootstrap).toContain('is installed.')
        expect(ui).toContain('open a new terminal first — that puts ${cmd} on your PATH.')
        expect(ui).toContain('open a new terminal — PATH was updated for your user.')
        expect(ui).toContain('di.iiii is running.')
        expect(ui).toContain('made ${id}.')
        expect(read('docs/ai/public/join.md')).toContain('http://localhost:4000/my-first-space')
    })
})

describe('/start — moving through the steps, kept in this browser', () => {
    it('advances, goes back, and stops at both ends', () => {
        expect(nextStep(0)).toBe(1)
        expect(nextStep(STEP_COUNT)).toBe(STEP_COUNT)
        expect(previousStep(2)).toBe(1)
        expect(previousStep(0)).toBe(0)
    })
    it('saves and loads the step and the system', () => {
        const storage = memoryStorage()
        expect(loadProgress(storage)).toBeNull()
        saveProgress({ step: 2, system: 'windows' }, storage)
        expect(JSON.parse(storage.data.get(PROGRESS_KEY))).toEqual({ step: 2, system: 'windows' })
        expect(loadProgress(storage)).toEqual({ step: 2, system: 'windows' })
    })
    it('a broken or strange saved value never breaks the page', () => {
        const storage = memoryStorage()
        storage.setItem(PROGRESS_KEY, '{not json')
        expect(loadProgress(storage)).toBeNull()
        storage.setItem(PROGRESS_KEY, JSON.stringify({ step: 99, system: 'amiga' }))
        expect(loadProgress(storage)).toEqual({ step: STEP_COUNT, system: null })
        expect(loadProgress(null)).toBeNull()
        expect(() => saveProgress({ step: 1, system: 'mac' }, { setItem: () => { throw new Error('full') } })).not.toThrow()
    })
})
