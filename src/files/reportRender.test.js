import { describe, expect, it } from 'vitest'
import { renderReport } from './reportRender.js'

describe('renderReport: markdown with tables, and nothing that runs', () => {
    it('renders headings, lists and GitHub tables', () => {
        const html = renderReport('# Title\n\n- one\n- two\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n')
        expect(html).toContain('<h1>Title</h1>')
        expect(html).toContain('<li>one</li>')
        expect(html).toContain('<div class="fe-report-table"><table>')
        expect(html).toContain('<td style="text-align:right">2</td>')
    })

    it('shows raw HTML as text', () => {
        const html = renderReport('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>')
        expect(html).not.toContain('<script>')
        expect(html).not.toContain('<img src="x"')
        expect(html).toContain('&lt;script&gt;')
    })

    it('refuses javascript: links; other links open apart', () => {
        expect(renderReport('[x](javascript:alert(1))')).not.toContain('href="javascript')
        const html = renderReport('[site](https://example.com) and [here](#top)')
        expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">site</a>')
        expect(html).toContain('<a href="#top">here</a>')
    })
})
