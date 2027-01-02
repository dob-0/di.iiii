import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './phoneBar.css'
import { appNavigate } from '../utils/appNavigate.js'
import { MORE_HASH } from './phoneParts.js'
import { useAccountDoor } from './accountDoor.js'
import useAuthSession from '../hooks/useAuthSession.js'

/**
 * The one bar of a phone: at the bottom, under the thumb (owner, 2027-01-02, from one sketch).
 *
 * On a phone it takes the place of the links along the top of every page. A page says what stands on it; whatever does
 * not fit a thumb's width waits behind More, never off the edge. The page's own tools may be a ROW: an item with `row`
 * opens it right above the bar, so nothing lies over the picture.
 *
 * An item: { key, label, href | onPress, on, strong, row, name, rel }. `strong` is the one filled button, `name` what a screen
 * reader hears when the label is a sign ("+"). `bare` leaves the row alone, with no places under it.
 */

/** The iiii app on a phone names itself in its user agent (android-arch/). Only there is our own system one tap away. */
export const inPhoneApp = () => typeof navigator !== 'undefined' && /\biiii-app\//.test(navigator.userAgent)
export const STRO_LINK = 'iiii-app://stro'

// The app fills the phone already, and an iPhone has no such thing: there the word is not shown.
const canFill = () => typeof document !== 'undefined' && Boolean(document.fullscreenEnabled) && !inPhoneApp()
const fullScreen = () => ({
    key: 'full',
    label: document.fullscreenElement ? 'Leave full screen' : 'Full screen',
    onPress: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})
})

// A guest, or an account with all its spaces made, has no "+". The last answer stands until the next page has its own, so
// the word does not blink from page to page.
let mayMakeSpace = true
function IfMayMakeSpace({ children }) {
    const { loading, error, canCreateSpace } = useAuthSession()
    const known = !loading && !error
    useEffect(() => { if (known) mayMakeSpace = Boolean(canCreateSpace) }, [known, canCreateSpace])
    return (known ? canCreateSpace : mayMakeSpace) ? children : null
}

const plainPress = (event) => event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)

export default function PhoneBar({ items = [], more = [], here = null, facts = null, over = false, bare = false }) {
    // what is open above the bar: 'more', an item's own row, or nothing. A page's row is open until it is closed.
    const firstRow = items.find((item) => item.row)?.key || null
    // (the app's own strip, over di.stro, has the same words: its More opens a page with More open)
    const [asked, setAsked] = useState(() => window.location.hash === MORE_HASH && more.length > 0)
    const [open, setOpen] = useState(asked ? 'more' : firstRow)
    const shown = asked ? open : firstRow
    const box = useRef(null)
    const choose = (key) => { setAsked(true); setOpen(shown === key ? null : key) }
    const close = () => { setAsked(true); setOpen(firstRow) }

    // The word leaves the address once it is heard: a page loaded again does not open More by itself.
    useEffect(() => {
        if (asked && window.location.hash === MORE_HASH) window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }, [asked])

    useLayoutEffect(() => {
        const root = document.documentElement
        root.classList.add('has-phone-bar')
        root.classList.toggle('phone-bar-over', over)
        root.classList.toggle('phone-bar-bare', bare)
        return () => root.classList.remove('has-phone-bar', 'phone-bar-over', 'phone-bar-bare')
    }, [over, bare])

    // More closes on a choice, a press anywhere else, Escape, or a phone's back.
    useEffect(() => {
        if (shown !== 'more') return undefined
        const away = (event) => {
            if (event.type === 'keydown' ? event.key !== 'Escape' : box.current?.contains(event.target)) return
            setOpen(firstRow)
        }
        window.addEventListener('pointerdown', away)
        window.addEventListener('keydown', away)
        // A phone's own "back" closes what is open before it leaves the page (the app on a phone asks by itself: phone.js).
        const back = typeof window.CloseWatcher === 'function' ? new window.CloseWatcher() : null
        if (back) back.onclose = () => setOpen(firstRow)
        return () => {
            back?.destroy()
            window.removeEventListener('pointerdown', away)
            window.removeEventListener('keydown', away)
        }
    }, [shown, firstRow])

    const part = (item, className) => {
        const on = item.row ? shown === item.key : (item.on ?? item.key === here) && shown !== 'more'
        const classes = [className, on && 'is-on', item.strong && 'is-strong'].filter(Boolean).join(' ')
        if (item.href) {
            return (
                <a
                    key={item.key}
                    className={classes}
                    href={item.href}
                    rel={item.rel}
                    aria-label={item.name}
                    aria-current={item.key === here ? 'page' : undefined}
                    onClick={(event) => {
                        close()
                        if (!item.inApp || !plainPress(event)) return
                        event.preventDefault()
                        appNavigate(item.href)
                    }}
                >{item.label}</a>
            )
        }
        return (
            <button
                key={item.key}
                type="button"
                className={classes}
                aria-label={item.name}
                aria-expanded={item.row ? on : undefined}
                aria-pressed={item.row || item.on === undefined ? undefined : Boolean(item.on)}
                disabled={item.disabled}
                onClick={() => {
                    if (item.row) return choose(item.key)
                    close()
                    return item.onPress?.()
                }}
            >{item.label}</button>
        )
    }

    const account = useAccountDoor()
    const behind = more.length === 0 ? more : [
        ...more,
        ...(canFill() ? [fullScreen()] : []),
        ...(account ? [{ key: 'account', label: 'Account', onPress: account }] : [])
    ]
    const row = items.find((item) => item.row && item.key === shown)
    // Where a page's own windows are on the bar, the lit word is the window that is open; the place itself is not news.
    const inMore = behind.some((item) => item.on) || (behind.some((item) => item.key === here) && !items.some((item) => item.on !== undefined))
    return createPortal(
        <div className="pbar" ref={box}>
            {shown === 'more' && (
                <nav className="pbar-more" aria-label="More">
                    {behind.map((item) => part(item, 'pbar-more-item'))}
                    {facts && <p className="pbar-facts">{facts}</p>}
                </nav>
            )}
            {row && <div className="pbar-row" role="group" aria-label={row.name || row.label}>{row.row}</div>}
            {!bare && <nav className="pbar-items" aria-label="Phone bar">
                {items.map((item) => (item.makesSpace ? <IfMayMakeSpace key={item.key}>{part(item, 'pbar-item')}</IfMayMakeSpace> : part(item, 'pbar-item')))}
                {behind.length > 0 && (
                    <button
                        type="button"
                        className={`pbar-item${shown === 'more' || inMore ? ' is-on' : ''}`}
                        data-word="more"
                        aria-expanded={shown === 'more'}
                        onClick={() => choose('more')}
                    >More</button>
                )}
                {inPhoneApp() && <a className="pbar-item" href={STRO_LINK}>di.stro</a>}
            </nav>}
        </div>,
        document.body
    )
}
