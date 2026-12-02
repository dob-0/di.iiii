import { describe, expect, it } from 'vitest'
import {
    doorLayout,
    doorViewDistance,
    focusDistance,
    journeyEndZ,
    offsetForWork,
    workIndexAt,
    workPose,
    worldFromDocument,
    worldIsNew
} from './worldData.js'

const winAt = (search) => ({ location: { search } })

const doc = {
    entities: [
        { id: 'img-b', type: 'image', components: { media: { assetId: 'b' } } },
        { id: 'img-a', type: 'image', components: { media: { assetId: 'a' } } },
        { id: 'img-x', type: 'image', components: { media: { assetId: 'missing' } } },
        { id: 'door-1', type: 'portal', name: 'WCC', components: { reference: { spaceId: 'wcc', label: 'WCC Exhibition' } } },
        { id: 'door-2', type: 'portal', components: { reference: { spaceId: 'beyond-form', label: 'beyond_form' } } },
        { id: 'door-0', type: 'portal', components: { reference: { spaceId: '' } } },
        { id: 't1', type: 'text', components: { text: { value: 'di.iiii' } } },
        { id: 't2', type: 'text', components: { text: { value: 'a link while it runs,\na file when it ends' } } },
        { id: 'heart', type: 'model', components: { media: { assetId: 'h' } } }
    ]
}
const assets = new Map([
    ['a', { id: 'a', name: '2.webp', url: '/serverXR/api/projects/p/assets/a' }],
    ['b', { id: 'b', name: '10.webp', url: '/serverXR/api/projects/p/assets/b' }]
])

describe('the new world switch', () => {
    it('is on only for ?world=new', () => {
        expect(worldIsNew(winAt('?world=new'))).toBe(true)
        expect(worldIsNew(winAt('?tour=1&world=new'))).toBe(true)
        expect(worldIsNew(winAt(''))).toBe(false)
        expect(worldIsNew(winAt('?world=old'))).toBe(false)
        expect(worldIsNew(null)).toBe(false)
    })
})

describe('worldFromDocument', () => {
    const world = worldFromDocument(doc, assets, [{ id: 'beyond-form', label: 'Beyond Form' }])

    it('takes every image with a resolvable asset, in the order of its file number', () => {
        expect(world.works.map((w) => w.id)).toEqual(['img-a', 'img-b'])
        expect(world.works.map((w) => w.index)).toEqual([0, 1])
        expect(world.works[0].url).toBe('/serverXR/api/projects/p/assets/a')
    })

    it('makes a door of every portal that names a space, labelled as the spaces list names it', () => {
        expect(world.doors).toEqual([
            { id: 'door-1', spaceId: 'wcc', label: 'WCC Exhibition', href: '/wcc' },
            { id: 'door-2', spaceId: 'beyond-form', label: 'Beyond Form', href: '/beyond-form' }
        ])
    })

    it('reads its words from the text entities, on one line', () => {
        expect(world.words).toEqual({ title: 'di.iiii', line: 'a link while it runs, a file when it ends' })
    })

    it('stands empty but whole for an empty document', () => {
        const empty = worldFromDocument({}, new Map(), [])
        expect(empty.works).toEqual([])
        expect(empty.doors).toEqual([])
        expect(empty.words.title).toBe('di.iiii')
    })
})

describe('where things stand', () => {
    it('alternates the works left and right, each turned toward the line', () => {
        const left = workPose(0)
        const right = workPose(1)
        expect(left.position[0]).toBeLessThan(0)
        expect(right.position[0]).toBeGreaterThan(0)
        // a left work faces right (+x), a right work faces left
        expect(left.normal[0]).toBeGreaterThan(0)
        expect(right.normal[0]).toBeLessThan(0)
        expect(right.position[2]).toBeLessThan(left.position[2])
    })

    it('scroll offset and work index agree both ways', () => {
        const end = journeyEndZ(76, 6)
        for (const i of [0, 10, 37, 75]) {
            const offset = offsetForWork(i, 76, end)
            const z = 5 + (end - 5) * offset
            expect(workIndexAt(z, 76)).toBe(i)
        }
    })

    it('fits every door on the screen: one row on a desktop, two by two on a phone', () => {
        const desk = doorLayout(4, false)
        const phone = doorLayout(4, true)
        expect(new Set(desk.doors.map((d) => d.position[1])).size).toBe(1)
        expect(new Set(phone.doors.map((d) => d.position[1])).size).toBe(2)
        for (const [layout, aspect] of [[desk, 1536 / 864], [phone, 390 / 844]]) {
            const distance = doorViewDistance(layout, 50, aspect)
            const halfWidth = distance * Math.tan((50 * Math.PI) / 360) * aspect
            expect(layout.span / 2).toBeLessThan(halfWidth)
            // the lowest door's label stays above the floor
            expect(Math.min(...layout.doors.map((d) => d.position[1])) - layout.height / 2).toBeGreaterThan(0.2)
        }
    })

    it('stands further back from a work on a narrow screen', () => {
        expect(focusDistance(50, 390 / 844)).toBeGreaterThan(focusDistance(50, 1536 / 864))
    })
})
