// Sketch 2026-12-17: a Tasks card's open rows as wire values, how many, and how many are late.
const open = (values = {}) => (Array.isArray(values.items) ? values.items : []).filter((t) => !t.done && String(t.text || '').trim())

export const computeOutput = (node, portId) => {
    const rows = open(node.values)
    if (portId === 'text') return rows.map((t) => [t.due, t.text].filter(Boolean).join(' ')).join('\n')
    if (portId === 'count') return rows.length
    if (portId === 'late') {
        const today = node.values?.today || ''
        return rows.filter((t) => t.due && today && t.due < today).length
    }
    return undefined
}
