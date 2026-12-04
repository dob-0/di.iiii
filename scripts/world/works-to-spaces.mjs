#!/usr/bin/env node
// A story and a space are one thing (owner N8370-N8372, 12-04): each work of the start walk becomes its own
// space on di.iiii, holding its pages (the photos) and its words; the walk then walks the spaces.
//
// For every work in src/world/startWorks.json:
//   - a work that already has a space (EXISTING below) is only linked; that space is not changed.
//   - any other work gets a space (label = the work's title, blurb = its line, public), a project `story`
//     in it with the work's pages (assets copied from the home room's project, same ids where the server
//     keeps them), the project published, the first page as the space's picture.
// Writes the map work -> space to --out (src/world/storySpaces.json): what the walk reads.
// Nothing is deleted. Dry run unless --apply; --apply writes a backup listing every space it made, and
// --undo BACKUP sends those spaces to the trash (restorable from the Trash).
//   node scripts/world/works-to-spaces.mjs --api URL [--out FILE] [--apply] [--backup FILE] [--pages DIR]
// --pages DIR: sharper page pictures to cut the photos from, DIR/<page number>.png (scripts/world/deck-pages.sh
// renders them from the original deck at the photos' own sharpness); a page without one is cut from its copy.
// Photos listed in src/world/photoFilter.json (unfit: a screenshot, a near-empty strip, a blur) are left out.
// A re-run replaces a space's photos and picture and deletes the ones it made before (files only it wrote).
//   node scripts/world/works-to-spaces.mjs --api URL --undo BACKUP.json [--apply]
// --open SPACE,SPACE: a work whose space already exists is only linked, unless its space is named here (owner
// N8385, 12-04: Cascade Club, hosq and Hayfilm public, standing in the world like the others). Then that space
// is made public, gets its photos as a story project beside its own projects (<space>-story) and a picture if
// it has none, and a line if it has none. Its own projects and its published one are not touched; the backup
// keeps what it was, so --undo puts it back.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { userAgent, saveDocument } from '../space/pages-lib.mjs'

// Works whose space exists already (checked 12-04 against the spaces lists): title -> space id. Yokozo is taronx on
// diiii.xyz (its domain is yokozo.xyz); where that space is missing (a local di) the work gets its own space.
export const EXISTING = { 'Cascade club': 'cascade', 'hosq.co': 'hosq', 'hayfilm cluster': 'hayfilm', recordAR: 'platform-recordar', Yokozo: 'taronx' }
export const HOME = 'main'

export const slugOf = (title) => String(title).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

const pageNumber = (name) => { const m = String(name || '').match(/\d+/); return m ? Number(m[0]) : Number.POSITIVE_INFINITY }

// The home room's pages in walk order (the same order as src/world/worldData.js), grouped into the works.
export function groupWorks(doc, list) {
    const assets = new Map((doc.assets || []).map((a) => [a.id, a]))
    const pages = (doc.entities || [])
        .map((entity, docIndex) => ({ entity, docIndex }))
        .filter(({ entity }) => entity?.type === 'image' && assets.has(entity.components?.media?.assetId))
        .map(({ entity, docIndex }) => ({ entity, asset: assets.get(entity.components.media.assetId), docIndex }))
        .sort((a, b) => (pageNumber(a.asset.name) - pageNumber(b.asset.name)) || (a.docIndex - b.docIndex))
    const starts = new Map(list.map((work) => [work.page, work]))
    const works = []
    for (const page of pages) {
        const start = starts.get(page.asset.id)
        if (start) works.push({ ...start, space: EXISTING[start.title] || slugOf(start.title), existing: Boolean(EXISTING[start.title]), pages: [] })
        works[works.length - 1]?.pages.push(page)
    }
    return works
}

