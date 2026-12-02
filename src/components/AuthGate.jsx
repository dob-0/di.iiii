import { Box, Button, CircularProgress, Divider, Link, Stack, TextField, Typography } from '@mui/material'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DiThemeProvider } from '../styles/muiTheme.js'
import useAuthSession, { announceSessionChanged } from '../hooks/useAuthSession.js'
import useDocumentTitle from '../hooks/useDocumentTitle.js'
import useSpacePublicFlag from '../hooks/useSpacePublicFlag.js'
import { getApiAuthProviders, getOAuthUrl, hasServerApi, logoutApiSession } from '../services/apiClient.js'
import { redeemSpaceInvite } from '../services/serverSpaces.js'
import { appNavigate } from '../utils/appNavigate.js'
import { startOAuth } from '../utils/oauthNavigate.js'
import { carriedSandboxPath } from '../utils/carriedSandbox.js'
import { isSpaceInSessionScope } from '../utils/sessionScope.js'
import { buildAppSpacePath, buildFrontPagePath, buildWikiPath, isReservedAppSegment } from '../utils/spaceRouting.js'
import { buildSpacesPath } from '../studio/utils/studioRouting.js'
import { useLookPreference } from '../styles/look.js'
import SiteBar from './siteBar/SiteBar.jsx'
import { readSignInReturn } from '../utils/signInReturn.js'
import { telegramSignInUrl } from '../utils/telegramSignIn.js'
import PasswordSignIn from './PasswordSignIn.jsx'
import AccountButton from './AccountButton.jsx'
import { OUT_OF_SCOPE_EXPLAIN, OUT_OF_SCOPE_REDIRECT } from './authGateScope.js'
import LoadingScreen from './LoadingScreen.jsx'
import NotFoundExits, { BrandHomeLink } from './NotFoundExits.jsx'

const readInviteTokenFromUrl = () => {
    if (typeof window === 'undefined') return null
    try { return new URLSearchParams(window.location.search).get('invite') || null } catch { return null }
}

// A reset link lands on the site as `?auth=reset&token=…` — the server hands the
// browser the form rather than spending the token itself, so that a mail client
// which pre-fetches links cannot burn somebody's reset before they see it.
const readResetTokenFromUrl = () => {
    if (typeof window === 'undefined') return null
    try {
        const params = new URLSearchParams(window.location.search)
        return params.get('auth') === 'reset' ? (params.get('token') || null) : null
    } catch { return null }
}

