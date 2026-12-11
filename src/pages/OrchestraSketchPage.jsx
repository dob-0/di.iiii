import MonitorOrchestra, { SAMPLE } from '../components/preferences/MonitorOrchestra.jsx'
import MonitorOrchestraLead from '../components/preferences/MonitorOrchestraLead.jsx'

// B6 sketch only (owner N9179): the Monitor's new Chats tab with sample chats, at /orchestra-sketch on the
// dev server. RootApp mounts it only when import.meta.env.DEV is true, so none of it ships in a build.
const TABS = ['Board', 'Chats', 'Map', 'Work', 'Parts', 'Versions', 'Tasks', 'Shared']

export default function OrchestraSketchPage() {
    return (
        <div className="preferences-page orch-sketch">
            <div className="monitor-page tab-chats">
                <div className="monitor-bar">
                    <div className="monitor-bar-tabs monitor-tabs" role="tablist" aria-label="Monitor views">
                        {TABS.map((t) => (
                            <button key={t} type="button" role="tab" aria-selected={t === 'Chats'} className={`monitor-tab${t === 'Chats' ? ' is-active' : ''}`}>{t}</button>
                        ))}
                    </div>
                </div>
                {new URLSearchParams(window.location.search).get('v') === '2' ? <MonitorOrchestraLead /> : <MonitorOrchestra data={SAMPLE} />}
            </div>
        </div>
    )
}
