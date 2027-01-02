import AccountButton from '../../components/AccountButton.jsx'
import useAuthSession from '../../hooks/useAuthSession.js'

// The account, as the last 28px square cell of Nodes' one bar — not a float
// over the canvas (audit B6, §3.3). Lazy-loaded by RawEditor: it pulls in MUI.
// `behindMore`: a phone has no cell for it. It is "Account" behind More there (components/accountDoor.js), and a di
// without accounts has none, as on every other page (AuthGate.jsx).
export default function BarAccount({ behindMore = false }) {
    const session = useAuthSession()
    if (session.loading || (behindMore && !session.requireAuth)) return null
    if (behindMore) return <AccountButton authState={session} onLogout={session.refresh} />
    return (
        <span className="raw-bar-account" data-testid="raw-bar-account">
            <AccountButton inline authState={session} onLogout={session.refresh} />
        </span>
    )
}
