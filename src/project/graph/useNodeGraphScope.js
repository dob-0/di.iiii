import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

// Node-graph "scope" navigation: a breadcrumb stack of node ids, where
// entering a node makes its interior the current authoring surface (nodes
// created next are children of it). Lane-agnostic — Raw's floating-window
// shell and (eventually) a Studio graph panel both need the same concept.
// UI-shell side effects that ride along with navigation (e.g. Raw's
// world-fullscreen toggle when entering a world node) stay in the caller;
// this hook only owns the stack itself.
// Where a selection is allowed to be VISIBLE: only in the scope where the
// node actually stands. The root scope is null; a node's home is its
// parentId. Everything the editor shows about a selection — inspector,
// Delete, pills — hangs off this one predicate.
export const isNodeInScope = (node, scopeId) =>
    Boolean(node) && (node.parentId || null) === (scopeId || null)

export const SCOPE_QUERY_PARAM = 'in'

export const readScopeIdFromSearch = (search = '') => {
    try {
        const raw = new URLSearchParams(search || '').get(SCOPE_QUERY_PARAM)
        const trimmed = typeof raw === 'string' ? raw.trim() : ''
        return trimmed || null
    } catch {
        return null
    }
}

export const writeScopeIdToSearch = (search = '', scopeId = null) => {
    const params = new URLSearchParams(search || '')
    if (scopeId) params.set(SCOPE_QUERY_PARAM, scopeId)
    else params.delete(SCOPE_QUERY_PARAM)
    const next = params.toString()
    return next ? `?${next}` : ''
}

// Reconstruct the full breadcrumb path [null, ..., targetId] from parentId
// links, guarded against malformed cycles. Returns null when targetId does not
// exist in `nodes`.
export const buildScopeStackForNode = (nodes = [], targetId = null) => {
    if (!targetId || !Array.isArray(nodes) || !nodes.length) return null
    const byId = new Map(nodes.map((node) => [node.id, node]))
    if (!byId.has(targetId)) return null
    const chain = []
    const seen = new Set()
    let cur = targetId
    while (cur && !seen.has(cur) && byId.has(cur)) {
        seen.add(cur)
        chain.push(cur)
        cur = byId.get(cur)?.parentId || null
    }
    chain.reverse()
    return [null, ...chain]
}

