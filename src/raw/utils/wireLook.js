// A wire's state, read from its LINE wherever any part of it shows, so its
// status words may stay back where there is no room (round 7c of #1430,
// part 2; review #5, S1e). One look per state, in the palette's own tokens:
//   live                     solid, the wire's colour
//   starting                 the palette's notice tone (--di-warning), a short
//                            dash that moves along the wire; with motion reduced
//                            the dash stands still and the tone still says it
//                            (review #6 of #1430, S3)
//   failed                   the palette's alarm colour (--di-danger), dashed
//   saved · not running yet  the quiet dash, still
// A wire whose thing is unplugged or whose machine is not linked stays grey
// (its status is failed + gone), as before.
export const WIRE_DASH = '6 5'
export const WIRE_STARTING_DASH = '3 4'
export const WIRE_GONE_STROKE = '#55555c'
export const WIRE_ALARM_STROKE = 'var(--di-danger)'
export const WIRE_NOTICE_STROKE = 'var(--di-warning)'

/** @returns {{ look: 'plain'|'live'|'starting'|'failed'|'saved'|'gone', dash: string|undefined, stroke: string|null, moving: boolean }} */
export const wireLook = (status) => {
    if (!status) return { look: 'plain', dash: undefined, stroke: null, moving: false }
    if (status.gone) return { look: 'gone', dash: undefined, stroke: WIRE_GONE_STROKE, moving: false }
    if (status.state === 'live') return { look: 'live', dash: undefined, stroke: null, moving: false }
    if (status.state === 'starting') return { look: 'starting', dash: WIRE_STARTING_DASH, stroke: WIRE_NOTICE_STROKE, moving: true }
    if (status.state === 'failed') return { look: 'failed', dash: WIRE_DASH, stroke: WIRE_ALARM_STROKE, moving: false }
    return { look: 'saved', dash: WIRE_DASH, stroke: null, moving: false }
}
