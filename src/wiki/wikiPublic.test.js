import { describe, expect, it } from 'vitest'

import { WIKI_ARTICLES } from './wikiContent.js'

// The wiki is public on every tier (diiii.xyz/wiki, /llms.txt). Public check
// 2026-11-29: an article described the owner's private Monitor board — his
// machines, every Claude login on his desktop, his asks — on a page that does
// not exist for anyone else. It now lives in the private di-atlas repo (ops/monitor-board.md).
describe('the public wiki', () => {
    it('carries no article about the owner\'s private control screen', () => {
        expect(WIKI_ARTICLES.map((a) => a.id)).not.toContain('monitor-board')
    })

    it('names none of our own machines', () => {
        const text = JSON.stringify(WIKI_ARTICLES)
        for (const name of ['aylmo', 'di-work', 'di-server', 'r-di', 'di-prod']) expect(text).not.toContain(name)
    })
})
