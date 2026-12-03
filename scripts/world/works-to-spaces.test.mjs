import { describe, expect, it } from 'vitest'
import { EXISTING, groupWorks, slugOf, storyDocument } from './works-to-spaces.mjs'

const page = (n) => ({ id: `e${n}`, type: 'image', components: { media: { assetId: `a${n}` }, transform: { position: [0, 0, 0] } } })
const doc = { entities: [page(3), page(1), page(2), { id: 't', type: 'text' }], assets: [1, 2, 3].map((n) => ({ id: `a${n}`, name: `${n}.webp`, url: `/api/projects/home/assets/a${n}` })) }

describe('works to spaces (owner N8371/N8372: a story and a space are one thing)', () => {
    it('groups the home pages into works in page order, and links a work that has a space', () => {
        const works = groupWorks(doc, [{ page: 'a1', title: 'One thing' }, { page: 'a3', title: 'Cascade club' }])
        expect(works.map((w) => [w.space, w.existing, w.pages.map((p) => p.asset.name)])).toEqual([
            ['one-thing', false, ['1.webp', '2.webp']],
            [EXISTING['Cascade club'], true, ['3.webp']]
        ])
    })

    it('names a space from its title in plain lowercase', () => {
        expect(['di.ex: no_map', 'bisetka v:2 talk_place', 'immersion: 8.8.8', 'echo/4'].map(slugOf)).toEqual(['di-ex-no-map', 'bisetka-v-2-talk-place', 'immersion-8-8-8', 'echo-4'])
    })

    it('writes the story project with its pages under their ids in the new project', () => {
        const [work] = groupWorks(doc, [{ page: 'a1', title: 'One thing' }])
        const out = storyDocument({ version: 3, entities: [] }, work, 'one-thing-story', { a2: 'b2' })
        expect(out.entities.map((e) => e.components.media.assetId)).toEqual(['a1', 'b2', 'a3'])
        expect(out.assets.map((a) => a.url)).toEqual(['/api/projects/one-thing-story/assets/a1', '/api/projects/one-thing-story/assets/b2', '/api/projects/one-thing-story/assets/a3'])
    })
})
