// /start — the helper's known problems, as data, and the one function that picks
// who answers.
//
// Every problem below is something the real flow can print, with the fix the repo
// itself gives for it. Sources, one per row (`from`):
//   - docs/ai/public/join.md "If something goes wrong" and its steps 3 and 4
//   - install.sh (curl missing, no node, Alpine libraries, wrong system, checksum,
//     release feed) and get.ps1 (the Windows line)
//   - scripts/di/ui.mjs (port held, already running, node too old)
//   - scripts/di/cli.mjs (another install running)
// A problem that is not here gets "a person from us" (info@thedi.studio, the address
// /privacy, /ai/setup and the support words already give), or the visitor's own
// Claude when they are signed in with one connected.
//
// `step` is the step (0-based, as in startSteps.js) the fix belongs to; null when
// the problem is not tied to one step.

export const CONTACT_EMAIL = 'info@thedi.studio'

export const KNOWN_PROBLEMS = [
    {
        id: 'curl-missing',
        from: 'install.sh need curl',
        match: [/needs `?curl`? to install/i, /curl: (command )?not found/i, /\bcurl\b.*not recognized/i],
        step: 0,
        fix: 'This computer has no curl, the program the install line uses. Install curl with your system’s package tool (on Ubuntu or Debian: sudo apt install curl), then paste the install line again.',
        command: 'sudo apt install curl'
    },
    {
        id: 'command-not-found',
        from: 'join.md: `di: command not found`',
        match: [/\bdi:? (command )?not found/i, /command not found:? di\b/i, /'di' is not recognized/i, /\bdi\b.*is not recognized as/i, /no such file or directory:? di\b/i],
        step: 1,
        fix: 'You are still in the window you installed from. Close it, open a new one, and type di --version again.',
        command: 'di --version'
    },
    {
        id: 'port-held',
        from: 'join.md step 3; ui.mjs portTaken',
        match: [/port \d+ is held by another program/i, /\bport\b.*\b(in use|already used|is busy)\b/i, /EADDRINUSE/i, /address already in use/i],
        step: 2,
        fix: 'Another program already uses port 4000. Start di on another port, then open http://localhost:4171 in your browser.',
        command: 'di up --port 4171'
    },
    {
        id: 'no-screen-open',
        from: 'join.md step 3: the xdg-open error on a computer with no screen',
        match: [/xdg-open/i, /spawn .*ENOENT/i, /could not open (a |the )?browser/i],
        step: 2,
        fix: 'di is running anyway; it only could not open a browser on this computer. Next time start it like this, and open http://localhost:4000 yourself.',
        command: 'di up --no-open'
    },
    {
        id: 'already-running',
        from: 'ui.mjs alreadyRunning',
        match: [/already running/i],
        step: 2,
        fix: 'Good news: di is already running. Open the address it printed (http://localhost:4000) in your browser.',
        command: null
    },
    {
        id: 'disk-full',
        from: 'join.md step 4: "Server storage is nearly full"',
        match: [/storage is nearly full/i, /no space left on device/i, /\bENOSPC\b/i],
        step: 3,
        fix: 'This computer has less than 512 MB of free disk space. Free some, then type the same line again.',
        command: null
    },
    {
        id: 'login-missing',
        from: 'join.md: `no such command: login`',
        match: [/no such command:? login/i],
        step: null,
        fix: 'Your di is 0.4.3 or older, which has no di login yet. You do not need it for these steps: everything here works without signing in.',
        command: null
    },
    {
        id: 'no-node',
        from: 'install.sh: node.js not found, and nodejs.org could not be reached',
        match: [/nodejs\.org could not be reached/i, /could not start on this machine/i],
        step: 0,
        fix: 'The installer could not fetch node, the program di runs on. Install Node.js 22.15 or newer from https://nodejs.org (the LTS button), then paste the install line again.',
        command: null
    },
    {
        id: 'node-too-old',
        from: 'ui.mjs: node X is too old',
        match: [/node v?[\d.]+ is too old/i],
        step: 0,
        fix: 'The node on this computer is too old for di. di can fetch its own copy, or you update yours from https://nodejs.org. Then paste the install line again.',
        command: null
    },
    {
        id: 'alpine-libraries',
        from: 'install.sh: needs two system libraries (Alpine)',
        match: [/needs two system libraries/i, /libstdc\+\+/i],
        step: 0,
        fix: 'On Alpine, add the two libraries node needs, then paste the install line again.',
        command: 'apk add --no-cache libstdc++ libgcc'
    },
    {
        id: 'wrong-system',
        from: 'install.sh: does not install on X yet (the Windows line)',
        match: [/does not install on .* yet/i, /'sh' is not recognized/i, /\bsh\b.*is not recognized as/i],
        step: 0,
        fix: 'On Windows the install line is a different one. Pick Windows above and paste its line into PowerShell.',
        command: 'irm https://diiii.xyz/get.ps1 | iex'
    },
    {
        id: 'no-build',
        from: 'install.sh / get.ps1: does not have a build for X',
        match: [/does not have a build for/i],
        step: 0,
        fix: 'di has no build for this kind of computer yet. Write to us with what the line said, and we look at it with you.',
        command: null,
        person: true
    },
    {
        id: 'release-feed',
        from: 'install.sh: could not read the release feed',
        match: [/could not read the release feed/i, /could not download/i, /could not resolve host/i],
        step: 0,
        fix: 'The installer could not reach github.com, where di is downloaded from. Check that this computer is online, then paste the install line again.',
        command: null
    },
    {
        id: 'checksum',
        from: 'install.sh: checksum mismatch',
        match: [/checksum mismatch/i],
        step: 0,
        fix: 'The download arrived damaged, so nothing was installed. Paste the install line again. If it says the same twice, write to us.',
        command: null
    },
    {
        id: 'install-busy',
        from: 'cli.mjs: another install is running',
        match: [/another install is running/i],
        step: 0,
        fix: 'An install is already running on this computer. Wait a minute and try again.',
        command: null
    },
    {
        id: 'find-terminal',
        from: 'startSteps.js WHERE_TO_TYPE',
        match: [/\b(where|how)\b.*\b(terminal|powershell|type it|type this|paste it)\b/i, /\bwhat is (a |the )?terminal\b/i],
        step: 0,
        fix: 'Mac: press ⌘ Space, type Terminal, press Return. Windows: press the Windows key, type PowerShell, press Enter. Linux: Ctrl Alt T opens one on most systems.',
        command: null
    },
    {
        id: 'stop',
        from: 'join.md step 6: di down',
        match: [/\b(how|where)\b.*\b(stop|turn off|close|quit)\b/i],
        step: null,
        fix: 'Type di down when you are done. Your work stays on this computer, in the .di folder.',
        command: 'di down'
    }
]

const clean = (text) => String(text || '').trim()

// The first known problem whose patterns match what the visitor typed or pasted.
export function matchProblem(text) {
    const said = clean(text)
    if (!said) return null
    return KNOWN_PROBLEMS.find((problem) => problem.match.some((pattern) => pattern.test(said))) || null
}

// THE SEAM: who answers. Slice 1 has three answerers, in this order:
//   guide  — a known problem, answered from KNOWN_PROBLEMS, right here
//   claude — the visitor's own Claude (signed in, a key connected or the Claude
//            on their machine): the existing Chat with Claude (serverXR aiChatRoutes)
//   person — a person from us
// Our own model on di-server is NOT here yet: when it exists it goes between guide
// and claude, in this one function, and nothing else on the page changes.
export function pickAnswerer({ text, providers = null } = {}) {
    const problem = matchProblem(text)
    if (problem && !problem.person) return { who: 'guide', problem }
    if (providers && (providers.keyConnected || providers.localClaude)) return { who: 'claude', problem }
    return { who: 'person', problem }
}

export const ANSWERERS_LINE = 'Who answers: the di guide (what we know goes wrong) · your own Claude, if you connected it · a person from us. Our own di model comes later.'