// The story project's document: the work's photos (cut from its pages, as the walk shows them) standing in one row,
// its name above them; the whole pages stay in the project's files (the walk's copies), not in the room.
// photos: [{ id, name, mimeType, ratio }] already in the project. An image is drawn lying down, 3 high; a quarter turn stands it up.
export const H = 3
export const GAP = 0.6
export function storyDocument(base, work, projectId, photos) {
    const widths = photos.map((p) => H * p.ratio)
    const total = widths.reduce((t, w) => t + w, 0) + GAP * Math.max(0, photos.length - 1)
    let x = -total / 2
    const entities = photos.map((photo, i) => {
        const at = x + widths[i] / 2
        x += widths[i] + GAP
        return {
            id: `story-${i + 1}`, type: 'image', name: photo.name, parentId: null, createdBy: null,
            components: {
                transform: { position: [at, H / 2 + 0.1, 0], rotation: [Math.PI / 2, 0, 0], scale: [1, 1, 1] },
                appearance: { color: '#ffffff', opacity: 1 },
                media: { assetId: photo.id, fit: 'contain', autoplay: false, loop: true, muted: false, distance: 8, volume: 0.8 }
            }
        }
    })
    entities.push({
        id: 'story-name', type: 'text', name: work.title, parentId: null, createdBy: null,
        components: {
            transform: { position: [-total / 2, H + 0.7, 0], rotation: [Math.PI / 2, 0, 0], scale: [1, 1, 1] },
            appearance: { color: '#ffffff', opacity: 1 },
            text: { value: work.title, variant: '3d', billboard: false, fontFamily: 'Inter, sans-serif', fontWeight: '700', fontStyle: 'normal', align: 'left', fontSize3D: 0.6, depth3D: 0.04, font3D: 'helvetiker_bold', bevelEnabled3D: false, reveal: { mode: 'none' } },
            animation: { mode: 'static', speed: 1, amplitude: 1 }
        }
    })
    const assets = photos.map(({ id, name, mimeType }) => ({ id, name, mimeType, url: `/api/projects/${projectId}/assets/${id}` }))
    return { ...base, entities, assets, projectMeta: { ...(base.projectMeta || {}), title: work.title } }
}

// The photos of one page, cut by its boxes ([x0, y0, x1, y1] in parts of the page); no boxes = the whole page.
// The longest side a photo keeps; more is weight, not sight, at any screen the world is drawn on.
export const LONGEST = 2400

export async function cutPhotos(buffer, boxes) {
    const { width, height } = await sharp(buffer).metadata()
    const list = boxes && boxes.length ? boxes : [[0, 0, 1, 1]]
    return Promise.all(list.map(async ([x0, y0, x1, y1]) => {
        const left = Math.round(x0 * width), top = Math.round(y0 * height)
        const w = Math.max(1, Math.round((x1 - x0) * width)), h = Math.max(1, Math.round((y1 - y0) * height))
        const fit = { width: LONGEST, height: LONGEST, fit: 'inside', withoutEnlargement: true }
        // a cut that caught a plain band of the slide (a black bar, a white rule) loses it: trim edges of one colour, but only
        // while the photo keeps at least 70 % of itself (a dark night shot is not cropped away)
        let cut = await sharp(buffer).extract({ left, top, width: w, height: h }).png().toBuffer()
        try {
            const t = await sharp(cut).trim({ threshold: 24 }).png().toBuffer({ resolveWithObject: true })
            if (t.info.width * t.info.height >= 0.7 * w * h && t.info.width < w + 1) cut = t.data
        } catch { /* nothing to trim */ }
        const meta = await sharp(cut).metadata()
        // stats() reads the input's channels (greyscale() does not apply to it): light is the luma of the R, G, B means
        const { channels: c } = await sharp(cut).stats()
        const light = c.length >= 3 ? 0.299 * c[0].mean + 0.587 * c[1].mean + 0.114 * c[2].mean : c[0].mean
        return { data: await sharp(cut).resize(fit).webp({ quality: 88 }).toBuffer(), ratio: meta.width / meta.height, side: Math.max(meta.width, meta.height), light, hash: await photoHash(cut) }
    }))
}

// A photo that does not suit a space (owner N8373 "filter not suite ones"; fresh review 12-04 found slivers, near-black frames,
// the same photo twice): the reason it is left out, or null. Rules, so the next deck is filtered the same way.
export const SLIVER = 3.5
export const DARK = 14
export function unfit(part) {
    if (part.ratio > SLIVER || part.ratio < 1 / SLIVER) return `a sliver (${part.ratio >= 1 ? part.ratio.toFixed(1) : (1 / part.ratio).toFixed(1)}:1)`
    if (part.light < DARK) return 'almost black'
    return null
}

