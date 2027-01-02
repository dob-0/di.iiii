import { Avatar, Box, Button, CircularProgress, Divider, Popover, Stack, TextField, Tooltip, Typography } from '@mui/material'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
    connectAiKey,
    disconnectAiKey,
    getAiConnectionStatus,
    getApiAuthProviders,
    getOAuthUrl,
    logoutApiSession
} from '../services/apiClient.js'
import { useOfferAccount } from './accountDoor.js'
import usePhone from '../hooks/usePhone.js'
import { startOAuth } from '../utils/oauthNavigate.js'
import { telegramSignInUrl } from '../utils/telegramSignIn.js'

const GitHubIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0 }}>
        <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
)

const TelegramIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0 }}>
        <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
    </svg>
)

const GoogleIcon = () => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
)

// `inline`: a cell in a bar, not a float — in the flow, 28px, square (Nodes' one bar, audit §3.3).
export default function AccountButton({ authState, onLogout, inline = false }) {
    const [anchorEl, setAnchorEl] = useState(null)
    const onPhone = usePhone()
    const [providers, setProviders] = useState({ github: false, google: false })
    const [loggingOut, setLoggingOut] = useState(false)
    const fetchedRef = useRef(false)
    // AI connection: undefined=loading · null=none connected · object={label,last4}
    const [aiConnection, setAiConnection] = useState(undefined)
    const [aiKeyInput, setAiKeyInput] = useState('')
    const [aiBusy, setAiBusy] = useState(false)
    const [aiError, setAiError] = useState('')

    useEffect(() => {
        if (fetchedRef.current) return
        fetchedRef.current = true
        getApiAuthProviders().then(setProviders).catch(() => {})
    }, [])

    const isGuest = authState?.type === 'guest' || !authState?.subject?.startsWith?.('guest:')
        ? authState?.type === 'guest'
        : true
    const telegramUrl = telegramSignInUrl(providers)
    const hasOAuth = providers.github || providers.google || Boolean(telegramUrl)
    const displayName = authState?.label || 'Account'
    const initials = displayName.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()

    const handleOpen = (e) => setAnchorEl(e.currentTarget)
    const handleClose = () => setAnchorEl(null)
    const button = useRef(null)
    useOfferAccount(useCallback(() => setAnchorEl(button.current), []), !inline)

    useEffect(() => {
        if (!anchorEl || isGuest) return
        setAiConnection(undefined)
        setAiError('')
        getAiConnectionStatus('claude')
            .then((s) => setAiConnection(s.connected ? { label: s.label, last4: s.last4 } : null))
            .catch(() => setAiConnection(null))
    }, [anchorEl, isGuest])

    const handleConnectAi = async () => {
        const key = aiKeyInput.trim()
        if (!key) return
        setAiBusy(true); setAiError('')
        try {
            const res = await connectAiKey('claude', key)
            setAiConnection({ label: res.label, last4: res.last4 })
            setAiKeyInput('')
        } catch (e) {
            setAiError(e.message || 'Could not save key.')
        } finally {
            setAiBusy(false)
        }
    }

    const handleDisconnectAi = async () => {
        setAiBusy(true); setAiError('')
        try {
            await disconnectAiKey('claude')
            setAiConnection(null)
        } catch (e) {
            setAiError(e.message || 'Could not disconnect.')
        } finally {
            setAiBusy(false)
        }
    }

    const handleOAuth = (provider) => { startOAuth(getOAuthUrl(provider)) }

    const handleLogout = async () => {
        setLoggingOut(true)
        try {
            await logoutApiSession()
            onLogout?.()
        } finally {
            setLoggingOut(false)
            handleClose()
        }
    }

    return (
        <>
            <Box
                ref={button}
                className={`account-btn-wrapper${inline ? '' : ' account-btn-wrapper--floating'}`}
                onClick={handleOpen}
                sx={inline ? {
                    position: 'static',
                    display: 'flex',
                    cursor: 'pointer',
                    '--di-account-btn-size': 'var(--raw-cell, 28px)'
                } : {
                    position: 'fixed',
                    // --di-account-btn-bottom (base.css): pages read the same
                    // value to leave room for the button at their end.
                    bottom: 'var(--di-account-btn-bottom)',
                    right: '14px',
                    zIndex: 9999,
                    cursor: 'pointer'
                }}
            >
                {isGuest ? (
                    <Tooltip title="Sign in" placement="bottom-end">
                        <Button
                            size="small"
                            variant="outlined"
                            sx={{
                                minWidth: 0,
                                width: 'var(--di-account-btn-size)',
                                height: 'var(--di-account-btn-size)',
                                borderRadius: 0,
                                fontSize: 12,
                                fontWeight: 700,
                                p: 0,
                                borderColor: 'rgba(255,255,255,0.1)',
                                color: 'rgba(255,255,255,0.55)',
                                background: 'rgba(15,23,34,0.55)',
                                backdropFilter: 'blur(6px)',
                                '&:hover': { borderColor: 'rgba(255,255,255,0.35)', color: '#fff', background: 'rgba(15,23,34,0.82)' }
                            }}
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                                <path d="M10 17l5-5-5-5" />
                                <path d="M15 12H3" />
                            </svg>
                        </Button>
                    </Tooltip>
                ) : (
                    <Avatar
                        src={authState?.avatarUrl || undefined}
                        sx={{
                            width: 'var(--di-account-btn-size)',
                            height: 'var(--di-account-btn-size)',
                            fontSize: 11,
                            fontWeight: 700,
                            borderRadius: 0,
                            background: 'rgba(15,23,34,0.55)',
                            color: 'rgba(255,255,255,0.75)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            backdropFilter: 'blur(6px)',
                            cursor: 'pointer',
                            '&:hover': { borderColor: 'rgba(255,255,255,0.35)', background: 'rgba(15,23,34,0.82)' }
                        }}
                    >
                        {initials}
                    </Avatar>
                )}
            </Box>

            <Popover
                open={Boolean(anchorEl)}
                anchorEl={anchorEl}
                onClose={handleClose}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                // On a phone the button stands on the bar (phoneBar.css): what it opens goes up from there.
                transformOrigin={{ vertical: onPhone ? 'bottom' : 'top', horizontal: 'right' }}
                PaperProps={{
                    sx: {
                        mt: 0.5,
                        minWidth: 220,
                        background: 'var(--ui-surface)',
                        border: '1px solid var(--ui-border)',
                        borderRadius: 0,
                        boxShadow: '0 8px 24px rgba(0,0,0,0.4)'
                    }
                }}
            >
                <Stack spacing={0}>
                    {isGuest ? (
                        <Box sx={{ px: 2, py: 1.5 }}>
                            <Typography variant="body2" sx={{ color: 'var(--ui-text-primary)', fontWeight: 600 }}>
                                Guest session
                            </Typography>
                            <Typography variant="caption" sx={{ color: 'var(--ui-text-muted)', display: 'block', mb: 1.5 }}>
                                Temporary — sign in to save your work and keep your spaces
                            </Typography>
                            {hasOAuth ? (
                                <Stack spacing={1}>
                                    {providers.github && (
                                        <Button
                                            fullWidth
                                            size="small"
                                            variant="outlined"
                                            startIcon={<GitHubIcon />}
                                            onClick={() => handleOAuth('github')}
                                            sx={{
                                                textTransform: 'none',
                                                justifyContent: 'flex-start',
                                                borderColor: 'var(--ui-border)',
                                                color: 'var(--ui-text-primary)',
                                                '&:hover': { borderColor: 'var(--ui-accent)' }
                                            }}
                                        >
                                            Continue with GitHub
                                        </Button>
                                    )}
                                    {providers.google && (
                                        <Button
                                            fullWidth
                                            size="small"
                                            variant="outlined"
                                            startIcon={<GoogleIcon />}
                                            onClick={() => handleOAuth('google')}
                                            sx={{
                                                textTransform: 'none',
                                                justifyContent: 'flex-start',
                                                borderColor: 'var(--ui-border)',
                                                color: 'var(--ui-text-primary)',
                                                '&:hover': { borderColor: 'var(--ui-accent)' }
                                            }}
                                        >
                                            Continue with Google
                                        </Button>
                                    )}
                                    {telegramUrl && (
                                        <Button
                                            fullWidth
                                            size="small"
                                            variant="outlined"
                                            component="a"
                                            href={telegramUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            startIcon={<TelegramIcon />}
                                            sx={{
                                                textTransform: 'none',
                                                justifyContent: 'flex-start',
                                                borderColor: 'var(--ui-border)',
                                                color: 'var(--ui-text-primary)',
                                                '&:hover': { borderColor: 'var(--ui-accent)' }
                                            }}
                                        >
                                            Continue with Telegram
                                        </Button>
                                    )}
                                </Stack>
                            ) : (
                                <Typography variant="caption" sx={{ color: 'var(--ui-text-muted)' }}>
                                    No sign-in providers configured.
                                </Typography>
                            )}
                        </Box>
                    ) : (
                        <>
                            <Box sx={{ px: 2, py: 1.5 }}>
                                <Typography variant="body2" sx={{ color: 'var(--ui-text-primary)', fontWeight: 600 }}>
                                    {displayName}
                                </Typography>
                                {authState?.subject && (
                                    <Typography variant="caption" sx={{ color: 'var(--ui-text-muted)' }}>
                                        {authState.role}
                                    </Typography>
                                )}
                            </Box>
                            <Divider sx={{ borderColor: 'var(--ui-border)' }} />
                            <Box sx={{ px: 2, py: 1.5 }}>
                                <Typography variant="caption" sx={{ color: 'var(--ui-text-muted)', display: 'block', mb: 1 }}>
                                    Claude API key
                                </Typography>
                                {aiConnection === undefined && (
                                    <Typography variant="caption" sx={{ color: 'var(--ui-text-muted)' }}>Loading…</Typography>
                                )}
                                {aiConnection === null && (
                                    <Stack spacing={1}>
                                        <TextField
                                            size="small"
                                            type="password"
                                            placeholder="sk-ant-…"
                                            value={aiKeyInput}
                                            onChange={(e) => setAiKeyInput(e.target.value)}
                                            disabled={aiBusy}
                                            sx={{
                                                '& .MuiInputBase-input': { color: 'var(--ui-text-primary)', fontSize: 13 },
                                                '& .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--ui-border)' }
                                            }}
                                        />
                                        <Button
                                            fullWidth
                                            size="small"
                                            variant="outlined"
                                            onClick={handleConnectAi}
                                            disabled={aiBusy || !aiKeyInput.trim()}
                                            sx={{ textTransform: 'none', borderColor: 'var(--ui-border)', color: 'var(--ui-text-primary)' }}
                                        >
                                            {aiBusy ? <CircularProgress size={14} /> : 'Connect'}
                                        </Button>
                                    </Stack>
                                )}
                                {aiConnection && (
                                    <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                                        <Typography variant="caption" sx={{ color: 'var(--ui-text-primary)' }}>
                                            Connected — ····{aiConnection.last4}
                                        </Typography>
                                        <Button
                                            size="small"
                                            onClick={handleDisconnectAi}
                                            disabled={aiBusy}
                                            sx={{ textTransform: 'none', color: 'var(--ui-text-muted)', minWidth: 0 }}
                                        >
                                            Disconnect
                                        </Button>
                                    </Stack>
                                )}
                                {aiError && (
                                    <Typography variant="caption" sx={{ color: '#e57373', display: 'block', mt: 0.5 }}>
                                        {aiError}
                                    </Typography>
                                )}
                            </Box>
                            <Divider sx={{ borderColor: 'var(--ui-border)' }} />
                            <Box sx={{ px: 1, py: 1 }}>
                                <Button
                                    fullWidth
                                    size="small"
                                    onClick={handleLogout}
                                    disabled={loggingOut}
                                    sx={{
                                        textTransform: 'none',
                                        justifyContent: 'flex-start',
                                        color: 'var(--ui-text-muted)',
                                        '&:hover': { color: 'var(--ui-text-primary)' }
                                    }}
                                >
                                    {loggingOut ? <CircularProgress size={14} /> : 'Sign out'}
                                </Button>
                            </Box>
                        </>
                    )}
                </Stack>
            </Popover>
        </>
    )
}
