import { describe, expect, it } from 'vitest'
import { projectOutputKind } from './brickCards.js'
import { buildPresentationPreviewDocument, PREVIEW_CONTENT_KIND } from '../../utils/presentationPreviewDocument.js'

describe('projectOutputKind (Output lens: what a card can picture)', () => {
    it('a project with nothing at all in it keeps its name', () => {
        expect(projectOutputKind({ layers: {} })).toBe('none')
        expect(projectOutputKind({ layers: { things: 0, nodes: 0, page: false } })).toBe('none')
    })
    it('anything in it is measured where it renders', () => {
        expect(projectOutputKind({ layers: { things: 9, images: 8 } })).toBe('measure')
        expect(projectOutputKind({ layers: { nodes: 13 } })).toBe('measure')
        expect(projectOutputKind({ layers: { page: true, pageBytes: 6882, nodes: 5 } })).toBe('measure')
    })
    it('no counts (older server) keeps the preview', () => {
        expect(projectOutputKind({})).toBe('unknown')
        expect(projectOutputKind(null)).toBe('unknown')
    })
})

describe('preview page reports picture or text', () => {
    it('the ?preview=1 bootstrap measures and posts the content kind', () => {
        const doc = buildPresentationPreviewDocument('<p>run sheet</p>', '?preview=1')
        expect(doc).toContain(JSON.stringify(PREVIEW_CONTENT_KIND))
        expect(doc).toContain('measureContent')
    })
})
