import { useCallback, useEffect, useRef, useState } from 'react'
import { useAsk } from '../../components/ui/useAsk.js'
import {
    deleteSpaceOrder,
    getSpaceOrder,
    listSpaceOrders,
    setSpaceOrderStatus,
    switchSpaceOrders
} from '../../services/spaceOrdersApi.js'
import { appNavigate } from '../../utils/appNavigate.js'
import { buildWikiArticlePath } from '../../utils/spaceRouting.js'
import { buildSpacesPath, buildStudioHubPath } from '../utils/studioRouting.js'
import OrderRow, { STATUS_WORDS } from './OrderRow.jsx'
import '../styles/studio-hub.css'
import '../styles/studio-space-hub.css'
import '../styles/space-orders.css'

// /<space>/studio/orders: what visitors ordered on this space's own pages. The
// server decides who may read it (serverXR/src/orders/orderRights.js); this page
// only shows its answer.

const REFRESH_MS = 30_000

// The newest `pages` pages as one list. All of them again at every refresh, so
// nothing is missing or twice when new orders push the older ones down.
const readOrders = async (spaceId, { status, pages }) => {
    const list = await listSpaceOrders(spaceId, { status })
    for (let page = 1; page < pages && list.before; page += 1) {
        const older = await listSpaceOrders(spaceId, { status, before: list.before })
        list.orders.push(...older.orders)
        list.before = older.before
    }
    return list
}

export default function SpaceOrders({ spaceId }) {
    const [list, setList] = useState(null) // null = not read yet, or not ours to read
    const [status, setStatus] = useState('') // '' = all
    const [pages, setPages] = useState(1)
    const [pictures, setPictures] = useState({}) // order id -> the pictures of each item, once its row was in sight
    const [busy, setBusy] = useState('') // the order id, or 'switch', something is running for
    const [error, setError] = useState('')
    const newest = useRef(0)
    const asked = useRef(new Set())
    const { ask, askDialog } = useAsk()

    const load = useCallback(async () => {
        newest.current += 1
        const mine = newest.current
        try {
            const answer = await readOrders(spaceId, { status, pages })
            if (mine !== newest.current) return
            setList(answer)
            setError('')
        } catch (e) {
            if (mine !== newest.current) return
            // Not allowed any more, or the space is gone: nothing stays on the
            // screen. Anything else (no network) keeps what was read before.
            if ([401, 403, 404].includes(e.status)) {
                setList(null)
                setPictures({})
                asked.current.clear()
            }
            setError(e.message || 'The orders could not be read.')
        }
    }, [spaceId, status, pages])

    useEffect(() => { load() }, [load])

    useEffect(() => {
        const tick = () => { if (document.visibilityState !== 'hidden') load() }
        const timer = setInterval(tick, REFRESH_MS)
        document.addEventListener('visibilitychange', tick)
        return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
    }, [load])

    // Each order once. A failed try is forgotten, so the next one is made.
    const readPictures = useCallback(async (orderId) => {
        if (asked.current.has(orderId)) return
        asked.current.add(orderId)
        try {
            const { items } = await getSpaceOrder(spaceId, orderId)
            setPictures((known) => ({ ...known, [orderId]: items.map((item) => item.pictures) }))
        } catch {
            asked.current.delete(orderId)
        }
    }, [spaceId])

    // Does one thing, reads the list again after it, and says what went wrong.
    const run = async (what, action) => {
        setBusy(what)
        try {
            await action()
            await load()
        } catch (e) {
            setError(e.message || 'That did not work.')
        } finally {
            setBusy('')
        }
    }

    const remove = async (order) => {
        const yes = await ask({
            title: `Delete order ${order.code} for good?`,
            body: 'It is gone from this list then, with its pictures. There is no way back.',
            confirmLabel: 'Delete for good',
            danger: true
        })
        if (yes) await run(order.id, () => deleteSpaceOrder(spaceId, order.id))
    }

    const chooseStatus = (next) => { setStatus(next); setPages(1) }

    const total = list ? Object.values(list.counts).reduce((sum, n) => sum + n, 0) : 0
    const orders = (list?.orders || []).filter((order) => !status || order.status === status)

    return (
        <main className="preferences-page space-orders">
            <header className="sh-top-row">
                <div>
                    <p className="sh-space-context">Space: {list?.space.label || spaceId}</p>
                    <h1 className="sh-title">Orders</h1>
                </div>
                <nav className="sh-top-actions">
                    <button type="button" className="sh-link" onClick={() => appNavigate(buildSpacesPath())}>← Spaces</button>
                    <span className="sh-sep">·</span>
                    <button type="button" className="sh-link" onClick={() => appNavigate(buildStudioHubPath(spaceId))}>Projects</button>
                </nav>
            </header>
            <p className="space-orders-note">
                What visitors ordered on the pages of this space. Only people who can edit this space and the admins of this di can read it.
                {' '}<a href={buildWikiArticlePath('orders')}>How a page sends an order</a>
            </p>
            {error && <p className="space-orders-note space-orders-error" role="alert">{error}</p>}
            {!list && !error && <p className="space-orders-note">Reading the orders…</p>}
            {list && (
                <>
                    {list.canManage ? (
                        <button
                            type="button"
                            role="switch"
                            aria-checked={list.open}
                            className={`ssh-switch${list.open ? ' is-on' : ''}`}
                            disabled={busy === 'switch'}
                            onClick={() => run('switch', () => switchSpaceOrders(spaceId, !list.open))}
                        >
                            <span className="ssh-switch-track" aria-hidden="true"><span className="ssh-switch-knob" /></span>
                            <span className="ssh-switch-label">Visitors can send orders</span>
                            <span className="ssh-switch-state" aria-hidden="true">{list.open ? 'On' : 'Off'}</span>
                        </button>
                    ) : (
                        <p className="space-orders-note">
                            {list.open ? 'Visitors can send orders.' : 'Orders are switched off. The owner of this space can switch them on.'}
                        </p>
                    )}
                    {list.open && !list.space.isPublic && (
                        <p className="space-orders-note">This space is private, so no order can come in until it is public.</p>
                    )}
                    {!list.open && total > 0 && (
                        <p className="space-orders-note">Switched off, no new order can come in. The ones below stay.</p>
                    )}
                    <p className="space-orders-note">An order here is only a note. The proof is the buyer’s message with the same code.</p>
                    <div className="order-buttons" role="group" aria-label="Show">
                        {[['', 'All'], ...Object.entries(STATUS_WORDS)].map(([name, words]) => (
                            <button
                                key={name}
                                type="button"
                                className={`toggle-button${status === name ? ' active' : ''}`}
                                aria-pressed={status === name}
                                onClick={() => chooseStatus(name)}
                            >
                                {words} ({name ? list.counts[name] : total})
                            </button>
                        ))}
                    </div>
                    {orders.length === 0 && <p className="space-orders-note">{total ? 'No orders like this.' : 'No orders yet.'}</p>}
                    <ul className="order-list">
                        {orders.map((order) => (
                            <OrderRow
                                key={order.id}
                                order={order}
                                pictures={pictures[order.id]}
                                busy={busy === order.id}
                                onSeen={readPictures}
                                onStatus={(_order, next) => run(order.id, () => setSpaceOrderStatus(spaceId, order.id, next))}
                                onDelete={list.canManage ? remove : undefined}
                            />
                        ))}
                    </ul>
                    {list.before && (
                        <button type="button" className="toggle-button" onClick={() => setPages(pages + 1)}>Older orders</button>
                    )}
                </>
            )}
            {askDialog}
        </main>
    )
}
