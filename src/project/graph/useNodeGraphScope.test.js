import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    buildScopeStackForNode,
    isNodeInScope,
    readScopeIdFromSearch,
    useNodeGraphScope,
    writeScopeIdToSearch
} from './useNodeGraphScope.js'

const ROOT_TYPE = 'universe.node0'

describe('useNodeGraphScope', () => {
    it('starts at the root scope (null) with no root node', () => {
        const { result } = renderHook(() => useNodeGraphScope({ nodes: [], rootTypeId: ROOT_TYPE }))
        expect(result.current.navStack).toEqual([null])
        expect(result.current.currentScopeId).toBe(null)
    })

    it('auto-enters the root node once it appears', () => {
        const { result, rerender } = renderHook(
            ({ nodes }) => useNodeGraphScope({ nodes, rootTypeId: ROOT_TYPE }),
            { initialProps: { nodes: [] } }
        )
        expect(result.current.navStack).toEqual([null])

        rerender({ nodes: [{ id: 'node0', typeId: ROOT_TYPE }] })
        expect(result.current.navStack).toEqual([null, 'node0'])
        expect(result.current.currentScopeId).toBe('node0')
    })

    it('does not re-enter the root node if the user has already navigated away', () => {
        const nodes = [
            { id: 'node0', typeId: ROOT_TYPE },
            { id: 'child', typeId: 'geom.cube', parentId: 'node0' }
        ]
        const { result, rerender } = renderHook(
            ({ n }) => useNodeGraphScope({ nodes: n, rootTypeId: ROOT_TYPE }),
            { initialProps: { n: nodes } }
        )
        expect(result.current.navStack).toEqual([null, 'node0'])

        act(() => { result.current.enterNode('child') })
        expect(result.current.navStack).toEqual([null, 'node0', 'child'])

        // A re-render with the same node list (root still present) must not
        // reset the user back to the root — auto-enter only fires once.
        rerender({ n: [...nodes] })
        expect(result.current.navStack).toEqual([null, 'node0', 'child'])
    })

    it('navigateToScope truncates the stack to the target index', () => {
        const nodes = [{ id: 'node0', typeId: ROOT_TYPE }]
        const { result } = renderHook(() => useNodeGraphScope({ nodes, rootTypeId: ROOT_TYPE }))

        act(() => { result.current.enterNode('a') })
        act(() => { result.current.enterNode('b') })
        expect(result.current.navStack).toEqual([null, 'node0', 'a', 'b'])

        act(() => { result.current.navigateToScope(1) })
        expect(result.current.navStack).toEqual([null, 'node0'])
    })

    it('truncates the stack when a scoped node is deleted (no ghost scope)', () => {
        let nodes = [
            { id: 'node0', typeId: ROOT_TYPE },
            { id: 'child', typeId: 'geom.cube', parentId: 'node0' }
        ]
        const { result, rerender } = renderHook(
            ({ n }) => useNodeGraphScope({ nodes: n, rootTypeId: ROOT_TYPE }),
            { initialProps: { n: nodes } }
        )
        act(() => { result.current.enterNode('child') })
        expect(result.current.navStack).toEqual([null, 'node0', 'child'])

        // 'child' is deleted from the document
        nodes = [{ id: 'node0', typeId: ROOT_TYPE }]
        rerender({ n: nodes })
        expect(result.current.navStack).toEqual([null, 'node0'])
    })

    it('falls back to the root [null] frame if every scoped node is deleted at once', () => {
        let nodes = [{ id: 'node0', typeId: ROOT_TYPE }]
        const { result, rerender } = renderHook(
            ({ n }) => useNodeGraphScope({ nodes: n, rootTypeId: ROOT_TYPE }),
            { initialProps: { n: nodes } }
        )
        expect(result.current.navStack).toEqual([null, 'node0'])

        nodes = []
        rerender({ n: nodes })
        expect(result.current.navStack).toEqual([null])
    })

    it('reset() returns to the root [null] frame', () => {
        const nodes = [{ id: 'node0', typeId: ROOT_TYPE }]
        const { result } = renderHook(() => useNodeGraphScope({ nodes, rootTypeId: ROOT_TYPE }))
        act(() => { result.current.enterNode('a') })
        expect(result.current.navStack).toEqual([null, 'node0', 'a'])

        act(() => { result.current.reset() })
        expect(result.current.navStack).toEqual([null])
    })

    it('goToRoot replaces the whole stack regardless of prior depth', () => {
        const nodes = [{ id: 'node0', typeId: ROOT_TYPE }]
        const { result } = renderHook(() => useNodeGraphScope({ nodes, rootTypeId: ROOT_TYPE }))
        act(() => { result.current.enterNode('a') })
        act(() => { result.current.enterNode('b') })
        expect(result.current.navStack).toEqual([null, 'node0', 'a', 'b'])

        act(() => { result.current.goToRoot('node0') })
        expect(result.current.navStack).toEqual([null, 'node0'])
    })

    it('works with no rootTypeId at all (manual navigation only)', () => {
        const nodes = [{ id: 'x', typeId: 'geom.cube' }]
        const { result } = renderHook(() => useNodeGraphScope({ nodes }))
        expect(result.current.navStack).toEqual([null])
        act(() => { result.current.enterNode('x') })
        expect(result.current.navStack).toEqual([null, 'x'])
    })
})

