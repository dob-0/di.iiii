// The one top bar of di.iiii's public and account pages (new look, 2026-11-29, N8230):
// the wordmark goes home on the left, the account door is a WORD on the right
// ("Sign in", or the account's name once signed in), full width on the page's gutter.
// It is the front page's bar (.lp-sig-bar), made one component so every page shows
// the same thing in the same place. The Studio strip (SurfaceBar) stays for the tools.
//
// The old look keeps the old bar: in data-look="classic" this renders `classic`
// (each page passes the nav it had before), so ?look=classic brings it back exactly.
import { useEffect } from 'react'
import useAuthSession, { announceSessionChanged } from '../../hooks/useAuthSession.js'
import { logoutApiSession } from '../../services/apiClient.js'
import { useLookPreference } from '../../styles/look.js'
import { isFramed } from '../../utils/oauthNavigate.js'
import { buildSignInHref, currentReturnPath } from '../../utils/signInReturn.js'
import './siteBar.css'

// While a bar is up, the floating account square has a home in the bar, so the
// new look hides the floating one (siteBar.css); classic keeps it.
export const SITE_BAR_ATTR = 'data-site-bar'

// Bars mounted at once (a page and the sign-in form inside it): the attribute
// stays while ANY of them is up, so the first to go does not bring the floating
// account square back over the others (review-2 S8).
let mountedBars = 0

// Signed out: "Sign in" carries where the person stands (?next=), so /login
// returns them here. Signed in: the account's name goes to their spaces, and a
// "Sign out" word sits beside it — the floating square is hidden while a bar is
// up, so the bar must carry the way out (review-2 S8).
export function siteBarAccount(session, returnTo = null) {
    if (!session?.authenticated || session.type === 'guest') {
        return { label: 'Sign in', href: buildSignInHref(returnTo), signedIn: false }
    }
    return { label: session.label || 'Your spaces', href: '/spaces', signedIn: true }
}

export default function SiteBar({ classic = null, links = null, meta = null, account = true, wrap = false, className = '' }) {
    const { look } = useLookPreference()
    const session = useAuthSession()
    const isNew = look !== 'classic'
    useEffect(() => {
        if (!isNew || typeof document === 'undefined') return undefined
        const root = document.documentElement
        mountedBars += 1
        root.setAttribute(SITE_BAR_ATTR, '')
        return () => {
            mountedBars = Math.max(0, mountedBars - 1)
            if (mountedBars === 0) root.removeAttribute(SITE_BAR_ATTR)
        }
    }, [isNew])
    if (!isNew) return classic
    const door = siteBarAccount(session, currentReturnPath())
    // Inside a desk or an embed, /login opens in a tab (a provider refuses to
    // load in a frame), the same as the inline sign-in does.
    const framed = !door.signedIn && isFramed()
    const signOut = async () => {
        try { await logoutApiSession() } catch { /* the refresh shows the truth */ }
        announceSessionChanged()
        session.refresh?.()
    }
    return (
        <nav className={`di-site-bar${wrap ? ' di-site-bar--wrap' : ''}${className ? ` ${className}` : ''}`} aria-label="di.iiii">
            {meta ? (
                <div className="di-site-left">
                    <a href="/" className="di-site-mark">di<span className="di-site-dot">.</span>iiii</a>
                    <span className="di-site-meta">{meta}</span>
                </div>
            ) : (
                <a href="/" className="di-site-mark">di<span className="di-site-dot">.</span>iiii</a>
            )}
            <div className="di-site-right">
                {links}
                {account && (
                    <a
                        href={door.href}
                        className="di-site-link di-site-account"
                        {...(framed ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                    >
                        {door.label}
                    </a>
                )}
                {account && door.signedIn && (
                    <button type="button" className="di-site-link di-site-signout" onClick={signOut}>Sign out</button>
                )}
            </div>
        </nav>
    )
}