// The one pair of OAuth buttons, shared by the sign-in card and the
// out-of-scope editor card — same handlers, same styling, one source.
const ProviderSignInButtons = ({ providers, refresh }) => {
    // Framed (a desk, an embed): the provider opens in a tab and this card keeps
    // asking the server until the session exists, then the gate opens by itself.
    const [waitingForTab, setWaitingForTab] = useState(false)
    useEffect(() => {
        if (!waitingForTab || typeof refresh !== 'function') return undefined
        const t = setInterval(() => { refresh() }, 3000)
        return () => clearInterval(t)
    }, [waitingForTab, refresh])
    const telegramUrl = telegramSignInUrl(providers)
    const hasOAuth = Boolean(providers?.github || providers?.google || telegramUrl)
    // `password !== false` rather than `password === true`: an older server does
    // not report the field at all, and the door it cannot describe is the one
    // this client has always been able to open.
    const hasPassword = providers?.password !== false
    // `providers` is null while the fetch is in flight. It used to be safe to
    // read it unguarded because the early return below caught null first — but
    // the password door renders even with no OAuth at all, so null now reaches
    // the JSX and every `providers.x` in it must survive it.
    if (!hasOAuth && !hasPassword) return null
    const start = (provider) => { if (startOAuth(getOAuthUrl(provider))) setWaitingForTab(true) }
    return (
        <>
            {hasPassword && (
                <>
                    {/* First, and not in the row of logos: a person who has no
                        Google account has nothing to read in a row of provider
                        buttons, and this is the door that asks them to belong
                        nowhere else first. */}
                    <PasswordSignIn onSignedIn={() => refresh?.()} resetToken={readResetTokenFromUrl()} canMail={providers?.mail !== false} />
                    {hasOAuth && (
                        <Typography variant="caption" sx={{ color: 'var(--ui-text-muted)', textAlign: 'center' }}>
                            or continue with an account you already have
                        </Typography>
                    )}
                </>
            )}
            {waitingForTab && (
                <Typography variant="body2" sx={{ color: 'var(--ui-text-secondary)' }}>
                    Signing in continues in the new tab. This view opens as soon as you are in.
                </Typography>
            )}
            {providers?.github && (
                <Button
                    fullWidth
                    variant="outlined"
                    onClick={() => start('github')}
                    sx={{
                        textTransform: 'none',
                        justifyContent: 'flex-start',
                        gap: 1,
                        borderColor: 'var(--ui-border)',
                        color: 'var(--ui-text-primary)',
                        '&:hover': { borderColor: 'var(--ui-accent)' }
                    }}
                >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" /></svg>
                    Continue with GitHub
                </Button>
            )}
            {providers?.google && (
                <Button
                    fullWidth
                    variant="outlined"
                    onClick={() => start('google')}
                    sx={{
                        textTransform: 'none',
                        justifyContent: 'flex-start',
                        gap: 1,
                        borderColor: 'var(--ui-border)',
                        color: 'var(--ui-text-primary)',
                        '&:hover': { borderColor: 'var(--ui-accent)' }
                    }}
                >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" /><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" /><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" /><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" /></svg>
                    Continue with Google
                </Button>
            )}
            {telegramUrl && (
                // A link, not a handler: the bot mints the single-use sign-in URL
                // and sends it into the chat, so this only has to open the bot.
                // The session lands in this tab when they tap it, which is what
                // the waiting poll above is already for.
                <Button
                    fullWidth
                    variant="outlined"
                    component="a"
                    href={telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setWaitingForTab(true)}
                    sx={{
                        textTransform: 'none',
                        justifyContent: 'flex-start',
                        gap: 1,
                        borderColor: 'var(--ui-border)',
                        color: 'var(--ui-text-primary)',
                        '&:hover': { borderColor: 'var(--ui-accent)' }
                    }}
                >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" /></svg>
                    Continue with Telegram
                </Button>
            )}
        </>
    )
}

// Two cards, one panel. The space exists but this session can't enter it →
// say so and offer the doors that DO open. The space never existed (a
// mistyped id, most commonly — the server 404s) → scope language about it
// would be nonsense; say nothing lives there, with the same doors. Neither
// card lists raw session ids: "Allowed: open, sandbox-guestfa58…" was a dead
// end wearing a stack trace. One component for both the auth-on out-of-scope
// branch and the local install's not-found branch, so the two can never
// drift apart in wording or doors; `sessionControls` is off on a local
// install, where there is nothing to sign in to.
//
// A reserved word (`spaces`, `projects`, …) can never itself be a space —
// each one already names a working address (RESERVED_APP_SEGMENTS) — so when
// `requiredSpaceId` IS one, the routing that landed here fell through the
// generic /{space}/{slug} parser with the reserved word read as the space.
// "Nothing lives at spaces" would then be telling a visitor the platform
// lied about its own front door, and hide the part that actually went
// missing: /spaces/nope names no address because "nope" isn't one, not
// because "spaces" isn't. `missingAddressFromUrl` reads the real bar for
// that case, the same direct way readInviteTokenFromUrl does a few lines up
// — nothing upstream resolves a reserved word's own tail any further than
// this.
//
// A visitor cannot sign into a space that never existed — no account would
// make "nope" exist — so the sign-in door only shows when the space is real
// and merely out of reach (`exists`), never on the not-found card.
const missingAddressFromUrl = (requiredSpaceId) => {
    if (typeof window === 'undefined' || !isReservedAppSegment(requiredSpaceId)) return requiredSpaceId
    try {
        const segments = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/')
        return segments[0]?.toLowerCase() === requiredSpaceId.toLowerCase() && segments[1]
            ? segments[1]
            : requiredSpaceId
    } catch {
        return requiredSpaceId
    }
}

// The frame every gate card sits in. It fills a fixed, full-viewport parent,
// so a card taller than the window used to be centred with align-items:center
// and clipped equally top and bottom with nothing to scroll — measured at
// 882x611, the access-restricted card (682px) lost 35px each side, logo and
// "Continue with Google" cut. The frame now scrolls, and the card centres with
// margin:auto, which is "safe" centring: it centres while it fits and pins to
// the top edge (scrollable) when it does not. The vertical padding keeps a
// scrolled card off the window edge; it is symmetric, so a card that fits
// lands exactly where it did before.
export const cardFrameSx = {
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    display: 'flex',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    py: 2,
    background: 'var(--ui-bg)'
}
export const cardSx = { m: 'auto' }

