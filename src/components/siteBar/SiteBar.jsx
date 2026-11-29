// The one top bar of di.iiii's public and account pages (new look, 2026-11-29, N8230):
// the wordmark goes home on the left, the account door is a WORD on the right
// ("Sign in", or the account's name once signed in), full width on the page's gutter.
// It is the front page's bar (.lp-sig-bar), made one component so every page shows
// the same thing in the same place. The Studio strip (SurfaceBar) stays for the tools.
//
// The old look keeps the old bar: in data-look="classic" this renders `classic`
// (each page passes the nav it had before), so ?look=classic brings it back exactly.
import { useEffect } from 'react'
import useAuthSession from '../../hooks/useAuthSession.js'
import { useLookPreference } from '../../styles/look.js'
import { SIGN_IN_SEGMENT } from '../../utils/spaceRouting.js'
import './siteBar.css'

// While a bar is up, the floating account square has a home in the bar, so the
// new look hides the floating one (siteBar.css); classic keeps it.
export const SITE_BAR_ATTR = 'data-site-bar'

export function siteBarAccount(session) {
    if (!session?.authenticated || session.type === 'guest') {
        return { label: 'Sign in', href: `/${SIGN_IN_SEGMENT}` }
    }
    return { label: session.label || 'Your spaces', href: '/spaces' }
}

export default function SiteBar({ classic = null, links = null, account = true, className = '' }) {
    const { look } = useLookPreference()
    const session = useAuthSession()
    const isNew = look !== 'classic'
    useEffect(() => {
        if (!isNew || typeof document === 'undefined') return undefined
        const root = document.documentElement
        root.setAttribute(SITE_BAR_ATTR, '')
        return () => root.removeAttribute(SITE_BAR_ATTR)
    }, [isNew])
    if (!isNew) return classic
    const door = siteBarAccount(session)
    return (
        <nav className={`di-site-bar${className ? ` ${className}` : ''}`} aria-label="di.iiii">
            <a href="/" className="di-site-mark">di<span className="di-site-dot">.</span>iiii</a>
            <div className="di-site-right">
                {links}
                {account && <a href={door.href} className="di-site-link di-site-account">{door.label}</a>}
            </div>
        </nav>
    )
}
