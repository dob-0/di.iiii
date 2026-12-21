import './googleCard.css'

// SKETCH (owner N10982 "no only mail at all google", N10983): Google inside
// di as cards. One Google card per account; it wires into Mail, Drive and
// Docs cards and into the Calendar. This sketch only draws: the rows come
// from the node's values (seeded on a scratch server), nothing talks to
// Google yet. The build after his yes reads them through Google's own APIs.

const kindTag = (kind) => ({ pdf: 'PDF', sheet: 'Sheet', folder: 'Folder', doc: 'Doc', image: 'Image', video: 'Video' }[kind] || 'File')

function AccountBody({ values }) {
    const on = Boolean(values.signedIn)
    return (
        <div className="gg">
            <div className="gg-account">
                <span className="gg-dot" style={{ background: values.colour || 'var(--di-cyan)' }} />
                <span className="gg-email">{values.email || 'Google account'}</span>
            </div>
            {on ? (
                <>
                    <div className="gg-muted">Signed in · {values.since || 'today'}</div>
                    <ul className="gg-scopes">
                        {(values.parts || []).map((p) => <li key={p.name}><span className="gg-ok">✓</span>{p.name}<span className="gg-muted"> · {p.can}</span></li>)}
                    </ul>
                </>
            ) : (
                <>
                    <div className="gg-muted">Not signed in yet</div>
                    <button type="button" className="gg-btn is-add" tabIndex={-1}>Sign in, in your browser</button>
                    <div className="gg-muted gg-small">Once. Then Mail, Drive, Calendar and Docs of this account show here.</div>
                </>
            )}
        </div>
    )
}

function MailBody({ values }) {
    const accounts = values.accounts || []
    const rows = values.threads || []
    const open = rows.find((r) => r.open) || null
    return (
        <div className="gg">
            <div className="gg-bar">
                <span className="gg-search">Search both inboxes</span>
                <span className="gg-tabs"><b>Inbox</b> · Drafts · Sent</span>
            </div>
            <div className="gg-chips">
                <span className="gg-chip is-on">All</span>
                {accounts.map((a) => (
                    <span key={a.email} className={`gg-chip${a.signedIn ? '' : ' is-off'}`}>
                        <span className="gg-dot" style={{ background: a.colour }} />{a.email}{a.signedIn ? '' : ' · sign in'}
                    </span>
                ))}
            </div>
            <ul className="gg-rows">
                {rows.map((r) => (
                    <li key={r.id} className={`gg-row${r.unread ? ' is-unread' : ''}${r.open ? ' is-open' : ''}`}>
                        <span className="gg-bar-mark" style={{ background: r.colour }} />
                        <span className="gg-from">{r.from}</span>
                        <span className="gg-subject">{r.subject}</span>
                        <span className="gg-when">{r.when}</span>
                    </li>
                ))}
            </ul>
            {open ? (
                <div className="gg-open">
                    <div className="gg-open-head">{open.subject}</div>
                    <div className="gg-open-text">{open.snippet}</div>
                    <div className="gg-actions">
                        <button type="button" className="gg-btn" tabIndex={-1}>Reply as draft</button>
                        <button type="button" className="gg-btn" tabIndex={-1}>Attachment to a card</button>
                        <span className="gg-muted gg-small">Sending always asks you first.</span>
                    </div>
                </div>
            ) : null}
        </div>
    )
}

function FilesBody({ values, docs }) {
    const rows = values.files || []
    return (
        <div className="gg">
            <div className="gg-bar">
                <span className="gg-search">{docs ? 'Search docs' : 'Search Drive'}</span>
                <span className="gg-tabs">{docs ? <><b>Recent</b> · Shared</> : <><b>Recent</b> · Shared</>}</span>
            </div>
            <ul className="gg-rows">
                {rows.map((f) => (
                    <li key={f.id} className="gg-row">
                        <span className="gg-bar-mark" style={{ background: f.colour }} />
                        {docs ? null : <span className="gg-kind">{kindTag(f.kind)}</span>}
                        <span className="gg-subject">{f.name}</span>
                        <span className="gg-when">{f.when}</span>
                    </li>
                ))}
            </ul>
            <div className="gg-actions">
                {docs
                    ? <><button type="button" className="gg-btn" tabIndex={-1}>Open and write here</button><span className="gg-muted gg-small">Text flows out as a wire.</span></>
                    : <><button type="button" className="gg-btn" tabIndex={-1}>Bring into this space</button><span className="gg-muted gg-small">A file goes out on the wire to any card.</span></>}
            </div>
        </div>
    )
}

export default function GoogleCard({ node }) {
    const values = node?.values || {}
    if (node.typeId === 'google.account') return <AccountBody values={values} />
    if (node.typeId === 'google.mail') return <MailBody values={values} />
    if (node.typeId === 'google.drive') return <FilesBody values={values} />
    if (node.typeId === 'google.docs') return <FilesBody values={values} docs />
    return null
}