// An in-app link: a plain click moves inside the app; a modified click opens a tab.
const goTo = (path) => (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    appNavigate(path)
}

// Sign out from a door page (new look): the session ends, every listener is
// told, and the page redraws for a guest.
const signOutHere = async (refresh) => {
    try { await logoutApiSession() } catch { /* the refresh below shows the truth */ }
    announceSessionChanged()
    refresh?.()
}

const ClosedDoorCard = ({
    requiredSpaceId,
    exists,
    inviteToken,
    inviteStatus,
    authSession,
    providers,
    refresh,
    sessionControls = true
}) => {
    // Only the "nothing lives here" branch is a 404 — the other card is a real
    // space a session merely isn't scoped to, which is not the same thing and
    // must not say "Not found" over content that exists.
    // One answer for "private" and "missing" when there is a sign-in to offer
    // (P13, 2026-10-07): a different card for a space that exists confirmed to
    // any stranger that a private space of that name is there. Same title, same
    // words, same sign-in door for both; only a local install, which has no
    // sign-in and no private spaces to protect, keeps the plain not-found card.
    const uniform = sessionControls
    useDocumentTitle(uniform || !exists ? 'Not found — di.iiii' : null)
    const { look } = useLookPreference()
    // The new look (2026-11-29, finding public.md B missing 1): one sentence,
    // then the doors as a column on black under the shared bar. Classic keeps
    // the card below with all its buttons.
    //
    // Review-2 M3: the plain "one door" card is only for the TRUE not-found
    // case — a local install, where nothing can be private. Hosted (`uniform`),
    // the same words cover a private space that exists AND a missing one (P13:
    // the two must look alike to a stranger), so both keep every door classic
    // had: the inline sign-in (framed: it opens a tab and polls, as before),
    // sign out / switch account, Open Space, the private sandbox.
    if (look !== 'classic' && (uniform || !exists)) {
        const signedIn = Boolean(authSession.authenticated && authSession.type !== 'guest')
        return (
            <div className="di-door-page" data-testid="not-found-simple">
                <SiteBar />
                <div className="di-door-column">
                    <p className="di-door-line" data-testid="closed-door-uniform">
                        Nothing is open at &ldquo;{missingAddressFromUrl(requiredSpaceId)}&rdquo;.
                        {uniform ? ' It may not exist, or it may be private. Check the spelling, or sign in with an account that has access.' : ' There is no space with that address.'}
                    </p>
                    {inviteStatus === 'failed' && (
                        <p className="di-door-line">The invite link you followed is invalid or has expired — ask the owner for a fresh one.</p>
                    )}
                    {uniform ? (
                        <>
                            {signedIn && (
                                <p className="di-door-note" data-testid="closed-door-account">
                                    Signed in as {authSession.label || 'an account'}.{' '}
                                    <button type="button" className="di-door-word" onClick={() => signOutHere(refresh)}>Sign out</button>
                                    {' '}or sign in below with an account that has access.
                                </p>
                            )}
                            <div className="di-door-signin" data-testid="closed-door-signin">
                                <ProviderSignInButtons providers={providers} refresh={refresh} />
                            </div>
                            {(authSession.openSpaceId || authSession.sandboxSpaceId) && (
                                <nav className="di-door-links" aria-label="Your doors">
                                    {authSession.openSpaceId && (
                                        <a href={buildAppSpacePath(authSession.openSpaceId)} onClick={goTo(buildAppSpacePath(authSession.openSpaceId))}>Open Space</a>
                                    )}
                                    {authSession.sandboxSpaceId && (
                                        <a href={buildAppSpacePath(authSession.sandboxSpaceId)} onClick={goTo(buildAppSpacePath(authSession.sandboxSpaceId))}>Your private sandbox</a>
                                    )}
                                </nav>
                            )}
                        </>
                    ) : (
                        <a className="di-door-primary" href={buildFrontPagePath()} onClick={goTo(buildFrontPagePath())}>Go to the front page</a>
                    )}
                    <nav className="di-door-links" aria-label="Other ways">
                        {uniform && <a href={buildFrontPagePath()} onClick={goTo(buildFrontPagePath())}>front page</a>}
                        <a href={buildSpacesPath()} onClick={goTo(buildSpacesPath())}>spaces</a>
                        <a href={inviteToken ? `${buildWikiPath()}#joining-a-space` : buildWikiPath()}>help</a>
                    </nav>
                </div>
            </div>
        )
    }
    return (
    <Box sx={cardFrameSx}>
        <Stack spacing={2} sx={{ ...cardSx, width: '100%', maxWidth: 360, px: 3, py: 4, border: '1px solid var(--ui-border)', borderRadius: 2, background: 'var(--ui-surface)', alignItems: 'flex-start' }}>
            {/* The mark is a link to the front page (audit F071, 2026-10-28). */}
            <BrandHomeLink />
            {uniform ? (
                <Typography data-testid="closed-door-uniform" variant="body2" sx={{ color: 'var(--ui-text-muted)' }}>
                    Nothing is open at &ldquo;{missingAddressFromUrl(requiredSpaceId)}&rdquo; — it may not exist,
                    or it may be private. Check the spelling, or sign in with an account that has access.
                </Typography>
            ) : exists ? (
                <Typography variant="body2" sx={{ color: 'var(--ui-text-muted)' }}>
                    Access restricted — your session isn&apos;t scoped to &ldquo;{requiredSpaceId}&rdquo;.
                    Sign in with an account that has access, or step through one of your own doors.
                </Typography>
            ) : (
                <Typography variant="body2" sx={{ color: 'var(--ui-text-muted)' }}>
                    We could not find &ldquo;{missingAddressFromUrl(requiredSpaceId)}&rdquo;. There is no
                    space with that address. Check the spelling.
                </Typography>
            )}
            {inviteStatus === 'failed' && (
                <Typography variant="body2" sx={{ color: 'var(--ui-text-muted)' }}>
                    The invite link you followed is invalid or has expired — ask the owner for a fresh one.
                </Typography>
            )}
            {/* This card is where an invitee actually gets stuck — a
                guest session exists, so the sign-in card never
                shows. Give the browser-only path a door from here. */}
            {inviteToken && (
                <Typography variant="body2" sx={{ color: 'var(--ui-text-muted)' }}>
                    <Link href={`${buildWikiPath()}#joining-a-space`} sx={{ color: 'var(--ui-accent)' }}>
                        What a collaborator can do
                    </Link>
                    {' '}&mdash; how an invite works, and what to ask for.
                </Typography>
            )}
            {/* A wrong address always has a way out: the front page, the
                spaces, the help (audit F071, 2026-10-28). Not on the card for
                a real space this session is merely not scoped to. */}
            {(uniform || !exists) && <NotFoundExits />}
            {/* The doors this session can actually use — named, never
                the raw ids. */}
            {authSession.openSpaceId && (
                <Button
                    variant="outlined"
                    size="small"
                    onClick={() => appNavigate(buildAppSpacePath(authSession.openSpaceId))}
                    sx={{ textTransform: 'none', borderColor: 'var(--ui-border)', color: 'var(--ui-text-primary)' }}
                >
                    Open Space
                </Button>
            )}
            {authSession.sandboxSpaceId && (
                <Button
                    variant="outlined"
                    size="small"
                    onClick={() => appNavigate(buildAppSpacePath(authSession.sandboxSpaceId))}
                    sx={{ textTransform: 'none', borderColor: 'var(--ui-border)', color: 'var(--ui-text-primary)' }}
                >
                    Your private sandbox
                </Button>
            )}
            {sessionControls && <ProviderSignInButtons providers={providers} refresh={refresh} />}
            {sessionControls && <AccountButton authState={authSession} onLogout={refresh} />}
        </Stack>
    </Box>
    )
}

