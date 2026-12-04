import { describe, expect, it } from 'vitest'
import { RING, SLOT, ringLayout, ringRadius, projectPhotos, turnTo, viewPoint, worldSpaces } from './spacesWorld.js'

const space = (id, extra = {}) => ({ id, label: id.toUpperCase(), isPublic: true, publishedProjectId: `${id}-p`, ...extra })

describe('the spaces world', () => {
    it('stands every public space with a published project, the walk order first, the home and private ones out', () => {
        const list = [space('zeta'), space('main'), space('b'), space('hidden', { isPublic: false }), space('none', { publishedProjectId: null }), space('a'), space('sand', { kind: 'sandbox' })]
        expect(worldSpaces(list, ['b']).map((s) => s.id)).toEqual(['b', 'a', 'zeta'])
    })
    it('puts the first space straight ahead beyond the mark, and every stand faces the mark', () => {
        const places = ringLayout(30)
        expect(places).toHaveLength(30)
        expect(places[0].x).toBeCloseTo(0)
        expect(places[0].z).toBeCloseTo(-ringRadius(30))
        expect(ringRadius(3)).toBe(RING)
        for (const p of places) {
            // the stand's front (a plane faces +z, turned by ry) points at the centre
            const nx = Math.sin(p.ry), nz = Math.cos(p.ry)
            const r = Math.hypot(p.x, p.z)
            expect(nx * (-p.x / r) + nz * (-p.z / r)).toBeCloseTo(1)
        }
    })
    it('gives each stand a wider slot when asked (the mixed look), so neighbours stand off to the sides', () => {
        const wide = ringLayout(26, 5.6), plain = ringLayout(26)
        const gap = (p) => Math.hypot(p[1].x - p[0].x, p[1].z - p[0].z)
        expect(ringRadius(26, 5.6)).toBeGreaterThan(ringRadius(26))
        expect(gap(wide)).toBeGreaterThan(5.4)
        expect(gap(plain)).toBeLessThan(4.7)
    })
    it('stands everyone on one ring, a stand apart, none behind another', () => {
        const places = ringLayout(40)
        for (const p of places) expect(Math.hypot(p.x, p.z)).toBeCloseTo(ringRadius(40))
        for (let i = 0; i < places.length; i++) for (let j = i + 1; j < places.length; j++) {
            expect(Math.hypot(places[i].x - places[j].x, places[i].z - places[j].z)).toBeGreaterThan(SLOT * 0.99)
        }
    })
    it('stops in front of a stand looking at it', () => {
        const place = { x: 0, z: -9 }
        const v = viewPoint(place, 4)
        expect(v.z).toBeCloseTo(-5)
        // looking along -z is yaw 0
        expect(Math.abs(Math.sin(v.yaw))).toBeCloseTo(0)
        expect(Math.cos(v.yaw)).toBeCloseTo(1)
    })
    it('turns the short way round', () => {
        expect(turnTo(3, -3)).toBeCloseTo(3 + (2 * Math.PI - 6))
    })
    it('takes a project\'s pictures, not its other files', () => {
        const doc = { assets: [{ id: 'a', name: '1.webp', mimeType: 'image/webp' }, { id: 'b', name: 'x.glb', mimeType: 'model/gltf-binary' }, { id: 'c', name: '2.jpg' }] }
        const urls = new Map([['a', { url: '/u/a' }], ['c', { url: '/u/c' }]])
        expect(projectPhotos(doc, urls).map((p) => p.url)).toEqual(['/u/a', '/u/c'])
    })
})
