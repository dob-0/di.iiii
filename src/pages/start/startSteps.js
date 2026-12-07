// /start — the steps a person follows by hand, and where they are in them.
//
// Every command and every "you will see" line here is taken from the real flow,
// never written fresh:
//   - the install lines: docs/deploy/DI_CLI.md (and install.sh / get.ps1 headers)
//   - the steps: docs/ai/public/join.md ("Make a space on your own computer", 1-4)
//   - the printed text: scripts/di/bootstrap.mjs (installed + new-terminal hint),
//     scripts/di/ui.mjs (running, made), join.md (the addresses)
// startSteps.test.js fails when an install line here no longer matches DI_CLI.md.

export const SYSTEMS = ['mac', 'linux', 'windows']

export const SYSTEM_NAMES = { mac: 'Mac', linux: 'Linux', windows: 'Windows' }

export const INSTALL_LINES = {
    mac: 'curl -fsSL https://diiii.xyz/get | sh',
    linux: 'curl -fsSL https://diiii.xyz/get | sh',
    windows: 'irm https://diiii.xyz/get.ps1 | iex'
}

// Where to type. Plain words for a person who has never opened a terminal.
export const WHERE_TO_TYPE = {
    mac: 'Type it in Terminal: press ⌘ Space, type Terminal, press Return.',
    linux: 'Type it in a terminal: on most systems Ctrl Alt T opens one.',
    windows: 'Type it in PowerShell: press the Windows key, type PowerShell, press Enter.'
}

const terminalWord = (system) => (system === 'windows' ? 'PowerShell window' : 'terminal')

// The released version at the time of writing (join.md, and
// api.github.com/repos/dob-0/di.iiii/releases/latest answered v0.4.3 on 2026-12-03).
export const RELEASED_VERSION = '0.4.3'

export function stepsFor(system = 'mac') {
    const term = terminalWord(system)
    return [
        {
            id: 'install',
            title: 'Install di',
            say: `Paste the line above into a ${term} and press Enter. It takes about a minute.`,
            command: INSTALL_LINES[system] || INSTALL_LINES.mac,
            see: [
                'finding the newest di.iiii…',
                `di.iiii ${RELEASED_VERSION} is installed.`,
                system === 'windows'
                    ? 'open a new terminal — PATH was updated for your user.'
                    : 'open a new terminal first — that puts di on your PATH.'
            ]
        },
        {
            id: 'check',
            title: `Open a new ${term}`,
            say: `Close this ${term}, open a new one, and type the line below.`,
            command: 'di --version',
            see: [`${RELEASED_VERSION}  (a newer number is fine too)`]
        },
        {
            id: 'up',
            title: 'Start di',
            say: 'Type the line below. Your browser opens di by itself.',
            command: 'di up',
            see: ['di.iiii is running.  http://localhost:4000']
        },
        {
            id: 'space',
            title: 'Make your first space',
            say: 'A space is your place in di. Make one and open its address.',
            command: 'di new my-first-space',
            see: ['made my-first-space.', '  http://localhost:4000/my-first-space']
        }
    ]
}

export const STEP_COUNT = stepsFor('mac').length

// The visitor's system, from what the browser says. Phones and tablets get
// `phone: true`: di installs on a computer, and the page says so.
export function detectSystem(nav = typeof navigator === 'undefined' ? null : navigator) {
    const platform = String(nav?.userAgentData?.platform || nav?.platform || '')
    const agent = String(nav?.userAgent || '')
    const both = `${platform} ${agent}`
    const phone = /iPhone|iPad|iPod|Android/i.test(both)
    if (/Win/i.test(platform) || /Windows/i.test(agent)) return { system: 'windows', phone }
    if (/Mac|iPhone|iPad|iPod/i.test(both)) return { system: 'mac', phone }
    if (/Linux|X11|CrOS|Android/i.test(both)) return { system: 'linux', phone }
    return { system: 'mac', phone }
}

// Progress: which step is "now", and the system picked. Kept in this browser only.
export const PROGRESS_KEY = 'di.start.v1'

const clampStep = (n) => Math.max(0, Math.min(STEP_COUNT, Number.isInteger(n) ? n : 0))

export function loadProgress(storage = typeof localStorage === 'undefined' ? null : localStorage) {
    try {
        const raw = JSON.parse(storage?.getItem(PROGRESS_KEY) || 'null')
        if (!raw || typeof raw !== 'object') return null
        return {
            step: clampStep(raw.step),
            system: SYSTEMS.includes(raw.system) ? raw.system : null
        }
    } catch {
        return null
    }
}

export function saveProgress(progress, storage = typeof localStorage === 'undefined' ? null : localStorage) {
    try {
        storage?.setItem(PROGRESS_KEY, JSON.stringify({ step: clampStep(progress.step), system: progress.system }))
    } catch {
        // Private mode or a full store: progress lives for this visit only.
    }
}

// STEP_COUNT means "all done".
export const nextStep = (step) => clampStep(step + 1)
export const previousStep = (step) => clampStep(step - 1)