// A 64-bit difference hash and its mirror: two cuts of the same photo (or one flipped) differ in a few bits only.
export async function photoHash(buffer) {
    const px = await sharp(buffer).greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer()
    let plain = 0n, mirror = 0n
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        plain = (plain << 1n) | (px[y * 9 + x] < px[y * 9 + x + 1] ? 1n : 0n)
        mirror = (mirror << 1n) | (px[y * 9 + 8 - x] < px[y * 9 + 7 - x] ? 1n : 0n)
    }
    return { plain, mirror }
}
const bits = (n) => { let c = 0; while (n) { c += Number(n & 1n); n >>= 1n } return c }
export const SAME = 6
export const samePhoto = (a, b) => Math.min(bits(a.plain ^ b.plain), bits(a.plain ^ b.mirror)) <= SAME

async function main() {
    const args = process.argv.slice(2)
    const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined }
    const apply = args.includes('--apply')
    const api = (flag('--api') || '').replace(/\/$/, '')
    if (!api) { console.error('--api URL is required (e.g. http://diiii.localhost/serverXR)'); process.exit(2) }
    const here = (p) => fileURLToPath(new URL(p, import.meta.url))
    const auth = process.env.DI_TOKEN ? { authorization: `Bearer ${process.env.DI_TOKEN}` } : {}
    const ua = { 'user-agent': userAgent('di-works-to-spaces') }
    const say = (what) => console.log(`${apply ? 'do ' : 'would'} ${what}`)
    async function call(method, route, body) {
        const res = await fetch(api + route, { method, headers: { ...ua, ...auth, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
        const text = await res.text()
        let data; try { data = JSON.parse(text) } catch { throw new Error(`${method} ${route}: ${res.status}, not JSON: ${text.slice(0, 120)}`) }
        if (!res.ok) throw Object.assign(new Error(`${method} ${route}: ${res.status} ${data.error || text.slice(0, 120)}`), { status: res.status })
        return data
    }

    const undo = flag('--undo')
    if (undo) {
        const { made = [], opened = [] } = JSON.parse(readFileSync(undo, 'utf8'))
        for (const space of made) { say(`send space ${space} to the trash`); if (apply) await call('DELETE', `/api/spaces/${space}`) }
        for (const { space, was } of opened) { say(`put space ${space} back as it was (${was.isPublic ? 'public' : 'private'})`); if (apply) await call('PATCH', `/api/spaces/${space}`, was) }
        return
    }

    const list = JSON.parse(readFileSync(here('../../src/world/startWorks.json'), 'utf8')).works
    const cuts = JSON.parse(readFileSync(here('../../src/world/pageCuts.json'), 'utf8'))
    const hidden = new Set(JSON.parse(readFileSync(here('../../src/world/photoFilter.json'), 'utf8')).hidden.map((h) => `${h.page}-${h.photo}`))
    const left = []   // photos the rules left out: shown at the end, so a person can look at what was dropped
    const pagesDir = flag('--pages')
    const opens = new Set((flag('--open') || '').split(',').filter(Boolean))
    const spacesRes = await call('GET', '/api/spaces')
    const spaces = new Map((spacesRes.spaces || spacesRes).map((s) => [s.id, s]))
    const home = spaces.get(HOME)
    if (!home?.publishedProjectId) throw new Error(`no published project in space ${HOME}`)
    const homeDoc = (await call('GET', `/api/projects/${home.publishedProjectId}/document`)).document
    const works = groupWorks(homeDoc, list)
    if (works.length !== list.length) throw new Error(`found ${works.length} of ${list.length} works in the home room`)

    const backup = flag('--backup') || `works-to-spaces-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    // a re-run with the same backup keeps what the first run recorded, so --undo still goes back to the start
    const prior = existsSync(backup) ? JSON.parse(readFileSync(backup, 'utf8')) : {}
    const made = prior.made || []
    const opened = prior.opened || []
    const map = []
    const keep = () => { if (apply) writeFileSync(backup, JSON.stringify({ api, made, opened }, null, 2)) }
    for (const work of works) {
        if (work.existing && !spaces.has(work.space)) {
            console.log(`note  ${work.title}: its space ${work.space} is not on ${api}; it gets its own`)
            Object.assign(work, { existing: false, space: slugOf(work.title) })
        }
        if (work.existing && !opens.has(work.space)) {
            map.push({ title: work.title, space: work.space, existing: true })
            console.log(`link  ${work.title} -> its space ${work.space} (unchanged)`)
            continue
        }
        const ours = spaces.get(work.space)
        if (ours && !work.existing && ours.label !== work.title) throw new Error(`${work.title}: a different space already has the id ${work.space} (${ours.label})`)
        if (!ours) {
            say(`make space ${work.space} "${work.title}"`)
            if (apply) { await call('POST', '/api/spaces', { label: work.title, slug: work.space }); made.push(work.space); keep() }
        }
        const projectId = `${work.space}-story`
        let exists = false
        try { await call('GET', `/api/projects/${projectId}/document`); exists = true } catch (error) { if (error.status !== 404 && apply) throw error }
        if (!exists) {
            say(`make project ${projectId} with ${work.pages.length} pages`)
            if (apply) await call('POST', `/api/spaces/${work.space}/projects`, { slug: projectId, title: work.title, visibility: 'public' })
        }
        const ids = {}
        for (const { asset } of work.pages) {
            const has = apply && (await fetch(`${api}/api/projects/${projectId}/assets/${asset.id}/meta`, { headers: { ...ua, ...auth } })).ok
            if (has) { ids[asset.id] = asset.id; continue }
            say(`copy page ${asset.name} into ${projectId}`)
            if (!apply) continue
            const res = await fetch(`${api}/api/projects/${home.publishedProjectId}/assets/${asset.id}`, { headers: { ...ua, ...auth } })
            if (!res.ok) throw new Error(`page ${asset.name}: ${res.status}`)
            const form = new FormData()
            form.append('assetId', asset.id)
            form.append('asset', new Blob([await res.arrayBuffer()], { type: asset.mimeType || 'application/octet-stream' }), asset.name)
            const up = await fetch(`${api}/api/projects/${projectId}/assets`, { method: 'POST', headers: { ...ua, ...auth }, body: form })
            if (!up.ok) throw new Error(`copy ${asset.name} into ${projectId}: ${up.status} ${(await up.text()).slice(0, 120)}`)
            ids[asset.id] = (await up.json().catch(() => ({})))?.asset?.id || asset.id
        }
        say(work.existing
            ? `cut ${projectId}'s photos into a row beside ${work.space}'s own projects; make ${work.space} public, add a picture and line only where it has none`
            : `cut ${projectId}'s photos, write them in a row, publish it, and set ${work.space}'s words, picture and public`)
        if (apply) {
            const photos = []
            for (const { asset } of work.pages) {
                // a page whose entry is empty holds only words (they are the space's line): no photo
                if (Object.prototype.hasOwnProperty.call(cuts, asset.id) && !cuts[asset.id].length) continue
                const base = asset.name.replace(/\.\w+$/, '')
                const sharpPage = pagesDir && existsSync(join(pagesDir, `${base}.png`)) ? join(pagesDir, `${base}.png`) : null
                let buffer
                if (sharpPage) buffer = readFileSync(sharpPage)
                else {
                    const res = await fetch(`${api}/api/projects/${projectId}/assets/${ids[asset.id] || asset.id}`, { headers: { ...ua, ...auth } })
                    if (!res.ok) throw new Error(`${asset.name}: ${res.status}`)
                    buffer = Buffer.from(await res.arrayBuffer())
                }
                const parts = await cutPhotos(buffer, cuts[asset.id])
                for (const [j, part] of parts.entries()) {
                    if (hidden.has(`${base}-${j + 1}`)) { say(`leave out photo ${base}-${j + 1} (photoFilter.json)`); continue }
                    const twin = photos.find((p) => p.hash && samePhoto(p.hash, part.hash))
                    const why = unfit(part) || (twin ? `the same photo as ${twin.name.replace(/\.webp$/, '')}` : null)
                    if (why) { say(`leave out photo ${base}-${j + 1}: ${why}`); left.push({ space: work.space, photo: `${base}-${j + 1}`, why }); continue }
                    const name = `${base}-${j + 1}.webp`
                    const form = new FormData()
                    form.append('asset', new Blob([part.data], { type: 'image/webp' }), name)
                    const up = await fetch(`${api}/api/projects/${projectId}/assets`, { method: 'POST', headers: { ...ua, ...auth }, body: form })
                    if (!up.ok) throw new Error(`photo ${name}: ${up.status} ${(await up.text()).slice(0, 120)}`)
                    photos.push({ id: (await up.json())?.asset?.id, name, mimeType: 'image/webp', ratio: part.ratio, data: part.data, sharp: Boolean(sharpPage), side: part.side, hash: part.hash })
                }
            }
            if (!photos.length || photos.some((p) => !p.id)) throw new Error(`${work.title}: no photos cut`)
            const current = await call('GET', `/api/projects/${projectId}/document`)
            const before = (current.document?.assets || []).filter((a) => /^\d+-\d+\.webp$/.test(a.name || '')).map((a) => a.id)
            await saveDocument(call, projectId, storyDocument(current.document, work, projectId, photos), { from: current, clientId: 'di-works-to-spaces' })
            // the space's picture is its biggest photo, kept with the space itself (not inside the project)
            const best = [...photos].sort((a, b) => b.data.length - a.data.length)[0]
            const form = new FormData()
            form.append('asset', new Blob([best.data], { type: 'image/webp' }), best.name)
            const up = await fetch(`${api}/api/spaces/${work.space}/assets`, { method: 'POST', headers: { ...ua, ...auth }, body: form })
            if (!up.ok) throw new Error(`${work.space}: picture ${up.status} ${(await up.text()).slice(0, 120)}`)
            const upped = await up.json()
            const picture = upped?.asset?.id || upped?.assetId || upped?.id
            const now = (await call('GET', `/api/spaces/${work.space}`))?.space || {}
            const line = work.line.replace(/\s+/g, ' ').slice(0, 160)
            let was = now.previewImageAssetId
            if (work.existing) {
                // an existing space: what it was is kept first, so --undo puts it back; only what it lacks is added
                const first = opened.find((o) => o.space === work.space) || { space: work.space, was: { isPublic: Boolean(now.isPublic), blurb: now.blurb || '', previewImageAssetId: now.previewImageAssetId || null } }
                if (!opened.includes(first)) { opened.push(first); keep() }
                if (first.was.previewImageAssetId) { await fetch(`${api}/api/spaces/${work.space}/assets/${picture}`, { method: 'DELETE', headers: { ...ua, ...auth } }); was = null }
                await call('PATCH', `/api/spaces/${work.space}`, { isPublic: true, ...(first.was.blurb ? {} : { blurb: line }), ...(first.was.previewImageAssetId ? {} : { previewImageAssetId: picture }) })
            } else await call('PATCH', `/api/spaces/${work.space}`, { blurb: line, isPublic: true, publishedProjectId: projectId, previewImageAssetId: picture })
            // only now, with the new photos written and shown, the ones this tool made before go
            const made = new Set(photos.map((p) => p.id))
            for (const id of before) if (!made.has(id)) await fetch(`${api}/api/projects/${projectId}/assets/${id}`, { method: 'DELETE', headers: { ...ua, ...auth } })
            if (was && was !== picture) await fetch(`${api}/api/spaces/${work.space}/assets/${was}`, { method: 'DELETE', headers: { ...ua, ...auth } })
            say(`${work.space}: ${photos.length} photos (${photos.filter((p) => p.sharp).length} from the sharp deck), ${before.filter((id) => !made.has(id)).length} old ones deleted`)
        }
        map.push({ title: work.title, space: work.space, ...(work.existing ? { existing: true } : {}), project: projectId, pages: Object.fromEntries(work.pages.map(({ asset }) => [asset.id, ids[asset.id] || asset.id])) })
    }
    const out = flag('--out')
    if (out && apply) writeFileSync(out, JSON.stringify({ _about: 'Each work of the start walk and its space (scripts/world/works-to-spaces.mjs). pages: the home room\'s page id -> its id in the space.', works: map }, null, 2) + '\n')
    console.log(`photos left out by rule: ${left.length}${left.length ? ` (${left.map((l) => `${l.photo} ${l.why}`).join('; ')})` : ''}`)
    console.log(`${works.length} works: ${map.filter((m) => m.existing).length} linked to their space, ${works.length - map.filter((m) => m.existing).length} as their own space; made now: ${made.length}${apply ? `; backup ${backup}` : ' (dry run)'}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error.message); process.exit(1) })
