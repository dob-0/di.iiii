import { describe, expect, it } from 'vitest'
import { describeJsonProblem, jsonProblem } from './jsonCheck.js'

describe('jsonProblem', () => {
    it('is null for JSON that parses', () => {
        expect(jsonProblem('{"a": [1, 2]}')).toBeNull()
    })

    it('names the line and column where the JSON breaks', () => {
        const problem = jsonProblem('{\n  "a": 1,\n  "b" 2\n}')
        expect(problem.line).toBe(3)
        expect(problem.column).toBeGreaterThan(1)
        expect(describeJsonProblem(problem)).toMatch(/^Line 3, column \d+: /)
    })

    it('an unfinished file breaks at its end', () => {
        const problem = jsonProblem('{"a": 1')
        expect(problem.line).toBe(1)
        expect(problem.message).not.toMatch(/position/)
    })
})
