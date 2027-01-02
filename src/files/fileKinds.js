// What kind of file a space file is, and which editor opens it.
//
// Owner, 2026-12-06: "we are multimedia so we need to for every kind of file and
// browse and edit". A space keeps flat files (serverXR stores a name, a mime type and
// the bytes; folders are not kept), so the kind is read from the name first and the
// stored mime type second: an upload often arrives as text/plain or
// application/octet-stream whatever it really is.
//
// `editor` says what opens the file in the Files view:
//   report — CodeMirror on the left, the rendered page on the right (markdown)
//   table  — a cell grid (tsv / csv, written back byte for byte when untouched)
//   data   — CodeMirror with a parse check; broken JSON is never saved
//   text   — CodeMirror with the colours CodeMirrorBox has (html, css, js, json)
//   view   — a preview only (pictures, sound, video, PDF): editing is phase 2
//   studio — a 3D file; it opens in Studio, nothing else shows 3D tools
//   none   — kept and downloadable, nothing opens it

export const FILE_KINDS = [
    { key: 'reports', label: 'Reports', one: 'Report', editor: 'report', extensions: ['md', 'markdown'] },
    { key: 'tables', label: 'Tables', one: 'Table', editor: 'table', extensions: ['tsv', 'csv'] },
    { key: 'pages', label: 'Pages', one: 'Page', editor: 'text', extensions: ['html', 'htm'], mimes: ['text/html'] },
    { key: 'data', label: 'Data', one: 'Data', editor: 'data', extensions: ['json', 'geojson'], mimes: ['application/json'] },
    {
        key: 'text',
        label: 'Text',
        one: 'Text',
        editor: 'text',
        // Logs and run outputs come with endings of their own (.out, .err, .res, .ok);
        // anything stored as text/* lands here too (see kindOf).
        extensions: [
            'txt', 'log', 'out', 'err', 'res', 'ok', 'raw',
            'py', 'sh', 'bash', 'zsh', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'css',
            'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'env', 'xml', 'sql', 'rb', 'go', 'rs', 'c', 'h', 'cpp', 'java', 'lua'
        ]
    },
    {
        key: 'pictures',
        label: 'Pictures',
        one: 'Picture',
        editor: 'view',
        extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'heic', 'hdr', 'exr', 'tif', 'tiff'],
        mimePrefixes: ['image/']
    },
    { key: 'sound', label: 'Sound', one: 'Sound', editor: 'view', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus'], mimePrefixes: ['audio/'] },
    { key: 'video', label: 'Video', one: 'Video', editor: 'view', extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v'], mimePrefixes: ['video/'] },
    { key: 'pdf', label: 'PDF', one: 'PDF', editor: 'view', extensions: ['pdf'], mimes: ['application/pdf'] },
    { key: '3d', label: '3D', one: '3D model', editor: 'studio', extensions: ['glb', 'gltf', 'obj', 'mtl', 'stl', 'fbx', 'ply', 'usdz'], mimePrefixes: ['model/'] },
    { key: 'other', label: 'Other', one: 'File', editor: 'none', extensions: [] }
]

const BY_KEY = new Map(FILE_KINDS.map((k) => [k.key, k]))
const BY_EXTENSION = new Map()
FILE_KINDS.forEach((kind) => kind.extensions.forEach((ext) => BY_EXTENSION.set(ext, kind)))

export const kindByKey = (key) => BY_KEY.get(key) || BY_KEY.get('other')

export const extensionOf = (name = '') => {
    const match = /\.([a-z0-9]+)$/i.exec(String(name))
    return match ? match[1].toLowerCase() : ''
}

const cleanMime = (mime = '') => String(mime || '').toLowerCase().split(';')[0].trim()

// The name decides first; the stored mime type decides for a name with no ending
// (or an ending nobody listed); text/* is text; the rest is Other.
export function kindOf(file) {
    const ext = extensionOf(file?.name)
    const byName = BY_EXTENSION.get(ext)
    if (byName) return byName
    const mime = cleanMime(file?.mimeType || file?.type)
    if (mime) {
        for (const kind of FILE_KINDS) {
            if (kind.mimes?.includes(mime)) return kind
            if (kind.mimePrefixes?.some((prefix) => mime.startsWith(prefix))) return kind
        }
        if (mime.startsWith('text/')) return BY_KEY.get('text')
    }
    return BY_KEY.get('other')
}

// What the bytes are sent as when a text file is saved. The server's upload rule
// (serverXR/src/uploadPolicy.js) takes text/plain, application/json and text/html,
// and refuses text/markdown, text/csv and text/tab-separated-values, so every other
// text kind goes as text/plain; the name keeps the ending, and the ending is what
// decides the kind here.
export function saveMimeFor(name) {
    const kind = kindOf({ name })
    if (kind.key === 'data' && extensionOf(name) === 'json') return 'application/json'
    if (kind.key === 'pages') return 'text/html'
    return 'text/plain'
}

export const isTextEditor = (kind) => ['report', 'table', 'data', 'text'].includes(kind?.editor)

// Above this a text file is shown, never loaded into an editor: a browser tab holding
// a 90 MB log in CodeMirror stops answering. Its first part still shows in the preview.
export const MAX_EDIT_BYTES = 5 * 1024 * 1024
export const PREVIEW_BYTES = 64 * 1024