const syncBrowserScopeUrl = (scopeId, { replace = false } = {}) => {
    if (typeof window === 'undefined' || !window.history || !window.location) return
    const nextSearch = writeScopeIdToSearch(window.location.search, scopeId)
    if (nextSearch === (window.location.search || '')) return
    const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash || ''}`
    try {
        if (replace) window.history.replaceState({ rawScopeId: scopeId || null }, '', nextUrl)
        else window.history.pushState({ rawScopeId: scopeId || null }, '', nextUrl)
    } catch {
        // Blocked history in restricted iframes — keep in-memory stack working.
    }
}

export function useNodeGraphScope({
    nodes,
    rootTypeId = null,
    syncUrl = false,
    handlePopState = false,
    hasLoaded = true,
    onLeaveRoot = null
}) {
    const initialUrlScopeId = useMemo(
        () => (syncUrl && typeof window !== 'undefined' ? readScopeIdFromSearch(window.location.search) : null),
        // Only sampled once on mount; subsequent URL changes arrive via popstate.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [syncUrl]
    )

    const [navStack, setNavStack] = useState(() => {
        if (initialUrlScopeId) {
            const hydrated = buildScopeStackForNode(nodes, initialUrlScopeId)
            if (hydrated) return hydrated
        }
        return [null]
    })
    const [pendingUrlScopeId, setPendingUrlScopeId] = useState(() => {
        if (!initialUrlScopeId) return null
        return buildScopeStackForNode(nodes, initialUrlScopeId) ? null : initialUrlScopeId
    })

    const navStackRef = useRef(navStack)
    const nodesRef = useRef(nodes)
    const onLeaveRootRef = useRef(onLeaveRoot)
    useEffect(() => { navStackRef.current = navStack }, [navStack])
    useEffect(() => { nodesRef.current = nodes }, [nodes])
    useEffect(() => { onLeaveRootRef.current = onLeaveRoot }, [onLeaveRoot])

    // Hydrate a ?in={nodeId} deep link once the document's nodes arrive.
    // A saved link pointing to a deleted/missing node falls back to root once
    // the document finishes loading.
    useEffect(() => {
        if (!syncUrl || !pendingUrlScopeId) return
        const hydrated = buildScopeStackForNode(nodes, pendingUrlScopeId)
        if (hydrated) {
            setNavStack(hydrated)
            setPendingUrlScopeId(null)
            return
        }
        if (hasLoaded) {
            setPendingUrlScopeId(null)
            syncBrowserScopeUrl(null, { replace: true })
        }
    }, [syncUrl, pendingUrlScopeId, nodes, hasLoaded])

    const hasRootNode = useMemo(
        () => Boolean(rootTypeId) && nodes.some((node) => node.typeId === rootTypeId),
        [nodes, rootTypeId]
    )

    // Auto-enter the root node's scope on load or when it first appears, unless
    // a ?in={nodeId} deep link already picked a scope.
    useEffect(() => {
        if (!hasRootNode) return
        if (pendingUrlScopeId || navStackRef.current.length > 1) return
        const rootNode = nodes.find((node) => node.typeId === rootTypeId)
        if (rootNode) setNavStack((prev) => (prev.includes(rootNode.id) ? prev : [null, rootNode.id]))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasRootNode])

    // Truncate the stack when a scoped node is deleted — prevents a ghost scope.
    useEffect(() => {
        if (pendingUrlScopeId) return
        const nodeIds = new Set(nodes.map((node) => node.id))
        setNavStack((prev) => {
            const cutAt = prev.findIndex((id) => id !== null && !nodeIds.has(id))
            if (cutAt === -1) return prev
            const next = prev.slice(0, cutAt)
            const resolved = next.length > 0 ? next : [null]
            if (syncUrl) syncBrowserScopeUrl(resolved[resolved.length - 1], { replace: true })
            return resolved
        })
    }, [nodes, pendingUrlScopeId, syncUrl])

    // Browser Back/Forward sync: when ?in= changed in the address bar, mirror
    // it into navStack. When a synthetic popstate fires without mutating the
    // address bar (e.g. mobile/test Back), pop one scope level cleanly without
    // ever underflowing past root [null].
    useEffect(() => {
        if ((!syncUrl && !handlePopState) || typeof window === 'undefined') return undefined
        const onPopState = () => {
            setPendingUrlScopeId(null)
            const currentStack = navStackRef.current
            const currentScope = currentStack[currentStack.length - 1]
            if (syncUrl) {
                const urlScopeId = readScopeIdFromSearch(window.location.search)
                if (urlScopeId !== currentScope) {
                    const next = urlScopeId
                        ? (buildScopeStackForNode(nodesRef.current, urlScopeId) || [null])
                        : [null]
                    setNavStack(next)
                    return
                }
            }
            if (currentStack.length > 1) {
                const next = currentStack.slice(0, -1)
                setNavStack(next)
                if (syncUrl) syncBrowserScopeUrl(next[next.length - 1], { replace: true })
            }
        }
        window.addEventListener('popstate', onPopState)
        return () => window.removeEventListener('popstate', onPopState)
    }, [syncUrl, handlePopState])

    const currentScopeId = navStack[navStack.length - 1]

    const enterNode = useCallback((nodeId) => {
        if (!nodeId) return
        setPendingUrlScopeId(null)
        setNavStack((prev) => (prev[prev.length - 1] === nodeId ? prev : [...prev, nodeId]))
        if (syncUrl) syncBrowserScopeUrl(nodeId)
    }, [syncUrl])

    const navigateToScope = useCallback((targetIndex) => {
        if (targetIndex < 0) {
            onLeaveRootRef.current?.()
            return
        }
        setPendingUrlScopeId(null)
        const current = navStackRef.current
        const next = current.slice(0, targetIndex + 1)
        const resolved = next.length > 0 ? next : [null]
        setNavStack(resolved)
        if (syncUrl) syncBrowserScopeUrl(resolved[resolved.length - 1])
    }, [syncUrl])

    // Step one level up: inside a node -> its parent scope; at project root ->
    // invoke onLeaveRoot (e.g. step back up to /{space}).
    const leaveScope = useCallback(() => {
        const current = navStackRef.current
        if (current.length > 1) {
            navigateToScope(current.length - 2)
        } else {
            onLeaveRootRef.current?.()
        }
    }, [navigateToScope])

    // Jump directly to a top-level node's interior, replacing the whole
    // stack rather than pushing onto it (e.g. "start from the root node"
    // shortcuts that don't care what scope the user was previously in).
    const goToRoot = useCallback((nodeId) => {
        setPendingUrlScopeId(null)
        setNavStack([null, nodeId])
        if (syncUrl) syncBrowserScopeUrl(nodeId)
    }, [syncUrl])

    const reset = useCallback(() => {
        setPendingUrlScopeId(null)
        setNavStack([null])
        if (syncUrl) syncBrowserScopeUrl(null, { replace: true })
    }, [syncUrl])

    return { navStack, currentScopeId, enterNode, navigateToScope, leaveScope, goToRoot, reset }
}
