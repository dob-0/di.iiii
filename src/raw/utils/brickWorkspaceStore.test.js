import { beforeEach, describe, expect, it } from 'vitest'
import { readBrickWorkspace, writeBrickWorkspace } from './brickWorkspaceStore.js'

describe('brick workspace: hidden previews', () => {
    beforeEach(() => window.localStorage.clear())

    it('keeps the cards whose preview was hidden, per scope', () => {
        writeBrickWorkspace('space:a', { positions: {}, wires: [], loops: [], hiddenPreviews: { 'project:x': true } })
        expect(readBrickWorkspace('space:a').hiddenPreviews).toEqual({ 'project:x': true })
        expect(readBrickWorkspace('space:b').hiddenPreviews).toEqual({})
    })

    it('reads an older saved workspace (no hiddenPreviews) as all shown', () => {
        window.localStorage.setItem('di.brick.workspace.v1:space:old', JSON.stringify({ positions: { a: { x: 1, y: 2 } } }))
        const ws = readBrickWorkspace('space:old')
        expect(ws.hiddenPreviews).toEqual({})
        expect(ws.positions).toEqual({ a: { x: 1, y: 2 } })
    })
})
