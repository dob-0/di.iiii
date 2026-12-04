import { useCallback, useMemo, useState } from 'react'
import { buildJamPublicPath } from '../project/routing/jamRouting.js'

// The make path's ways in, fastest first (owner N8367: "when i know and im artist i need to fast install and work").
// Install: the one line itself, ready to copy (the same lines as the wiki's di-cli-local article).
// Shared by the start walk and the spaces world; styled by start.css inside an element with class "sw".
export const INSTALL = {
    unix: { label: 'macOS · Linux', line: 'curl -fsSL https://diiii.xyz/get | sh' },
    windows: { label: 'Windows · PowerShell', line: 'irm https://diiii.xyz/get.ps1 | iex' }
}
const isWindows = () => /win/i.test(navigator.userAgentData?.platform || navigator.platform || '')

export default function MakePanel({ closeRef, onClose, onHome }) {
    const install = useMemo(() => (isWindows() ? INSTALL.windows : INSTALL.unix), [])
    const [copied, setCopied] = useState(false)
    const copy = useCallback(() => {
        navigator.clipboard?.writeText(install.line).then(() => setCopied(true), () => setCopied(false))
    }, [install])
    return (
        <div className="sw-over sw-index sw-make" role="dialog" aria-modal="true" aria-label="Make">
                            <div className="bar">
                                <button className="sw-word" onClick={onHome} aria-label="di.iiii, back to the start">di<i>.</i>iiii</button>
                                <button ref={closeRef} className="close sw-mono" onClick={onClose}>Close<span className="esc"> · Esc</span></button>
                            </div>
                            <div className="inner">
                                <div className="sw-mono k">Make</div>
                                <h2>start working</h2>
                                <ol>
                                    <li>
                                        <a href={buildJamPublicPath()}>
                                            <span className="sw-mono k">Now · no account</span>
                                            <b>Walk into the Open Space</b>
                                            <span className="line">Build right here in the browser. Anyone can.</span>
                                        </a>
                                    </li>
                                    <li className="install">
                                        <div className="pad">
                                            <span className="sw-mono k">On your machine · {install.label}</span>
                                            <b>Install di.iiii</b>
                                            <span className="line">One line. Your work lives on your disk and runs with no internet.</span>
                                            <span className="cmd"><code>{install.line}</code><button className="sw-mono" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></span>
                                            <a className="more sw-mono" href="/wiki#di-cli-local">Other systems · how it works →</a>
                                        </div>
                                    </li>
                                    <li>
                                        <a href="/spaces">
                                            <span className="sw-mono k">Signed in</span>
                                            <b>Your spaces</b>
                                            <span className="line">Pick up where you left off.</span>
                                        </a>
                                    </li>
                                </ol>
                            </div>
                        </div>
    )
}
