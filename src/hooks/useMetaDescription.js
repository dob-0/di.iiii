import { useEffect } from 'react'

// The page's meta description, for a reader that runs scripts (a crawler that
// does not gets serverXR's og card, which says the same thing). Put back on
// leaving, like useDocumentTitle puts back the title. Same effect as the one
// inside src/wiki/WikiPage.jsx, as a hook so a page outside the wiki can use it.
export default function useMetaDescription(text) {
    useEffect(() => {
        if (!text || typeof document === 'undefined') return undefined
        let tag = document.querySelector('meta[name="description"]')
        const created = !tag
        if (created) {
            tag = document.createElement('meta')
            tag.setAttribute('name', 'description')
            document.head.appendChild(tag)
        }
        const previous = tag.getAttribute('content')
        tag.setAttribute('content', text)
        return () => {
            if (created) tag.remove()
            else if (previous != null) tag.setAttribute('content', previous)
        }
    }, [text])
}
