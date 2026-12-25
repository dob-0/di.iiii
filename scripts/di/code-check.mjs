#!/usr/bin/env node
/**
 * The diiii smoke check, for CI on every OS we install on (install-matrix.yml)
 * and by hand: fetch the pinned OpenCode for THIS machine (checksum checked),
 * write the di kit, and ask OpenCode itself which agents it sees.
 * No model is called and nothing outside a throwaway folder is touched.
 *
 *   node scripts/di/code-check.mjs        exit 0 and one plain line, or the reason it failed
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { OPENCODE, codePaths, ensureOpenCode, needsBaseline, opencodeAsset, saveTeamKey, writeKit } from './code.mjs'

const fail = (why) => { console.error(`diiii check FAILED: ${why}`); process.exit(1) }

// A dot in the folder name on purpose: the CLI's own paths code treats DI_HOME like ~/.di.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'diiii-check-'))
const home = path.join(root, '.di')
try {
    const asset = opencodeAsset({ baseline: needsBaseline() })
    await ensureOpenCode(home)
    // A placeholder key: OpenCode refuses a {file:} that does not exist; no request is ever sent with it.
    await saveTeamKey(home, 'ci-placeholder-not-a-real-key')
    await writeKit(home, { pick: { model: 'qwen3:1.7b', label: 'Qwen3 1.7B', ctx: 8192 }, team: true, local: true })
    const c = codePaths(home)
    const env = {
        ...process.env,
        OPENCODE_CONFIG_DIR: c.config,
        OPENCODE_DISABLE_AUTOUPDATE: '1',
        OPENCODE_DISABLE_CLAUDE_CODE: '1',
        XDG_DATA_HOME: path.join(root, 'data'),
        XDG_STATE_HOME: path.join(root, 'state'),
        XDG_CACHE_HOME: path.join(root, 'cache'),
        XDG_CONFIG_HOME: path.join(root, 'config')
    }
    const run = (args) => execFileSync(c.bin, args, { env, cwd: root, encoding: 'utf8', timeout: 180_000, stdio: ['ignore', 'pipe', 'pipe'] })
    const version = run(['--version']).trim()
    if (!version.includes(OPENCODE.version)) fail(`OpenCode says "${version}", di pins ${OPENCODE.version}`)
    const out = run(['debug', 'agents', '--standalone'])
    const agents = JSON.parse(out.slice(out.indexOf('[')))
    const primary = agents.filter((a) => a.mode === 'primary' && !a.hidden).map((a) => a.id).sort()
    if (primary.join(',') !== 'ask,di') fail(`the agents a person can switch to are [${primary}], want [ask, di]`)
    console.log(`diiii check passed on ${process.platform}-${process.arch}: ${asset} runs as OpenCode ${OPENCODE.version}, and a person can switch between the di and ask agents only`)
} catch (error) {
    fail(error.stderr ? `${error.message}\n${String(error.stderr).slice(-1500)}` : error.message)
} finally {
    fs.rmSync(root, { recursive: true, force: true })
}