const stripInviteFromUrl = () => {
    try {
        const url = new URL(window.location.href)
        url.searchParams.delete('invite')
        window.history.replaceState(window.history.state, '', url.toString())
    } catch { /* cosmetic — the param only matters on first load */ }
}

function AuthGateInner({
    children,
    requiredSpaceId = null,
    showAccountButton = true,
    outOfScopeBehavior = OUT_OF_SCOPE_REDIRECT,
    // What the out-of-scope card says. The default is the editor's sentence,
    // which every existing caller keeps byte-for-byte — but the chat room is
    // behind this same gate and authors nothing, so telling somebody they may
    // "view but not edit" a page with no edit in it explains the wrong refusal.
    // Same shape as ChatPanelWindow's three strings: a prop with the exact
    // wording it has always had, overridden only where the words are wrong.
    outOfScopeMessage = null
}) {
    const authSession = useAuthSession()
    const { requireAuth, authenticated, loading, error, refresh, login } = authSession
    const [token, setToken] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [loginError, setLoginError] = useState(null)
    // null = still loading, so OAuth buttons don't pop in below an already-
    // rendered token form. Humans sign in with OAuth; the token is the
    // machine/admin path and stays behind a disclosure.
    const [providers, setProviders] = useState(null)
    const [showToken, setShowToken] = useState(false)
    // ?invite=… — owner-minted invite link. Redeemed once, against the session
    // that arrives with it (guest or registered), then stripped from the URL.
    const [inviteToken] = useState(readInviteTokenFromUrl)
    const [inviteStatus, setInviteStatus] = useState(inviteToken ? 'pending' : 'none')

    // Out-of-scope sessions get sent to the space's public live view instead of
    // a dead end — but only when the space is actually public (flag fails closed).
    // Scope is the server's rule, read the server's way — the cookie list plus
    // the open space and the session's own sandbox (see sessionScope.js).
    const outOfScope = Boolean(
        requiredSpaceId
        && authenticated
        && !isSpaceInSessionScope(authSession, requiredSpaceId)
    )
    // A local install (`di up`) has no scope to check, so the gate used to
    // wave every address through — and one that names no space (/make, a
    // typo) landed in a silent empty room with Enter VR/AR on it, where the
    // live site says "Nothing lives at …". Same lookup as the out-of-scope
    // path, same card. Only once the session has answered: while it loads,
    // requireAuth still reads false on every tier, and a hosted page must
    // not pay for a lookup it will never use.
    const localLookupId = (hasServerApi && !loading && !error && !requireAuth && requiredSpaceId) ? requiredSpaceId : null
    const { isPublic: liveIsPublic, exists: liveExists, loading: liveLoading } = useSpacePublicFlag(outOfScope ? requiredSpaceId : localLookupId)
    const invitePending = inviteStatus === 'pending'
    // Signed in from a guest sandbox page: the sandbox moved onto the account,
    // so the old address is gone — follow the work instead of saying so.
    const carriedTo = outOfScope && !liveLoading && !liveExists && typeof window !== 'undefined'
        ? carriedSandboxPath(authSession, requiredSpaceId, window.location)
        : null

    useEffect(() => {
        getApiAuthProviders()
            .then(setProviders)
            .catch(() => setProviders({ github: false, google: false }))
    }, [])

    useEffect(() => {
        if (!inviteToken || inviteStatus !== 'pending' || !authenticated) return
        if (!outOfScope) {
            // Already in scope — the invite has nothing to grant here.
            stripInviteFromUrl()
            setInviteStatus('none')
            return
        }
        let cancelled = false
        redeemSpaceInvite(inviteToken)
            .then(() => {
                if (cancelled) return
                stripInviteFromUrl()
                setInviteStatus('none')
                refresh()
            })
            .catch(() => {
                if (!cancelled) setInviteStatus('failed')
            })
        return () => { cancelled = true }
    }, [inviteToken, inviteStatus, authenticated, outOfScope, refresh])

    useEffect(() => {
        if (carriedTo) appNavigate(carriedTo, { replace: true })
    }, [carriedTo])

    const explainOutOfScope = outOfScope && liveIsPublic && !invitePending
        && outOfScopeBehavior === OUT_OF_SCOPE_EXPLAIN

    useEffect(() => {
        // An unredeemed invite wins over the public-view redirect: an invite to
        // a public space still grants scope (e.g. to edit), so let it resolve.
        if (outOfScope && liveIsPublic && !invitePending && !explainOutOfScope) {
            appNavigate(buildAppSpacePath(requiredSpaceId), { replace: true })
        }
    }, [outOfScope, liveIsPublic, requiredSpaceId, invitePending, explainOutOfScope])

    // The session resolving. Sat on a transparent background before, so it
    // inherited whatever was underneath and looked like a different app on
    // every surface — see LoadingScreen.jsx.
    if (loading) {
        return <LoadingScreen label="Loading" detail="Checking your session" />
    }

    // Error screen must come before the requireAuth check: when the backend is
    // unreachable, requireAuth stays false (default) and would otherwise let the
    // app render while every API call fails, producing a cascade of 100+ errors.
    if (error && hasServerApi) {
        return (
            // Black like the loading screen, because it is the same moment
            // seen from the other side — you were waiting, and now you are not.
            // Not wordless though: a spinner says "keep waiting", and this is
            // the state where waiting will never end. It has to say so, and it
            // has to offer the retry.
            <div className="loading-screen">
                <Stack spacing={2} sx={{ width: '100%', maxWidth: 360, px: 3, alignItems: 'flex-start' }}>
                    <Typography variant="h6" sx={{ color: 'var(--di-text)', fontWeight: 700, letterSpacing: '-0.02em' }}>
                        di<span style={{ color: 'var(--ui-accent)' }}>.</span>iiii
                    </Typography>
                    {/* One plain sentence and a next step. The raw error stays one
                        hover away (title) and in the console, not as the message. */}
                    <Typography variant="body2" role="alert" title={String(error)} sx={{ color: 'var(--di-text-muted)' }}>
                        We can&apos;t reach the server right now. Nothing is lost — check your connection, then try again.
                    </Typography>
                    <Button
                        variant="outlined"
                        size="small"
                        onClick={refresh}
                        sx={{
                            textTransform: 'none',
                            borderColor: 'var(--di-text-muted)',
                            color: 'var(--di-text)'
                        }}
                    >
                        Retry
                    </Button>
                </Stack>
            </div>
        )
    }

    if (!hasServerApi || !requireAuth) {
        if (localLookupId) {
            if (liveLoading) {
                return <LoadingScreen label="Loading" detail="Finding this space" />
            }
            if (!liveExists) {
                return (
                    <ClosedDoorCard
                        requiredSpaceId={requiredSpaceId}
                        exists={false}
                        inviteToken={inviteToken}
                        inviteStatus={inviteStatus}
                        authSession={authSession}
                        providers={providers}
                        refresh={refresh}
                        sessionControls={false}
                    />
                )
            }
        }
        return <>{children}</>
    }

    if (authenticated) {
        if (outOfScope) {
            // Editor lanes stop here and say why. The redirect below is right for
            // a visitor following a shared link, but on an editor it fires as a
            // replace() before anything paints — the surface simply becomes a
            // different page, and Back cannot undo it. Reuses the same panel as
            // the access-restricted case rather than introducing new chrome.
            if (explainOutOfScope) {
                return (
                    <Box sx={cardFrameSx}>
                        <Stack spacing={2} sx={{ ...cardSx, width: '100%', maxWidth: 360, px: 3, py: 4, border: '1px solid var(--ui-border)', borderRadius: 2, background: 'var(--ui-surface)', alignItems: 'flex-start' }}>
                            <Typography variant="h6" sx={{ color: 'var(--ui-text-primary)', fontWeight: 700, letterSpacing: '-0.02em' }}>
                                di<span style={{ color: 'var(--ui-accent)' }}>.</span>iiii
                            </Typography>
                            <Typography variant="body2" sx={{ color: 'var(--ui-text-muted)' }}>
                                {outOfScopeMessage || <>
                                    Sign in to open the editor for &ldquo;{requiredSpaceId}&rdquo;. Your current
                                    session can view this space, but not edit it.
                                </>}
                            </Typography>
                            <ProviderSignInButtons providers={providers} refresh={refresh} />
                            <Button
                                variant="outlined"
                                size="small"
                                onClick={() => appNavigate(buildAppSpacePath(requiredSpaceId))}
                                sx={{ textTransform: 'none', borderColor: 'var(--ui-border)', color: 'var(--ui-text-primary)' }}
                            >
                                Open the public view
                            </Button>
                            <AccountButton authState={authSession} onLogout={refresh} />
                        </Stack>
                    </Box>
                )
            }
            if (invitePending || liveLoading || liveIsPublic || carriedTo) {
                return <LoadingScreen label="Loading" detail="Checking access to this space" />
            }
            return (
                <ClosedDoorCard
                    requiredSpaceId={requiredSpaceId}
                    exists={liveExists}
                    inviteToken={inviteToken}
                    inviteStatus={inviteStatus}
                    authSession={authSession}
                    providers={providers}
                    refresh={refresh}
                />
            )
        }
        return (
            <>
                {children}
                {showAccountButton && <AccountButton authState={authSession} onLogout={refresh} />}
            </>
        )
    }

    const handleSubmit = async (e) => {
        e.preventDefault()
        if (!token.trim() || submitting) return
        setSubmitting(true)
        setLoginError(null)
        try {
            await login(token.trim())
        } catch (err) {
            setLoginError(err?.message || 'Invalid token')
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <Box sx={cardFrameSx}>
            <Stack
                component="form"
                onSubmit={handleSubmit}
                spacing={2}
                sx={{
                    ...cardSx,
                    width: '100%',
                    maxWidth: 360,
                    px: 3,
                    py: 4,
                    border: '1px solid var(--ui-border)',
                    borderRadius: 2,
                    background: 'var(--ui-surface)'
                }}
            >
                <Typography variant="h6" sx={{ color: 'var(--ui-text-primary)', fontWeight: 700, letterSpacing: '-0.02em' }}>
                    di<span style={{ color: 'var(--ui-accent)' }}>.</span>iiii
                </Typography>
                {/* An invite link lands here first, and the panel used to say
                    only "Sign in to continue" — nothing told the person that the
                    invite was still in hand and would be spent on whichever
                    account they picked. Say what is being accepted, and give the
                    browser-only path a door. */}
                <Typography variant="body2" sx={{ color: 'var(--ui-text-muted)' }}>
                    {inviteToken
                        ? <>You&rsquo;ve been invited to {requiredSpaceId ? <>&ldquo;{requiredSpaceId}&rdquo;</> : 'a space'}. Sign in to accept &mdash; the invite is granted to the account you choose.</>
                        : 'Sign in to continue.'}
                </Typography>
                {inviteToken && (
                    <Typography variant="body2" sx={{ color: 'var(--ui-text-muted)' }}>
                        First time here?{' '}
                        <Link href={`${buildWikiPath()}#joining-a-space`} sx={{ color: 'var(--ui-accent)' }}>
                            What a collaborator can do
                        </Link>
                        {' '}&mdash; nothing to install.
                    </Typography>
                )}
                {providers === null ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', py: 1 }}>
                        <CircularProgress size={18} sx={{ color: 'var(--ui-accent)' }} />
                    </Box>
                ) : null}
                <ProviderSignInButtons providers={providers} refresh={refresh} />
                {(showToken || (providers !== null && !providers.github && !providers.google)) ? (
                    <>
                        {(providers?.github || providers?.google) ? (
                            <Divider sx={{ borderColor: 'var(--ui-border)' }}>
                                <Typography variant="caption" sx={{ color: 'var(--ui-text-muted)' }}>access token</Typography>
                            </Divider>
                        ) : null}
                <TextField
                    type="password"
                    size="small"
                    placeholder="Access token"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    // eslint-disable-next-line jsx-a11y/no-autofocus
                    autoFocus
                    autoComplete="current-password"
                    disabled={submitting}
                    error={Boolean(loginError)}
                    helperText={loginError || ''}
                    inputProps={{ spellCheck: false, 'aria-label': 'Access token' }}
                />
                <Button
                    type="submit"
                    variant="contained"
                    disabled={!token.trim() || submitting}
                    sx={{
                        background: 'var(--ui-accent)',
                        color: 'var(--di-black)',
                        fontWeight: 700,
                        textTransform: 'none',
                        '&:hover': { background: 'var(--ui-accent-strong)' }
                    }}
                >
                    {submitting ? <CircularProgress size={18} sx={{ color: 'var(--di-black)' }} /> : 'Sign in'}
                </Button>
                    </>
                ) : (providers?.github || providers?.google) ? (
                    <Button
                        variant="text"
                        size="small"
                        onClick={() => setShowToken(true)}
                        sx={{ textTransform: 'none', color: 'var(--ui-text-muted)', alignSelf: 'flex-start', px: 0 }}
                    >
                        Use an access token instead
                    </Button>
                ) : null}
            </Stack>
        </Box>
    )
}

