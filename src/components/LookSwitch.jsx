// "Look: New · Classic" — the one row that switches di.iiii's look on this device
// (src/styles/look.js). The new look is the default; Classic is the look as it was
// before 2026-11-29, kept as a mode (the owner's rule: a working thing is never wiped).
import { LOOKS, LOOK_LABEL, useLookPreference } from '../styles/look.js'

export default function LookSwitch() {
    const { look, setLook } = useLookPreference()
    return (
        <div className="look-switch" role="group" aria-label={LOOK_LABEL} data-testid="look-switch">
            <span className="look-switch-label">{LOOK_LABEL}</span>
            {LOOKS.map((option) => (
                <button
                    key={option.id}
                    type="button"
                    className={`toggle-button look-switch-option${look === option.id ? ' active' : ''}`}
                    aria-pressed={look === option.id}
                    onClick={() => setLook(option.id)}
                >
                    {option.label}
                </button>
            ))}
        </div>
    )
}
