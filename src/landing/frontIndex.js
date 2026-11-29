// The index of spaces on the front page, in the order it is read. One list,
// one place: add, drop or reorder a space here and nothing else changes.
// `href` is where the row goes; `address` is the words shown at its right.
// Checked 2026-11-29: every diiii.xyz address below answers 200 on prod.
export const FRONT_INDEX = Object.freeze([
    { name: 'Open Space', href: '/open', address: 'diiii.xyz/open' },
    { name: 'WCC Exhibition', href: '/wcc', address: 'diiii.xyz/wcc' },
    { name: 'Beyond Form', href: '/beyond-form', address: 'diiii.xyz/beyond-form' },
    { name: 'Dilijan', href: '/dilijan', address: 'diiii.xyz/dilijan' },
    { name: 'br_id_ge', href: '/br-id-ge', address: 'diiii.xyz/br-id-ge' },
    { name: 'The network', href: '/network', address: 'diiii.xyz/network' },
    { name: 'taronx', href: 'https://yokozo.xyz', address: 'yokozo.xyz' }
])

// The spaces live on diiii.xyz's database, which a fresh local install does not
// have: there a row goes to the hosted address it names instead of to nothing.
export const frontIndexHref = (row, { isLocalInstall = false } = {}) => (
    isLocalInstall && row.href.startsWith('/') ? `https://diiii.xyz${row.href}` : row.href
)
