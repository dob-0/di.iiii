// Every file of a space, one row per NAME, newest version on top.
//
// A space keeps content-addressed bytes (sha256): a save never overwrites, it adds a
// new asset with the same name. Which of those is the file "now", and in what order
// the older ones came, is the file record serverXR keeps (GET /api/spaces/:id/files,
// serverXR/src/fileRecord.js). A name the record has never seen (uploaded before the
// record existed, or never saved from here) is the same rule the server seeds a
// record with: every asset of that name, newest upload first.
import { kindOf } from './fileKinds.js'

const byNewest = (a, b) => (b.createdAt || 0) - (a.createdAt || 0)

// assets: GET /assets rows. record: { files: [{ name, versions: [{ assetId, savedAt, size }] }] }
export function buildFileList(assets = [], record = null) {
    const byId = new Map(assets.map((asset) => [asset.id, asset]))
    const claimed = new Set()
    const files = []

    for (const entry of record?.files || []) {
        const versions = (entry.versions || [])
            .map((version) => {
                const asset = byId.get(version.assetId)
                if (!asset) return null
                return { ...version, asset, size: asset.size ?? version.size ?? 0, savedAt: version.savedAt || asset.createdAt || 0 }
            })
            .filter(Boolean)
        if (!versions.length) continue
        // an upload under this name stored after the record's newest version (Studio's
        // Assets, say) is the newest; a save refused with a 409 is not (its id is in
        // `refused`). serverXR answers the same (fileRecord.js newerUploads).
        const known = new Set([...versions.map((v) => v.assetId), ...(entry.refused || [])])
        const newer = assets
            .filter((asset) => (asset.name || asset.id) === entry.name && !known.has(asset.id) && (asset.createdAt || 0) > versions[0].savedAt)
            .sort(byNewest)
            .map((asset) => ({ assetId: asset.id, asset, size: asset.size || 0, savedAt: asset.createdAt || 0 }))
        const all = [...newer, ...versions]
        all.forEach((v) => claimed.add(v.assetId))
        for (const id of entry.refused || []) claimed.add(id)
        files.push(fileRow(entry.name, all))
    }

    const recorded = new Set(files.map((f) => f.name))
    const groups = new Map()
    for (const asset of assets) {
        if (claimed.has(asset.id)) continue
        const name = asset.name || asset.id
        if (recorded.has(name)) continue
        if (!groups.has(name)) groups.set(name, [])
        groups.get(name).push(asset)
    }
    for (const [name, group] of groups) {
        const versions = group.sort(byNewest).map((asset) => ({ assetId: asset.id, asset, size: asset.size || 0, savedAt: asset.createdAt || 0 }))
        files.push(fileRow(name, versions))
    }
    return files
}

function fileRow(name, versions) {
    const current = versions[0]
    const kind = kindOf({ name, mimeType: current.asset.mimeType })
    return {
        name,
        kind: kind.key,
        asset: current.asset,
        assetId: current.assetId,
        size: current.size,
        savedAt: current.savedAt,
        versions
    }
}

export function countByKind(files) {
    const counts = {}
    for (const file of files) counts[file.kind] = (counts[file.kind] || 0) + 1
    return counts
}

export const SORTS = {
    newest: { label: 'Newest first', compare: (a, b) => (b.savedAt || 0) - (a.savedAt || 0) || a.name.localeCompare(b.name) },
    oldest: { label: 'Oldest first', compare: (a, b) => (a.savedAt || 0) - (b.savedAt || 0) || a.name.localeCompare(b.name) },
    name: { label: 'Name A–Z', compare: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) },
    largest: { label: 'Largest first', compare: (a, b) => (b.size || 0) - (a.size || 0) || a.name.localeCompare(b.name) },
    smallest: { label: 'Smallest first', compare: (a, b) => (a.size || 0) - (b.size || 0) || a.name.localeCompare(b.name) }
}

// kind: a kind key or 'all'; query: words that must all be in the name (any case).
export function filterFiles(files, { kind = 'all', query = '', sort = 'newest' } = {}) {
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean)
    const compare = (SORTS[sort] || SORTS.newest).compare
    return files
        .filter((file) => kind === 'all' || file.kind === kind)
        .filter((file) => {
            if (!words.length) return true
            const name = file.name.toLowerCase()
            return words.every((word) => name.includes(word))
        })
        .sort(compare)
}

export const formatSize = (bytes) => {
    const value = Number(bytes || 0)
    if (value < 1024) return `${value} B`
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10 * 1024 ? 1 : 0)} KB`
    if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
    return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

// "6 Dec 2026, 14:03" in the person's own language and time zone.
// One fixed form, local time, sortable and never wrapped: 2026-12-06 21:34.
export const formatWhen = (ms) => {
    if (!ms) return ''
    const d = new Date(ms)
    if (Number.isNaN(d.getTime())) return ''
    const two = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}
