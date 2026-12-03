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
//   node scripts/world/works-to-spaces.mjs --api URL [--out FILE] [--apply] [--backup FILE]
//   node scripts/world/works-to-spaces.mjs --api URL --undo BACKUP.json [--apply]
import { readFileSync, writeFileSync } from 'node:fs'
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
export async function cutPhotos(buffer, boxes) {
    const { width, height } = await sharp(buffer).metadata()
    const list = boxes && boxes.length ? boxes : [[0, 0, 1, 1]]
    return Promise.all(list.map(async ([x0, y0, x1, y1]) => {
        const left = Math.round(x0 * width), top = Math.round(y0 * height)
        const w = Math.max(1, Math.round((x1 - x0) * width)), h = Math.max(1, Math.round((y1 - y0) * height))
        return { data: await sharp(buffer).extract({ left, top, width: w, height: h }).webp({ quality: 88 }).toBuffer(), ratio: w / h }
    }))
}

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
        const made = JSON.parse(readFileSync(undo, 'utf8')).made || []
        for (const space of made) { say(`send space ${space} to the trash`); if (apply) await call('DELETE', `/api/spaces/${space}`) }
        return
    }

    const list = JSON.parse(readFileSync(here('../../src/world/startWorks.json'), 'utf8')).works
    const cuts = JSON.parse(readFileSync(here('../../src/world/pageCuts.json'), 'utf8'))
    const spacesRes = await call('GET', '/api/spaces')
    const spaces = new Map((spacesRes.spaces || spacesRes).map((s) => [s.id, s]))
    const home = spaces.get(HOME)
    if (!home?.publishedProjectId) throw new Error(`no published project in space ${HOME}`)
    const homeDoc = (await call('GET', `/api/projects/${home.publishedProjectId}/document`)).document
    const works = groupWorks(homeDoc, list)
    if (works.length !== list.length) throw new Error(`found ${works.length} of ${list.length} works in the home room`)

    const made = []
    const map = []
    const backup = flag('--backup') || `works-to-spaces-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    const keep = () => { if (apply) writeFileSync(backup, JSON.stringify({ api, made }, null, 2)) }
    for (const work of works) {
        if (work.existing && !spaces.has(work.space)) {
            console.log(`note  ${work.title}: its space ${work.space} is not on ${api}; it gets its own`)
            Object.assign(work, { existing: false, space: slugOf(work.title) })
        }
        if (work.existing) {
            map.push({ title: work.title, space: work.space, existing: true })
            console.log(`link  ${work.title} -> its space ${work.space} (unchanged)`)
            continue
        }
        const ours = spaces.get(work.space)
        if (ours && ours.label !== work.title) throw new Error(`${work.title}: a different space already has the id ${work.space} (${ours.label})`)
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
        say(`cut ${projectId}'s photos, write them in a row, publish it, and set ${work.space}'s words, picture and public`)
        if (apply) {
            const photos = []
            for (const { asset } of work.pages) {
                // a page whose entry is empty holds only words (they are the space's line): no photo
                if (Object.prototype.hasOwnProperty.call(cuts, asset.id) && !cuts[asset.id].length) continue
                const res = await fetch(`${api}/api/projects/${projectId}/assets/${ids[asset.id] || asset.id}`, { headers: { ...ua, ...auth } })
                if (!res.ok) throw new Error(`${asset.name}: ${res.status}`)
                const parts = await cutPhotos(Buffer.from(await res.arrayBuffer()), cuts[asset.id])
                for (const [j, part] of parts.entries()) {
                    const name = `${asset.name.replace(/\.\w+$/, '')}-${j + 1}.webp`
                    const form = new FormData()
                    form.append('asset', new Blob([part.data], { type: 'image/webp' }), name)
                    const up = await fetch(`${api}/api/projects/${projectId}/assets`, { method: 'POST', headers: { ...ua, ...auth }, body: form })
                    if (!up.ok) throw new Error(`photo ${name}: ${up.status} ${(await up.text()).slice(0, 120)}`)
                    photos.push({ id: (await up.json())?.asset?.id, name, mimeType: 'image/webp', ratio: part.ratio, data: part.data })
                }
            }
            if (!photos.length || photos.some((p) => !p.id)) throw new Error(`${work.title}: no photos cut`)
            const current = await call('GET', `/api/projects/${projectId}/document`)
            await saveDocument(call, projectId, storyDocument(current.document, work, projectId, photos), { from: current, clientId: 'di-works-to-spaces' })
            // the space's picture is its biggest photo, kept with the space itself (not inside the project)
            const best = [...photos].sort((a, b) => b.data.length - a.data.length)[0]
            const form = new FormData()
            form.append('asset', new Blob([best.data], { type: 'image/webp' }), best.name)
            const up = await fetch(`${api}/api/spaces/${work.space}/assets`, { method: 'POST', headers: { ...ua, ...auth }, body: form })
            if (!up.ok) throw new Error(`${work.space}: picture ${up.status} ${(await up.text()).slice(0, 120)}`)
            const upped = await up.json()
            const picture = upped?.asset?.id || upped?.assetId || upped?.id
            await call('PATCH', `/api/spaces/${work.space}`, { blurb: work.line.replace(/\s+/g, ' ').slice(0, 160), isPublic: true, publishedProjectId: projectId, previewImageAssetId: picture })
        }
        map.push({ title: work.title, space: work.space, project: projectId, pages: Object.fromEntries(work.pages.map(({ asset }) => [asset.id, ids[asset.id] || asset.id])) })
    }
    const out = flag('--out')
    if (out && apply) writeFileSync(out, JSON.stringify({ _about: 'Each work of the start walk and its space (scripts/world/works-to-spaces.mjs). pages: the home room\'s page id -> its id in the space.', works: map }, null, 2) + '\n')
    console.log(`${works.length} works: ${map.filter((m) => m.existing).length} linked to their space, ${works.length - map.filter((m) => m.existing).length} as their own space; made now: ${made.length}${apply ? `; backup ${backup}` : ' (dry run)'}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((error) => { console.error(error.message); process.exit(1) })
