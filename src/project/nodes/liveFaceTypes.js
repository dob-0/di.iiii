import { LIGHT_ENGINE_TYPES } from './light.engine/types.js'
// Cards that paint themselves live. Pure (cardGeometry reads it to grow the card).
export const MIDI_FACE_TYPES = new Set(['device.midi.in', 'device.midi.control'])
export const LIVE_FACE_TYPES = new Set([...LIGHT_ENGINE_TYPES, ...MIDI_FACE_TYPES])
