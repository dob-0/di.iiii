// A report (.md) as the page it describes: markdown-it (MIT, CommonMark + GitHub
// tables and strikethrough), with raw HTML OFF.
//
// The rendered page is put into di.iiii's own page (dangerouslySetInnerHTML), so a
// report must not be able to run anything there: with `html: false` every tag the
// file holds is shown as text, and markdown-it's own link check refuses
// javascript:, vbscript:, file: and data: (except data:image) addresses. Links open
// in a new tab and carry no opener.
import MarkdownIt from 'markdown-it'

let renderer = null

function getRenderer() {
    if (renderer) return renderer
    const md = new MarkdownIt({ html: false, linkify: true, typographer: false, breaks: false })
    const defaultLinkOpen = md.renderer.rules.link_open || ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options))
    md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
        const token = tokens[idx]
        const href = token.attrGet('href') || ''
        if (!href.startsWith('#')) {
            token.attrSet('target', '_blank')
            token.attrSet('rel', 'noopener noreferrer')
        }
        return defaultLinkOpen(tokens, idx, options, env, self)
    }
    // A wide table scrolls inside its own box instead of pushing the page sideways.
    md.renderer.rules.table_open = () => '<div class="fe-report-table"><table>\n'
    md.renderer.rules.table_close = () => '</table></div>\n'
    renderer = md
    return md
}

export const renderReport = (text = '') => getRenderer().render(String(text))
