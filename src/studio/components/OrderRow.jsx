import { useEffect, useRef, useState } from 'react'

// One order in a space's list (SpaceOrders.jsx), all of it in sight: the code,
// when, the total, and every item with its colours and pictures. What a page
// sent is drawn as text; colours and pictures can only be what the server took
// (serverXR/src/orders/orderForm.js).

export const STATUS_WORDS = {
    new: 'Waiting for the message',
    working: 'Message is there',
    done: 'Done',
    cancelled: 'Cancelled'
}

function OrderItem({ item, pictures = [] }) {
    const [big, setBig] = useState(-1) // the one picture that is shown large
    return (
        <li className={`order-item${big < 0 ? '' : ' has-big'}`}>
            {item.pictureCount > 0 && (
                <div className="order-pictures">
                    {Array.from({ length: item.pictureCount }, (_, i) => (pictures[i] ? (
                        <button
                            key={i}
                            type="button"
                            className={`order-picture${big === i ? ' is-big' : ''}`}
                            aria-expanded={big === i}
                            onClick={() => setBig(big === i ? -1 : i)}
                        >
                            <img src={pictures[i]} alt={`${item.name} (${i + 1} of ${item.pictureCount})`} />
                        </button>
                    ) : <span key={i} className="order-picture" />))}
                </div>
            )}
            <div>
                <p className="order-name">{item.count} × {item.name}</p>
                {item.colors.length > 0 && (
                    <p className="order-colors" role="img" aria-label={`Colours ${item.colors.join(', ')}`}>
                        {item.colors.map((color, i) => <span key={i} title={color} style={{ backgroundColor: color }} />)}
                    </p>
                )}
            </div>
        </li>
    )
}

// `pictures`: one list per item, once onSeen has read them.
export default function OrderRow({ order, pictures, busy, onSeen, onStatus, onDelete }) {
    const row = useRef(null)
    const waiting = !pictures && order.items.some((item) => item.pictureCount > 0)

    // Only the rows in sight ask for their pictures: 200 orders could have 12 MB
    // of them. Asked again with every fresh list, so a try that failed is made up for.
    useEffect(() => {
        if (!waiting) return undefined
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) onSeen(order.id)
        }, { rootMargin: '200px' })
        observer.observe(row.current)
        return () => observer.disconnect()
    }, [waiting, order, onSeen])

    return (
        <li ref={row} className={`order-row is-${order.status}`}>
            <div className="order-head">
                <h2 className="order-code">{order.code}</h2>
                {onDelete && (
                    <button type="button" className="toggle-button order-delete" disabled={busy} onClick={() => onDelete(order)}>Delete</button>
                )}
            </div>
            <p className="order-status">{STATUS_WORDS[order.status]}</p>
            <p className="order-facts">
                <time dateTime={new Date(order.createdAt).toISOString()}>
                    {new Date(order.createdAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                </time>
                {order.total !== null && <strong>Total {order.total.toLocaleString()} {order.currency}</strong>}
            </p>
            <ul className="order-items">
                {order.items.map((item, i) => <OrderItem key={i} item={item} pictures={pictures?.[i]} />)}
            </ul>
            <div className="order-buttons" role="group" aria-label={`Change ${order.code}`}>
                {Object.entries(STATUS_WORDS).filter(([status]) => status !== order.status).map(([status, words]) => (
                    <button key={status} type="button" className="toggle-button" disabled={busy} onClick={() => onStatus(order, status)}>
                        {words}
                    </button>
                ))}
            </div>
        </li>
    )
}
