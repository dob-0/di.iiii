import MonitorModels, { SAMPLE } from '../components/preferences/MonitorModels.jsx'

// B6 sketch only (owner N9316): the Monitor's new Models tab with the measured numbers of 12-14, at /models-sketch on the
// dev server. RootApp mounts it only when import.meta.env.DEV is true, so none of it ships in a build.
const TABS = ['Board', 'Chats', 'Models', 'Map', 'Work', 'Parts', 'Versions', 'Tasks', 'Shared']

export default function ModelsSketchPage() {
    return (
        <div className="preferences-page models-sketch">
            <div className="monitor-page tab-models">
                <header className="monitor-bar">
                    <div className="monitor-bar-title"><h2>Monitor</h2></div>
                    <div className="monitor-bar-tabs monitor-tabs" role="tablist" aria-label="Monitor views">
                        {TABS.map((t) => (
                            <button key={t} type="button" role="tab" aria-selected={t === 'Models'} className={`monitor-tab${t === 'Models' ? ' is-active' : ''}`}>{t}</button>
                        ))}
                    </div>
                </header>
                <MonitorModels data={SAMPLE} />
            </div>
        </div>
    )
}