// `/login` — the address a person is SENT to, by a teammate or by the bot.
//
// It was never a route. It fell through to the space lookup, found no space
// called "login", and answered "Nothing lives at “login” — there is no space
// with that address" with the sign-in form underneath it. The form worked; the
// sentence above it told you that you were in the wrong place, which is the
// one thing a sign-in page must never say.
//
// Its own surface rather than a branch inside the gate, because nothing here is
// being gated: there is no space to be in scope for, and a person who is
// already signed in has simply arrived somewhere they do not need.
// After a sign-in on /login: back to where the person came from (a full load, so
// the page they asked for starts with the new session), else the front page.
const goIn = (returnTo) => {
    if (returnTo) window.location.assign(returnTo)
    else appNavigate('/')
}

function SignInSurfaceInner({ onSignedIn = null }) {
    const authSession = useAuthSession()
    const { refresh, loading, type } = authSession
    const [providers, setProviders] = useState(null)
    useDocumentTitle('Sign in — di.iiii')

    useEffect(() => {
        getApiAuthProviders()
            .then(setProviders)
            .catch(() => setProviders({ github: false, google: false }))
    }, [])

    const signedIn = authSession.authenticated && type !== 'guest'

    // Arriving already signed in and signing in HERE are different moments. The
    // first is somebody following a link they did not need, and a redirect would
    // yank them out of it; the second is a person who has just typed a password
    // and is owed the door, not a second button.
    //
    // Keyed on "a door on THIS page was used", not on watching the session flip:
    // the session resolves a beat after the first render, so watching it reads
    // every arrival as a fresh sign-in — measured, it redirected on load.
    // A door that sent the person here (a private space, the shared bar) said
    // where they stood (?next=); signing in returns them there (review-2 M3).
    const returnTo = useMemo(() => readSignInReturn(), [])
    const triedHere = useRef(false)
    const afterAttempt = useCallback(() => { triedHere.current = true; refresh?.() }, [refresh])
    // `/login` has nowhere of its own to stay, so a sign-in made here goes in. A page
    // that embeds this surface (`/device`) is already where the person wants to be:
    // it is told, and decides what to show next. Told once per sign-in.
    useEffect(() => {
        if (!loading && signedIn && triedHere.current) {
            triedHere.current = false
            if (onSignedIn) onSignedIn()
            else goIn(returnTo)
        }
    }, [loading, signedIn, onSignedIn, returnTo])

    if (loading) return <LoadingScreen label="Loading" detail="Checking your session" />

    return (
        <Box sx={cardFrameSx} className="di-door-frame">
            {/* The new look: the shared bar on top, the form a column on black
                under it (siteBar.css .di-door-*); classic keeps the card. */}
            {/* Signed in, the bar carries the name and Sign out (the floating
                account square is hidden under a bar); a guest gets no "Sign in"
                word on the sign-in page itself. */}
            <SiteBar account={signedIn} />
            <Stack spacing={2} className="di-door-card" sx={{ ...cardSx, width: '100%', maxWidth: 360, px: 3, py: 4, border: '1px solid var(--ui-border)', borderRadius: 2, background: 'var(--ui-surface)', alignItems: 'flex-start' }}>
                <Typography className="di-door-mark" variant="h6" sx={{ color: 'var(--ui-text-primary)', fontWeight: 700, letterSpacing: '-0.02em' }}>
                    di<span style={{ color: 'var(--ui-accent)' }}>.</span>iiii
                </Typography>
                {signedIn ? (
                    <>
                        <Typography variant="body2" sx={{ color: 'var(--ui-text-muted)' }}>
                            You are signed in as {authSession.label || 'yourself'}.
                        </Typography>
                        <Button
                            variant="outlined"
                            size="small"
                            className="di-signin-submit"
                            onClick={() => goIn(returnTo)}
                            sx={{ textTransform: 'none', borderColor: 'var(--ui-border)', color: 'var(--ui-text-primary)' }}
                        >
                            Go in
                        </Button>
                        <AccountButton authState={authSession} onLogout={refresh} />
                    </>
                ) : (
                    // The form titles itself "Sign in"; a sentence above saying
                    // the same thing is the third line in a row that does.
                    <ProviderSignInButtons providers={providers} refresh={afterAttempt} />
                )}
            </Stack>
        </Box>
    )
}

export function SignInSurface({ onSignedIn = null }) {
    return (
        <DiThemeProvider>
            <SignInSurfaceInner onSignedIn={onSignedIn} />
        </DiThemeProvider>
    )
}

// AuthGate is the outermost MUI-rendering wrapper on every gated surface (it
// also renders AccountButton), so the font theme goes here rather than in a
// root ThemeProvider — RootApp lazy-loads MUI on purpose and must not import
// it eagerly. Studio nests its own theme inside this one and still wins.
export default function AuthGate(props) {
    return (
        <DiThemeProvider>
            <AuthGateInner {...props} />
        </DiThemeProvider>
    )
}