describe('isNodeInScope — the one predicate selection visibility hangs off', () => {
    it('a root node is in the root scope, spelled null or undefined', () => {
        expect(isNodeInScope({ id: 'a' }, null)).toBe(true)
        expect(isNodeInScope({ id: 'a' }, undefined)).toBe(true)
        expect(isNodeInScope({ id: 'a', parentId: null }, null)).toBe(true)
    })

    it('a child is in its parent scope and nowhere else', () => {
        const child = { id: 'c', parentId: 'geo' }
        expect(isNodeInScope(child, 'geo')).toBe(true)
        expect(isNodeInScope(child, null)).toBe(false)
        expect(isNodeInScope(child, 'other')).toBe(false)
    })

    it('no node is in no scope', () => {
        expect(isNodeInScope(null, null)).toBe(false)
        expect(isNodeInScope(undefined, 'geo')).toBe(false)
    })
})

describe('useNodeGraphScope URL persistence (?in={nodeId}) & up-level callback', () => {
    afterEach(() => {
        window.history.replaceState({}, '', '/')
    })

    it('reads and writes ?in={nodeId} while preserving sibling query params', () => {
        expect(readScopeIdFromSearch('?in=geo-1')).toBe('geo-1')
        expect(readScopeIdFromSearch('?view=brick&in=n2')).toBe('n2')
        expect(readScopeIdFromSearch('')).toBeNull()
        expect(writeScopeIdToSearch('?foo=1', 'geo-1')).toBe('?foo=1&in=geo-1')
        expect(writeScopeIdToSearch('?foo=1&in=geo-1', null)).toBe('?foo=1')
    })

    it('reconstructs ancestor stacks from parentId and stops on cycles', () => {
        const nodes = [
            { id: 'a', parentId: null },
            { id: 'b', parentId: 'a' },
            { id: 'c', parentId: 'b' }
        ]
        expect(buildScopeStackForNode(nodes, 'c')).toEqual([null, 'a', 'b', 'c'])
        expect(buildScopeStackForNode(nodes, 'missing')).toBeNull()

        const cyclic = [
            { id: 'x', parentId: 'y' },
            { id: 'y', parentId: 'x' }
        ]
        expect(buildScopeStackForNode(cyclic, 'x')).toEqual([null, 'y', 'x'])
    })

    it('syncs enterNode / navigateToScope / popstate with ?in={nodeId}', () => {
        window.history.replaceState({}, '', '/hayfilm/raw/projects/p1')
        const nodes = [
            { id: 'a', typeId: 'geom.geo', parentId: null },
            { id: 'b', typeId: 'geom.geo', parentId: 'a' }
        ]
        const { result } = renderHook(() => useNodeGraphScope({ nodes, syncUrl: true }))

        act(() => { result.current.enterNode('a') })
        expect(window.location.search).toBe('?in=a')
        expect(result.current.navStack).toEqual([null, 'a'])

        act(() => { result.current.enterNode('b') })
        expect(window.location.search).toBe('?in=b')
        expect(result.current.navStack).toEqual([null, 'a', 'b'])

        // Simulate browser Back changing URL to ?in=a and firing popstate
        window.history.replaceState({}, '', '/hayfilm/raw/projects/p1?in=a')
        act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
        expect(result.current.navStack).toEqual([null, 'a'])
        expect(result.current.currentScopeId).toBe('a')

        // Browser Back again to root (no ?in=)
        window.history.replaceState({}, '', '/hayfilm/raw/projects/p1')
        act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
        expect(result.current.navStack).toEqual([null])
        expect(result.current.currentScopeId).toBeNull()
    })

    it('hydrates ?in={nodeId} across reload once project nodes finish loading', () => {
        window.history.replaceState({}, '', '/hayfilm/raw/projects/p1?in=child')
        const { result, rerender } = renderHook(
            ({ nodes, hasLoaded }) => useNodeGraphScope({ nodes, syncUrl: true, hasLoaded }),
            { initialProps: { nodes: [], hasLoaded: false } }
        )
        // Still loading — waits without stripping ?in=child
        expect(window.location.search).toBe('?in=child')

        rerender({
            nodes: [
                { id: 'parent', typeId: 'geom.geo', parentId: null },
                { id: 'child', typeId: 'view.text', parentId: 'parent' }
            ],
            hasLoaded: true
        })
        expect(result.current.navStack).toEqual([null, 'parent', 'child'])
        expect(result.current.currentScopeId).toBe('child')
    })

    it('falls back to root when ?in= points to a missing node after load', () => {
        window.history.replaceState({}, '', '/hayfilm/raw/projects/p1?in=gone')
        const { result } = renderHook(() => useNodeGraphScope({
            nodes: [{ id: 'a', typeId: 'geom.cube' }],
            syncUrl: true,
            hasLoaded: true
        }))
        expect(result.current.navStack).toEqual([null])
        expect(window.location.search).toBe('')
    })

    it('calls onLeaveRoot when leaveScope is invoked at root scope', () => {
        const onLeaveRoot = vi.fn()
        const nodes = [{ id: 'a', typeId: 'geom.geo' }]
        const { result } = renderHook(() => useNodeGraphScope({ nodes, onLeaveRoot }))

        act(() => { result.current.enterNode('a') })
        expect(result.current.currentScopeId).toBe('a')

        // Inside a node: leaveScope steps back to root without calling onLeaveRoot
        act(() => { result.current.leaveScope() })
        expect(result.current.currentScopeId).toBeNull()
        expect(onLeaveRoot).not.toHaveBeenCalled()

        // At root: leaveScope steps up to parent level (e.g. /{space})
        act(() => { result.current.leaveScope() })
        expect(onLeaveRoot).toHaveBeenCalledTimes(1)
    })
})
