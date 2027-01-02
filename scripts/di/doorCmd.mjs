/**
 * `di door`, `di door add NAME`, `di door rm NAME` — the buttons on this install's home page.
 *
 * The list lives in the running server (serverXR/src/homeDoors.js, /api/home-doors); this file
 * calls the three routes and says what came back. The CLI is the owner the way `di wifi` is: by
 * being on this machine and carrying the install's own token.
 *
 * An address can hold a key, so it is read from standard input and refused on the command line,
 * where the shell's history and every other program's process list would keep it. What is printed
 * is the address without its query part.
 */
import { readEnv } from './state.mjs'

const USAGE = [
    'di door                 the buttons on your home page',
    'di door add NAME        add one; the address is read from standard input:',
    '                          di door add Lamp < address.txt',
    '                        or run it bare and paste the address when it asks',
    'di door rm NAME         remove one'
]

const plainAddress = (address) => {
    try {
        const url = new URL(address)
        return `${url.origin}${url.pathname}${url.search || url.hash ? '?…' : ''}`
    } catch { return '(not an address)' }
}

const same = (a, b) => a.toLowerCase() === b.toLowerCase()

// An address also without its http://: a slash, a dot inside a word, `?key=`, localhost.
const looksLikeAddress = (text) => /\/|\S\.\S|\?\S*=|localhost/i.test(text)
const ON_THE_LINE = {
    code: 2,
    lines: [
        'That looks like an address. It does not go on the command line: it can hold a key, and the shell keeps what is typed.',
        'For a name with a dot or a slash in it, use + on the home page.',
        ...USAGE
    ]
}

/**
 * { code, lines } for one `di door …`; never prints, so a test reads it. `asked`: a person was
 * asked for the address at a prompt. `listFile`: where this install keeps the list.
 */
export const runDoor = async ({ words = [], home, base, readAddress, asked = false, listFile = '', fetchImpl = fetch }) => {
    const [action = 'ls', ...rest] = words
    const name = rest.join(' ').trim()
    if (!['ls', 'add', 'rm'].includes(action) || (action !== 'ls' && !name)) return { code: 2, lines: USAGE }
    if (action === 'add' && looksLikeAddress(name)) return ON_THE_LINE

    const token = readEnv(home).ADMIN_API_TOKEN
    const call = async (method, path = '', body = undefined) => {
        let response
        try {
            response = await fetchImpl(`${base}/api/home-doors${path}`, {
                method,
                headers: {
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    ...(body ? { 'Content-Type': 'application/json' } : {})
                },
                ...(body ? { body: JSON.stringify(body) } : {})
            })
        } catch {
            return { problem: 'This install is not running. Start it with di up.' }
        }
        const answer = await response.json().catch(() => ({}))
        if (response.ok) return { doors: answer.doors || [] }
        if (answer.error === 'list-damaged') {
            return { problem: `The list of buttons is damaged, so nothing was read or changed. The file is ${listFile || 'home-doors.json in the data folder'}: mend it, or move it away to start with an empty list.` }
        }
        if (response.status === 404 && !answer.message) return { problem: 'This install has no home buttons yet: di update brings them.' }
        return { problem: answer.message || `The install answered ${response.status}.` }
    }
    const failed = ({ problem }) => ({ code: 1, lines: [problem] })

    if (action === 'add') {
        const address = String(await readAddress() || '').trim()
        if (!address && asked) return { code: 1, lines: ['Nothing added.'] }
        if (!address) return { code: 2, lines: ['Nothing added: no address came in on standard input.', ...USAGE] }
        const result = await call('POST', '', { name, address })
        return result.problem ? failed(result) : { code: 0, lines: [`Added ${name}. It is on the home page now.`] }
    }

    const found = await call('GET')
    if (found.problem) return failed(found)
    if (action === 'rm') {
        const door = found.doors.find((d) => same(d.name, name))
        // A button may be named `a/b`, so a name is looked up first; an address is not repeated.
        if (!door && looksLikeAddress(name)) return { code: 1, lines: ['There is no button with that name. di door lists them.'] }
        if (!door) return { code: 1, lines: [`There is no button called ${name}. di door lists them.`] }
        const result = await call('DELETE', `/${encodeURIComponent(door.id)}`)
        return result.problem ? failed(result) : { code: 0, lines: [`Removed ${door.name}.`] }
    }
    if (!found.doors.length) return { code: 0, lines: ['No buttons yet. Add one with di door add NAME.'] }
    const width = Math.max(...found.doors.map((d) => d.name.length))
    return { code: 0, lines: found.doors.map((d) => `${d.name.padEnd(width)}  ${plainAddress(d.address)}`) }
}

export const doorUsage = () => USAGE.join('\n')
