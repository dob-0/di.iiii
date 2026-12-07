/**
 * One rule for "not answering" (round 7h of #1430, review #8 S1).
 *
 * The sync light, a machine card and the bar's machine count used to decide it
 * apart: the light from the host's list of followers (silent past 20 s), the
 * card and the count from the page presence (gone past the hub's 30 s, then
 * written into the space). So for about 12 s the light said "MACHINE D NOT
 * ANSWERING" while Machine D's card said "joined 1 min ago" and the count still
 * held it. Now all three read the SAME answer (useSyncStatus: one poll and one
 * clock per space) through this one rule.
 *
 * The host hears a follower every ~3 s (machines/link.js), and a healthy one
 * stays under 30 s even when backing off; past NOT_ANSWERING_MS it is not
 * answering.
 */
export const NOT_ANSWERING_MS = 20_000

/** How long a machine last seen at `seenAt` has been silent, if past the rule; else null. */
export const silentFor = (seenAt, now) => {
    if (!Number.isFinite(seenAt) || !Number.isFinite(now)) return null
    const quiet = now - seenAt
    return quiet > NOT_ANSWERING_MS ? quiet : null
}

/**
 * The machines of a sync status that are not answering: Map machineId -> ms
 * silent, longest first. Empty when nothing is shared or everyone answers.
 */
export const notAnsweringMachines = (status, now) => {
    const followers = Array.isArray(status?.followers) ? status.followers : []
    const silent = []
    for (const one of followers) {
        const quiet = silentFor(one?.seenAt, now)
        if (quiet !== null && one?.machineId) silent.push([one.machineId, quiet])
    }
    return new Map(silent.sort((a, b) => b[1] - a[1]))
}
