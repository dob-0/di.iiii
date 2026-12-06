// Is this JSON? null when it parses; otherwise where it breaks, in words a
// person can act on: { line, column, message }. The engine's own message names a
// character position (V8: "... at position 42", newer: "(line 3 column 5)");
// both are turned into a line and a column counted from 1.
export function jsonProblem(text = '') {
    try {
        JSON.parse(String(text))
        return null
    } catch (error) {
        const raw = String(error?.message || 'Not valid JSON')
        const source = String(text)
        let line = null
        let column = null
        const lc = /line (\d+) column (\d+)/i.exec(raw)
        const pos = /position (\d+)/i.exec(raw)
        if (lc) {
            line = Number(lc[1])
            column = Number(lc[2])
        } else if (pos) {
            const before = source.slice(0, Number(pos[1]))
            const lines = before.split('\n')
            line = lines.length
            column = lines[lines.length - 1].length + 1
        } else if (/unexpected end/i.test(raw)) {
            const lines = source.split('\n')
            line = lines.length
            column = lines[lines.length - 1].length + 1
        }
        const message = raw
            .replace(/^JSON\.parse:\s*/i, '')
            .replace(/\s*\(line \d+ column \d+\)/i, '')
            .replace(/\s*in JSON at position \d+/i, '')
            .replace(/\s*at position \d+/i, '')
        return { line, column, message }
    }
}

export const describeJsonProblem = (problem) => {
    if (!problem) return ''
    const where = problem.line ? `Line ${problem.line}, column ${problem.column}: ` : ''
    return `${where}${problem.message}`
}
