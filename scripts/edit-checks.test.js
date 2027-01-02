// @vitest-environment node

// The edit checks as Claude Code runs them: the command from .claude/settings.json, JSON on stdin.
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const settings = JSON.parse(readFileSync(join(ROOT, '.claude/settings.json'), 'utf8'))
// Fresh ids: what was said is remembered per session in the temp folder, across test runs too.
const sessions = [randomUUID(), randomUUID()]
const probe = join(ROOT, 'scripts/edit-checks-probe.tmp.mjs')
afterAll(() => {
    for (const id of sessions) rmSync(join(tmpdir(), `di-edit-checks-${process.getuid?.() ?? 'user'}`, id), { force: true })
    rmSync(probe, { force: true })
})

const editHooks = (event) => settings.hooks[event].filter((h) => h.matcher === 'Edit|Write').flatMap((h) => h.hooks)

function fire(event, file, session = '') {
    const [hook] = editHooks(event)
    const r = spawnSync('bash', ['-c', hook.command], {
        input: JSON.stringify({ hook_event_name: event, session_id: session, cwd: ROOT, tool_name: 'Edit', tool_input: { file_path: join(ROOT, file) } }),
        env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT },
        encoding: 'utf8'
    })
    const out = r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput : null
    return { code: r.status, event: out?.hookEventName, context: out?.additionalContext || '', stderr: r.stderr }
}

describe('edit checks', () => {
    it('one hook per event, and no hook reads the variable Claude Code never sets', () => {
        expect(editHooks('PreToolUse')).toHaveLength(1)
        expect(editHooks('PostToolUse')).toHaveLength(1)
        expect(JSON.stringify(settings)).not.toContain('CLAUDE_TOOL_INPUT')
    })

    it('a schema edit names its mirror before the edit', () => {
        const r = fire('PreToolUse', 'src/shared/projectSchema.js')
        expect(r).toMatchObject({ code: 0, event: 'PreToolUse' })
        expect(r.context).toContain('shared/projectSchema.cjs')
    })

    it('vite.config.js brings the three-vendor list; another file brings nothing', () => {
        expect(fire('PreToolUse', 'vite.config.js').context).toContain('three-vendor')
        expect(fire('PreToolUse', 'README.md')).toMatchObject({ code: 0, context: '' })
    })

    it('a lint error comes back as exit 2 with the rule on stderr', () => {
        writeFileSync(probe, 'export const a = notDefinedAnywhere\n')
        const r = fire('PostToolUse', 'scripts/edit-checks-probe.tmp.mjs')
        expect(r.code).toBe(2)
        expect(r.stderr).toContain('no-undef')
    }, 60_000)

    it('a reminder is said once per session', () => {
        const file = 'serverXR/src/config.js'
        expect(fire('PostToolUse', file, sessions[0]).context).toContain('High-signal')
        expect(fire('PostToolUse', file, sessions[0]).context).toBe('')
        expect(fire('PostToolUse', file, sessions[1]).context).toContain('High-signal')
    }, 60_000)

    it('a file outside a checkout is left alone', () => {
        expect(fire('PostToolUse', '../elsewhere/x.js')).toMatchObject({ code: 0, context: '', stderr: '' })
    })

    it('input without a file path is said, not swallowed', () => {
        const r = spawnSync(process.execPath, [join(ROOT, 'scripts/edit-checks.mjs'), 'after'], { input: '{}', encoding: 'utf8' })
        expect(r.status).toBe(1)
        expect(r.stderr).toContain('did not run')
    })
})
