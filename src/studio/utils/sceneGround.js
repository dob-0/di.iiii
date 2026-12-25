// The studio's 3D ground on screen (new look, 2026-11-29). A project that never chose a
// background carries the schema's default navy (defaultWorldState.backgroundColor in projectSchema).
// In the new look that default is drawn black, like every other surface; a colour somebody
// chose is drawn as chosen, and the classic look keeps the navy. Only the drawing changes:
// the saved project keeps its value, so switching the look back shows the old ground at once.
import { defaultWorldState } from '../../shared/projectSchema.js'

export const NEW_LOOK_GROUND = '#000000'

export function screenGround(saved, look) {
    const colour = saved || defaultWorldState.backgroundColor
    if (look === 'classic') return colour
    return String(colour).toLowerCase() === String(defaultWorldState.backgroundColor).toLowerCase() ? NEW_LOOK_GROUND : colour
}
