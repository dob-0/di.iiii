import { createRequire } from 'node:module'
import react from '@vitejs/plugin-react'
import { transformWithEsbuild } from 'vite'
import fs from 'node:fs'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
// Plain data, no imports of its own — see the note at the top of that file.
import { resolveBuildProfile } from './src/works/buildProfile.js'
import { isMeasuredFile } from './scripts/node-anatomy-lib.mjs'
import { llmsFullPlugin } from './scripts/llmsFull.mjs'

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url))
const XR_EMULATE_STUB = path.resolve(ROOT_DIR, 'src/xr/emulateStub.js')
const DEV_PROXY_API_TARGET = (process.env.VITE_PROXY_API_TARGET || 'http://localhost:4000').trim()
const APP_PACKAGE = JSON.parse(fs.readFileSync(path.resolve(ROOT_DIR, 'package.json'), 'utf8'))

// Headset-reachable HTTPS, opt-in. Guarded on the files existing as well as the
// flag so a stale env var cannot crash `npm run dev` with ENOENT — the failure
// mode would be a dev server that refuses to start for a reason nowhere near
// where you would look.
const XR_KEY_PATH = path.resolve(ROOT_DIR, '.dev-certs/dev.key')
const XR_CERT_PATH = path.resolve(ROOT_DIR, '.dev-certs/dev.crt')
const DEV_XR_HTTPS = process.env.DEV_XR_HTTPS === '1'
    && fs.existsSync(XR_KEY_PATH)
    && fs.existsSync(XR_CERT_PATH)

const readGitValue = (args) => {
    try {
        return execSync(`git ${args}`, {
            cwd: ROOT_DIR,
            stdio: ['ignore', 'pipe', 'ignore']
        }).toString().trim()
    } catch {
        return ''
    }
}

// package.json's version is not the released one — release.yml packs with
// `--version=${tag}` so the artifact filename matches the tag the installer
// resolves, and package.json was last touched at 0.2.0 while v0.3.1 shipped.
// The landing's identity card reads this constant, so it announced 0.2.0 to
// everyone on the released build. DI_VERSION (set by pack-runtime) and
// GITHUB_REF_NAME (set by the tag build) are the versions that actually got
// published; package.json stays the fallback for a plain dev build.
// GITHUB_REF_NAME is the BRANCH on an ordinary push — the deploy workflow runs
// on main, so an unguarded read would put "version: main" on the live landing.
// Only a tag-shaped ref counts.
const versionish = (value) => {
    const cleaned = String(value || '').trim().replace(/^v/, '')
    return /^\d+\.\d+\.\d+/.test(cleaned) ? cleaned : ''
}
const RELEASE_VERSION = versionish(process.env.DI_VERSION) || versionish(process.env.GITHUB_REF_NAME)
const APP_VERSION = RELEASE_VERSION || String(APP_PACKAGE?.version || '').trim() || '0.0.0'
const APP_GIT_BRANCH = readGitValue('branch --show-current') || readGitValue('rev-parse --abbrev-ref HEAD')
const APP_GIT_COMMIT = readGitValue('rev-parse --short HEAD')

// The light nodes read the desk through /api/light-mirror/* (read only). An installed di older than that route has
// no such door, so a frontend-only dev server answers it itself, from the same route file.
const lightMirrorDevPlugin = () => ({
    name: 'light-mirror-dev',
    apply: 'serve',
    configureServer(server) {
        const need = createRequire(path.resolve(ROOT_DIR, 'serverXR/package.json'))
        const app = need('express')()
        need('./src/routes/lightMirrorRoutes.js').registerLightMirrorRoutes(app)
        server.middlewares.use((req, res, next) => (req.url?.startsWith('/api/light-mirror/') ? app(req, res, next) : next()))
    }
})

// The light chain (Look, Colour, Move, Strobe, Patch, DMX Universe Out / In) reads its rig and looks from a
// copy of a show in LIGHT_ENGINE_DIR and sends Art-Net to the test line on this machine only.
const lightEngineDevPlugin = () => ({
    name: 'light-engine-dev',
    apply: 'serve',
    configureServer(server) {
        const need = createRequire(path.resolve(ROOT_DIR, 'serverXR/package.json'))
        const app = need('express')()
        const { registerLightEngineRoutes, openLightLine } = need('./src/routes/lightEngineRoutes.js')
        registerLightEngineRoutes(app, { dir: process.env.LIGHT_ENGINE_DIR || path.join(process.env.HOME || '', '.cache/di-dev', process.env.DI_DEV_TREE || 'main', 'light-engine') })
        // a config change makes a new server in the same process while the old one still holds the port
        globalThis.__diLightLine?.close()
        const line = globalThis.__diLightLine = openLightLine()
        app.get('/api/light-engine/line-status', (req, res) => res.json(line.status()))
        server.middlewares.use((req, res, next) => (req.url?.startsWith('/api/light-engine/') ? app(req, res, next) : next()))
        const upgrade = (req, socket, head) => {
            if (!req.url?.startsWith('/api/light-engine/line')) return
            const from = req.headers.origin ? new URL(req.headers.origin).hostname : ''
            if (from !== 'localhost' && !from.endsWith('.localhost')) return socket.destroy()
            line.upgrade(req, socket, head)
        }
        server.httpServer?.on('upgrade', upgrade)
        server.httpServer?.on('close', () => line.close())
    }
})

// Restart the dev server when files in public/ change (vite doesn't watch publicDir by default).
const restartOnPublicChangePlugin = () => {
    const publicDir = path.resolve(ROOT_DIR, 'public')
    let timer
    return {
        name: 'restart-on-public-change',
        apply: 'serve',
        configureServer(server) {
            server.watcher.add(publicDir)
            const handleChange = (file) => {
                if (!file.startsWith(publicDir)) return
                clearTimeout(timer)
                timer = setTimeout(() => server.restart(), 500)
            }
            server.watcher.on('add', handleChange)
            server.watcher.on('change', handleChange)
            server.watcher.on('unlink', handleChange)
        }
    }
}

/**
 * Publish the install scripts as part of the site, so `curl … /get | sh` serves
 * the same file that lives in the repo root. Copying them into public/ instead
 * would mean two copies of a script people paste into a shell, and they would
 * drift. nginx.conf maps /get -> /get.sh.
 */
const emitInstallScriptsPlugin = () => ({
    name: 'emit-install-scripts',
    apply: 'build',
    generateBundle() {
        // The install scripts are how a stranger reaches diiii.xyz. Inside
        // an install they would offer to install what is already installed.
        if (LOCAL_PROFILE) return
        for (const [source, fileName] of [['install.sh', 'get.sh'], ['install.ps1', 'get.ps1']]) {
            const full = path.resolve(ROOT_DIR, source)
            if (!fs.existsSync(full)) continue
            this.emitFile({ type: 'asset', fileName, source: fs.readFileSync(full, 'utf8') })
        }
    }
})

// dist/sitemap.xml — written by the build from the wiki, the network roster
// and the public spaces list (scripts/sitemap.mjs), so it lists every article
// and every room without anyone keeping it. A local install names no public
// address, so its build writes none.
const emitSitemapPlugin = () => ({
    name: 'emit-sitemap',
    apply: 'build',
    async generateBundle() {
        if (LOCAL_PROFILE) return
        const { buildSitemap } = await import('./scripts/sitemap.mjs')
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: await buildSitemap(ROOT_DIR) })
    }
})

/**
 * dist/build-profile.json — what this artifact IS, written by the build that
 * made it.
 *
 * Three shapes come out of this repo and they share every filename, so the
 * packer used to tell them apart by sniffing: "does dist/wcc exist, are there
 * .mp4s in assets/". That worked only while a local build was the one without
 * them. Now a local build has both, and a guess would either refuse a correct
 * artifact or pack the wrong one and record the wrong profile in release.json.
 *
 * So the build says so, once, in a file the packer reads (scripts/pack-runtime.mjs).
 */
const emitBuildProfilePlugin = () => ({
    name: 'emit-build-profile',
    apply: 'build',
    generateBundle() {
        this.emitFile({
            type: 'asset',
            fileName: 'build-profile.json',
            source: `${JSON.stringify({ profile: BUILD_PROFILE.profile, works: BUILD_PROFILE.works }, null, 2)}\n`
        })
    }
})

// ── the local profile ────────────────────────────────────────────────────────
//
// `DI_PROFILE=local` builds di.iiii for an artist's own machine: the program
// and the studio's own pieces, without the hosting furniture that only means
// anything on diiii.xyz. `DI_LOCAL_SLIM=1` alongside it builds the program
// ALONE — which is what `local` used to mean, and no longer does.
//
// Why it changed. The strip was measured and correct and it broke the one
// person it was built for: on the owner's own install, offline, /wcc answered
// "this piece lives on di-studio.xyz" and /wcc/logos/wcc.svg 404'd. An install
// that needs the internet to show you your own exhibition is not an offline
// install. Asked to choose, he said "we need full" — so full is the default
// and the small download is a flag someone asks for on purpose.
//
// What the studio's pieces cost, measured:
//   88 MB   algovrithm — 31 reels (80.6) and scan.glb (7.4)
//   25 MB   public/wcc — media for the WCC microsite (src/wccSite)
//   ~15 MB  di.iiii itself: js, wasm, css, fonts, draco, basis, vendor
//
// Everything below is what DI_LOCAL_SLIM=1 does, unchanged.
//
// The reels are NOT pulled in by the algovrithm route. assetLibrary.js globs
// its own assets/ folder eagerly, and raw/director/pieces.js imports that glob
// — so the media bin rides in the main graph via the Raw director, a general
// tool, and is emitted whether or not anything ever renders the piece. That is
// why deleting .mp4 files after the build (the old --lean) was the only thing
// that appeared to work, and why it had to print "this surface will show
// missing media": it cut the files out from under a graph that still referred
// to them.
//
// This cuts at the seams the code already has instead:
//   the glob                → nothing to emit
//   the piece's asset URLs  → nothing to fetch
//   the piece's entry point → nothing to mount, so nothing looks broken
//
// The hosted build is untouched — no flag, no change. And a cut that misses is
// an error, never a quiet full-size build: the transform below refuses rather
// than shipping 88 MB while reporting success.
//
// The decisions themselves are data, in src/works/buildProfile.js, so they can
// be asserted without paying for a build — src/works/localProfile.test.js.
const BUILD_PROFILE = resolveBuildProfile(process.env)
const LOCAL_PROFILE = BUILD_PROFILE.local
const LOCAL_SLIM = BUILD_PROFILE.slim

// A real file, not a virtual module: it needs the router, the works registry
// and the preview protocol, and a component that lives in the tree can be
// linted, tested and read. Nothing imports it — the resolve below is its only
// door, so the hosted build never carries it.
const HOSTED_PIECE_STUB = path.resolve(ROOT_DIR, 'src/works/HostedPieceStub.jsx')
const HOSTED_ASSET_STUB = '\0di-local:hosted-asset'

// Which entry points and asset directories belong to a work rather than to the
// program — read from the works registry, never typed here.
//
// This used to be a hand-written list of three paths, which meant the offline
// build only knew about the works someone had remembered to tell it about. A
// new work would have rejoined every artist's download in silence, with the
// pack log still saying "local profile". One registry, two readers.
const HOSTED_PIECE_ENTRIES = BUILD_PROFILE.stubEntries
const HOSTED_ASSET_DIRS = BUILD_PROFILE.stubAssetDirs.map((dir) => dir.replace(/^src\//, ''))

// public/ under a local profile: an include-list, still — the program's own
// directories, plus each work's own when the works are in this build. The list
// and the reasoning live in src/works/buildProfile.js; a work's directory is
// never typed here, it comes from the registry.
const LOCAL_PUBLIC_INCLUDE = BUILD_PROFILE.publicInclude || []
const LOCAL_PUBLIC_EXCLUDE = BUILD_PROFILE.publicExclude

const localPublicDirPlugin = () => ({
    name: 'di-local-public-dir',
    apply: 'build',
    async writeBundle(options) {
        const outDir = options.dir || path.resolve(ROOT_DIR, 'dist')
        const from = path.resolve(ROOT_DIR, 'public')
        for (const name of LOCAL_PUBLIC_INCLUDE) {
            if (LOCAL_PUBLIC_EXCLUDE.includes(name)) {
                this.error(`di-local-public-dir: public/${name} belongs to a work (src/works/works.js) and cannot be part of a local build.`)
            }
            const source = path.join(from, name)
            if (!fs.existsSync(source)) {
                this.error(`di-local-public-dir: public/${name} is gone. Update the include list — do not ship a build missing it.`)
            }
            fs.cpSync(source, path.join(outDir, name), { recursive: true })
        }
    }
})

const localProfilePlugin = () => ({
    name: 'di-local-profile',
    enforce: 'pre',
    apply: 'build',

    async resolveId(source, importer, options) {
        if (!importer) return null
        const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
        if (!resolved) return null
        const id = resolved.id.split('\\').join('/')
        if (HOSTED_ASSET_DIRS.some((dir) => id.includes(`/src/${dir}/`))) return HOSTED_ASSET_STUB
        if (HOSTED_PIECE_ENTRIES.some((entry) => id.endsWith(`/${entry}`))) return HOSTED_PIECE_STUB
        return null
    },

    load(id) {
        if (id === HOSTED_ASSET_STUB) return 'export default ""\n'
        return null
    },

    // The eager glob is the whole media bin, and it is reached from the Raw
    // director rather than from the piece. Emptying it here leaves every
    // helper in that module intact and gives the panel an empty bin, which is
    // the truth about this build.
    transform(code, id) {
        if (!id.split('\\').join('/').endsWith('/src/algoVrithm/assetLibrary.js')) return null
        const glob = /const ASSET_MODULES = import\.meta\.glob\([\s\S]*?\n\}\)/
        if (!glob.test(code)) {
            // Silence here would ship the full-size artifact and report
            // success — the one failure mode this profile exists to prevent.
            this.error('di-local-profile: assetLibrary.js no longer matches the glob this profile removes. Update vite.config.js — do not ship.')
        }
        return { code: code.replace(glob, 'const ASSET_MODULES = /* DI_PROFILE=local */ {}'), map: null }
    }
})

// `virtual:kit-versions` — the version of every npm package, as the lock files
// resolve it, for the "What we use" table on /tools (src/kit/kitStack.js).
//
// The table used to carry each version by hand, and kitCatalogue.test.js failed
// any change that moved one — so every Dependabot bump failed CI by design until
// someone edited the table (2026-10-05: eight bumps stuck, e.g. "dotenv: installed
// 18.0.4, table says 18.0.3"). Reading the lock files during the build makes the
// printed version the one this revision installs, by construction. The lock
// files, not node_modules: they are committed, so a Docker build, CI and a fresh
// clone all have them, and a bump rewrites them in the same change.
const kitVersionsPlugin = () => {
    const VIRTUAL_ID = 'virtual:kit-versions'
    const RESOLVED_ID = `\0${VIRTUAL_ID}`
    // Exactly the packages the table names (`npm:` / `server: true` in kitStack.js,
    // read with acorn, as node-anatomy reads its sources — never regexed), each as
    // its lock file resolves it at the top level: what `import 'x'` gets. Some are
    // not direct dependencies (zod comes with the MCP SDK). All ~750 installed
    // packages would put ~25 KB on /tools for 37 rows.
    const tablePackages = async (root) => {
        const { Parser } = await import('acorn')
        const source = fs.readFileSync(path.join(root, 'src', 'kit', 'kitStack.js'), 'utf8')
        const ast = Parser.parse(source, { ecmaVersion: 'latest', sourceType: 'module' })
        const found = []
        const visit = (node) => {
            if (!node || typeof node.type !== 'string') return
            if (node.type === 'ObjectExpression') {
                const prop = (key) => node.properties.find((p) => p.type === 'Property' && (p.key.name ?? p.key.value) === key)?.value
                const npm = prop('npm')
                if (npm?.type === 'Literal' && typeof npm.value === 'string') {
                    found.push({ name: npm.value, server: prop('server')?.value === true })
                }
            }
            for (const value of Object.values(node)) {
                if (Array.isArray(value)) value.forEach(visit)
                else if (value && typeof value === 'object') visit(value)
            }
        }
        visit(ast)
        return found
    }
    const lockPackages = (dir) => {
        const lockFile = path.join(dir, 'package-lock.json')
        return fs.existsSync(lockFile) ? JSON.parse(fs.readFileSync(lockFile, 'utf8')).packages || {} : {}
    }
    return {
        name: 'kit-versions',
        resolveId(id) {
            return id === VIRTUAL_ID ? RESOLVED_ID : null
        },
        async load(id) {
            if (id !== RESOLVED_ID) return null
            const root = path.dirname(fileURLToPath(import.meta.url))
            const locks = { client: lockPackages(root), server: lockPackages(path.join(root, 'serverXR')) }
            const versions = { client: {}, server: {} }
            for (const { name, server } of await tablePackages(root)) {
                const side = server ? 'server' : 'client'
                const version = locks[side][`node_modules/${name}`]?.version
                if (version) versions[side][name] = version
            }
            return `export default ${JSON.stringify(versions)}`
        },
        configureServer(server) {
            // A row added to the table, or a lock file rewritten by an install,
            // shows its version without restarting the dev server.
            const sources = ['src/kit/kitStack.js', 'package-lock.json', 'serverXR/package-lock.json']
                .map((file) => path.join(server.config.root, file))
            server.watcher.add(sources)
            server.watcher.on('change', (file) => {
                if (!sources.includes(file)) return
                const module = server.moduleGraph.getModuleById(RESOLVED_ID)
                if (module) server.moduleGraph.invalidateModule(module)
            })
        }
    }
}

// `virtual:node-anatomy` — where every node type's code lives, as line ranges
// the "what is it made of" sheet slices real source by.
//
// This used to be a committed nodeAnatomy.generated.js kept honest by a CI diff
// (`check:node-anatomy`). The artifact was correct and the check worked; the
// problem was that a file keyed by line number changes whenever any of the
// three measured files changes, so it landed in 10 of 13 wave diffs as a pure
// conflict — never a line anyone reviewed, always a rebase to redo. Measuring
// during the build that ships the code removes both the conflict and the whole
// staleness class: the manifest and the source it points into are the same
// revision by construction, so there is nothing left to check.
//
// The measurement is still acorn, still in scripts/node-anatomy-lib.mjs, and
// still never a pattern-match in the browser — only WHEN it runs has moved.
const nodeAnatomyPlugin = () => {
    const VIRTUAL_ID = 'virtual:node-anatomy'
    const RESOLVED_ID = `\0${VIRTUAL_ID}`
    return {
        name: 'node-anatomy-manifest',
        resolveId(id) {
            return id === VIRTUAL_ID ? RESOLVED_ID : null
        },
        async load(id) {
            if (id !== RESOLVED_ID) return null
            // Imported here rather than at the top of the config: buildManifest
            // pulls in the node registry, and the config must stay loadable
            // without evaluating app code.
            const { buildManifest, renderManifestModule } = await import('./scripts/node-anatomy-lib.mjs')
            return renderManifestModule(await buildManifest())
        },
        configureServer(server) {
            // Without this a running dev server keeps serving the line numbers
            // it measured at startup — the same silent staleness the CI check
            // existed to catch, just shorter-lived.
            // 'add' as well as 'change': migrating a type out of the switch
            // CREATES its colocated runtime, and that is the edit most worth
            // seeing without a restart.
            const reMeasure = (file) => {
                if (!isMeasuredFile(file)) return
                const module = server.moduleGraph.getModuleById(RESOLVED_ID)
                if (module) server.moduleGraph.invalidateModule(module)
            }
            server.watcher.on('change', reMeasure)
            server.watcher.on('add', reMeasure)
        }
    }
}

const stubXrEmulatorPlugin = () => ({
    name: 'stub-xr-emulator',
    enforce: 'pre',
    resolveId(id, importer) {
        if (id && id.endsWith('/@pmndrs/xr/dist/emulate.js')) {
            return XR_EMULATE_STUB
        }
        if (id === './emulate.js' && importer) {
            const normalizedImporter = importer.split('\\').join('/')
            if (normalizedImporter.includes('/node_modules/@pmndrs/xr/dist/store.js')) {
                return XR_EMULATE_STUB
            }
        }
        return null
    }
})

// Let the algovrithm director panel write its edits back into
// src/algoVrithm/sequences/index.js, which is that space's source of truth.
//
// The panel has always been a cutting room with no save: it edits a draft, the
// piece renders from the draft, and the author copies formatted source back
// into the file by hand. That was fine while the edit list was short and it is
// not fine now — the array carries a couple of hundred lines of reasoning about
// why each number is what it is, so the generated-source route means choosing
// between saving your edits and keeping the notes.
//
// So this writes IN PLACE, via patchEditListSource: fields that changed are
// rewritten, every other byte in the file is left alone. See that module for
// why it compares values rather than regenerating text.
//
// DEV ONLY, and structurally so rather than by a runtime check — `apply:
// 'serve'` means the plugin is not part of a production build at all, so there
// is no endpoint to reach in anything that ships.
//
// The director became a general tool in 2026-08-05 and can now edit more than
// one piece, so the request names WHICH piece. It still never names a path:
// the browser sends an id, the id is looked up in this table, and an id that
// is not in it is refused. Accepting a path from the request instead would
// turn the dev server into an arbitrary file write, which is exactly what the
// original single-path version was careful to avoid — adding pieces must not
// quietly give that up.
const algoVrithmSavePlugin = () => {
    const EDIT_LISTS = {
        algovrithm: path.resolve(ROOT_DIR, 'src/algoVrithm/sequences/index.js')
    }

    return {
        name: 'algovrithm-save-edit-list',
        apply: 'serve',
        configureServer(server) {
            server.middlewares.use('/__algovrithm/edit-list', (request, response, next) => {
                if (request.method !== 'POST') return next()

                const reply = (status, body) => {
                    response.statusCode = status
                    response.setHeader('Content-Type', 'application/json')
                    response.end(JSON.stringify(body))
                }

                let body = ''
                request.on('data', (chunk) => { body += chunk })
                request.on('end', async () => {
                    try {
                        const { piece, sequences, baseline } = JSON.parse(body)
                        if (!Array.isArray(sequences)) {
                            return reply(400, { ok: false, reason: 'no sequences in the request' })
                        }

                        // Own-property lookup: a piece id of `constructor` or
                        // `__proto__` would otherwise resolve to something off
                        // Object.prototype rather than missing.
                        const editListPath = Object.prototype.hasOwnProperty.call(EDIT_LISTS, piece)
                            ? EDIT_LISTS[piece]
                            : null
                        if (!editListPath) {
                            return reply(400, { ok: false, reason: `unknown piece ${JSON.stringify(piece)}` })
                        }

                        // Imported through Vite rather than with a bare import so
                        // the module resolves the same way it does in the app.
                        const { patchEditListSource } = await server.ssrLoadModule(
                            '/raw/director/editListSource.js'
                        )

                        const source = fs.readFileSync(editListPath, 'utf8')
                        const result = patchEditListSource(source, sequences, baseline ?? [])
                        if (!result.ok) return reply(422, result)

                        if (result.source === source) {
                            return reply(200, { ok: true, changed: false })
                        }

                        fs.writeFileSync(editListPath, result.source, 'utf8')
                        return reply(200, { ok: true, changed: true })
                    } catch (error) {
                        return reply(500, { ok: false, reason: String(error?.message || error) })
                    }
                })
            })
        }
    }
}

// Resolve a path to auto-open in the browser.
// Opt in with VITE_OPEN_SPACE (e.g. "main" or your space slug) or VITE_OPEN_PATH (e.g. "/my-space").
// Without either set, `npm run dev` stays headless — use `npm run dev:browser` to launch one.
const resolveOpenPath = () => {
    const space = process.env.VITE_OPEN_SPACE?.trim()
    const path = process.env.VITE_OPEN_PATH?.trim()
    if (path) return path.startsWith('/') ? path : `/${path}`
    if (space) return `/${space}`
    return null
}

export default {
    root: 'src/',
    // An include-list, not a delete-list: under the local profile the public
    // directory is copied by localPublicDirPlugin, which names what a copy of
    // the program needs (PROGRAM_PUBLIC_DIRS in src/works/buildProfile.js)
    // plus each work's own media, and therefore cannot silently start shipping
    // whatever gets dropped into public/ next. The same list cannot silently
    // drop it either: src/works/localProfile.test.js fails on an entry of
    // public/ that is neither in the list nor named there as left out.
    publicDir: LOCAL_PROFILE ? false : '../public/',
    envDir: '../',
    // Keep the dep-optimizer cache in the WORKTREE, not in node_modules.
    //
    // Worktrees symlink node_modules back to the main checkout (cheap, no
    // reinstall), so vite's default `node_modules/.vite` is one shared
    // directory for every server on this machine. Two dev servers then
    // re-optimize into each other: the second run rewrites the chunk files
    // while the first still serves entry modules pointing at the old chunk
    // names. `@react-three/fiber` resolved to the pre-swap chunk and
    // `@react-three/xr` to the post-swap one - two live copies of R3F, two
    // React contexts, and every Canvas died with "R3F: Hooks can only be
    // used within the Canvas component!" on a page that had not changed.
    // ROOT_DIR is this file's own directory, so each worktree gets its own.
    cacheDir: path.resolve(ROOT_DIR, '.vite-cache'),
    define: {
        __APP_VERSION__: JSON.stringify(APP_VERSION),
        __APP_GIT_BRANCH__: JSON.stringify(APP_GIT_BRANCH),
        __APP_GIT_COMMIT__: JSON.stringify(APP_GIT_COMMIT),
        // Which works are actually in THIS artifact. The front door used to
        // hide its exhibition row on any local install, on the reasoning that
        // the works were not in the download — true then, wrong now, and it
        // was never the same question. A build fact belongs to the build.
        __DI_WORKS__: JSON.stringify(BUILD_PROFILE.works)
    },
    resolve: {
        alias: {
            // Disable XR emulator/dev UI (removes SES + styled-components overhead in production bundles).
            '@pmndrs/xr/dist/emulate.js': XR_EMULATE_STUB
        }
    },
    plugins:
    [
        // DI_PROFILE=local — di.iiii for an artist's own machine: the program
        // and the works, without diiii.xyz's hosting furniture.
        ...(LOCAL_PROFILE ? [localPublicDirPlugin()] : []),
        // …and DI_LOCAL_SLIM=1 on top of it — the program alone. This is the
        // plugin that cuts the works out, so on a plain local build it is not
        // installed at all rather than installed and inert.
        ...(LOCAL_SLIM ? [localProfilePlugin()] : []),

        stubXrEmulatorPlugin(),
        lightMirrorDevPlugin(),
        lightEngineDevPlugin(),
        // Restart server on static/public file change
        restartOnPublicChangePlugin(),

        // virtual:node-anatomy — measured from the sources, never committed
        nodeAnatomyPlugin(),

        // virtual:kit-versions — the /tools stack table's versions, from the lock files
        kitVersionsPlugin(),

        // Publish install.sh / install.ps1 as /get.sh and /get.ps1
        emitInstallScriptsPlugin(),

        // dist/sitemap.xml — every article, room and public page (G25/G27/G28)
        emitSitemapPlugin(),

        // dist/build-profile.json — which of the three shapes this dist is
        emitBuildProfilePlugin(),

        // dist/llms-full.txt — llms.txt plus the whole wiki. Hosted only, like
        // llms.txt itself: it names diiii.xyz, which a laptop install is not.
        ...(LOCAL_PROFILE ? [] : [llmsFullPlugin({ rootDir: ROOT_DIR })]),

        // Save from the algovrithm director panel (dev only)
        algoVrithmSavePlugin(),

        // React support
        react(),

        // .js file support as if it was JSX
        {
            name: 'load+transform-js-files-as-jsx',
            async transform(code, id)
            {
                if (!id.match(/src\/.*\.js$/))
                    return null

                return transformWithEsbuild(code, id, {
                    loader: 'jsx',
                    jsx: 'automatic',
                });
            },
        },
    ],
    server:
    {
        host: true, // Open to local network and display URL
        // Published pages render inside srcdoc iframes, whose origin is `null`, so
        // their @font-face requests to /fonts/* are cross-origin. Caddy answers
        // them with `access-control-allow-origin: *` on the dev tier and prod; without
        // the same header here, every thumbnail on a local /spaces fell back to a
        // system font and the console filled with CORS errors (seen 2026-09-06).
        headers: { 'Access-Control-Allow-Origin': '*' },
        // HTTPS, opt-in via `npm run dev:xr`. Only needed to reach the dev
        // server from a VR HEADSET: WebXR requires a secure context, so a
        // standalone headset cannot use the plain-http LAN address — WebXR is
        // switched off there and no Enter VR button can exist. Plain `npm run
        // dev` is unchanged and stays on http.
        // See scripts/dev-xr-cert.mjs for why this rather than a tunnel.
        https: DEV_XR_HTTPS ? { key: fs.readFileSync(XR_KEY_PATH), cert: fs.readFileSync(XR_CERT_PATH) } : undefined,
        // Vite rejects requests whose Host header it does not recognise, which
        // a tunnel's hostname is. Needed to reach the dev server from a VR
        // headset: WebXR requires a secure context, so a headset browser cannot
        // use the LAN IP over plain http and has to come in over https.
        //
        // Scoped to the tunnel domain rather than `true` — allowing any host
        // re-opens the DNS-rebinding hole this check exists to close.
        allowedHosts: ['.trycloudflare.com'],
        // Headless by default (`npm run dev`). DEV_BROWSER=1 hands browser-opening to
        // dev-stack.mjs (a wiped Chromium profile) instead; VITE_OPEN_SPACE/VITE_OPEN_PATH
        // opt in to Vite's own auto-open for a plain `npm run dev`.
        open: (process.env.DEV_BROWSER || 'SANDBOX_URL' in process.env || 'CODESANDBOX_HOST' in process.env) ? false : (resolveOpenPath() ?? false),
        port: 5173,
        // A second dev stack must fail instead of drifting to 5174. Vite's HMR
        // direct fallback still targets the configured port, which otherwise
        // leaves the browser loading over 5174 while reconnecting to 5173.
        strictPort: true,
        // xfwd on every entry: this proxy re-originates each request from
        // loopback, and host: true puts it on the wifi. Without X-Forwarded-For
        // the backend's "this machine only" guards (agent runs, work status,
        // device routes) saw every phone as 127.0.0.1. The backend trusts the
        // header only from loopback (serverXR/src/proxyTrust.js).
        proxy: {
            '/serverXR': {
                target: DEV_PROXY_API_TARGET,
                changeOrigin: true,
                xfwd: true,
                ws: true
            },
            // The one context at the caller's level (serverXR/src/aiContext.js), as
            // nginx sends it on the hosted tiers.
            '^/ai/context$': {
                target: DEV_PROXY_API_TARGET,
                changeOrigin: true,
                xfwd: true,
                rewrite: (path) => `/serverXR${path}`
            },
            // The lighting desk lives on the backend at /light (app-level, no /serverXR
            // prefix) — its interface is plain files the desk serves itself.
            //
            // BOTH OF THESE ARE ANCHORED REGEXES, not plain prefixes, and that is not
            // tidiness. A plain '/ndi' key matches by PREFIX, so in dev it also swallowed
            // every address that merely STARTS with those letters — a space called
            // `ndi2-test` opened as Express's "Cannot GET /ndi2-test/map/wall" instead of
            // the mapper's desk, and `/lighthouse` would go the same way. Express does not
            // behave like this (`app.use('/ndi')` matches /ndi and /ndi/… and nothing
            // else), so the two tiers disagreed and only dev was wrong. Seen 2026-09-20,
            // on the first space made to test the NDI® source kind.
            '^/light(/|$)': {
                target: DEV_PROXY_API_TARGET,
                changeOrigin: true,
                xfwd: true
            },
            // NDI® in — the same shape: serverXR answers /ndi itself on a local install
            // (serverXR/src/routes/ndiRoutes.js).
            '^/ndi(/|$)': {
                target: DEV_PROXY_API_TARGET,
                changeOrigin: true,
                xfwd: true
            },
            // The lasers — the same shape: serverXR answers /laser itself on a local install
            // (serverXR/src/routes/laserRoutes.js). Without this a dev page's Laser Out and the
            // room's laser view got index.html back and read "no laser server here".
            '^/laser(/|$)': {
                target: DEV_PROXY_API_TARGET,
                changeOrigin: true,
                xfwd: true
            },
            // OSC — the same shape: serverXR answers /osc itself on a local install
            // (serverXR/src/routes/oscRoutes.js), the OSC In and OSC Out nodes' UDP.
            '^/osc(/|$)': {
                target: DEV_PROXY_API_TARGET,
                changeOrigin: true,
                xfwd: true
            },
            // Live AI — a WebSocket to the image model on this machine, relayed by
            // serverXR (serverXR/src/liveAi/relay.js). Anchored like /ndi above.
            '^/liveai(/|$)': {
                target: DEV_PROXY_API_TARGET,
                changeOrigin: true,
                xfwd: true,
                ws: true
            },
            // What di.iiii tells a language model: /llms.txt, /llms-full.txt (a 404)
            // and /ai/*.md, answered by serverXR (serverXR/src/aiPublic.js), as nginx
            // sends them on the hosted tiers. Anchored like /ndi above; /ai/setup is
            // a page of the app and stays here.
            '^/(llms\\.txt|llms-full\\.txt)$|^/ai(/(?!setup/?$)|$)': {
                target: DEV_PROXY_API_TARGET,
                changeOrigin: true,
                xfwd: true,
                rewrite: (path) => `/serverXR${path}`
            },
            // Project documents store asset/API URLs as bare `/api/...` (no
            // `/serverXR` prefix) because in production Express serves both
            // frontend and API from one origin, mounted at APP_BASE_PATH. In
            // dev, Vite (5173) and the backend (4000, mounted at /serverXR)
            // are different origins, so without this entry bare `/api/*`
            // requests hit Vite's SPA fallback instead of the backend --
            // image/model asset fetches silently get back HTML. The backend
            // itself only answers under /serverXR/api/*, so the prefix has
            // to be added back on the way through, not just forwarded as-is.
            // /api/light-engine is this server's own (lightEngineDevPlugin). Matched here too, its WebSocket
            // was answered twice and the browser dropped the line.
            '^/api/(?!light-engine/)': {
                target: DEV_PROXY_API_TARGET,
                changeOrigin: true,
                xfwd: true,
                ws: true,
                rewrite: (path) => `/serverXR${path}`
            }
        }
    },
    build:
    {
        outDir: '../dist', // Output in the dist/ folder
        emptyOutDir: true, // Empty the folder first
        sourcemap: false,
        // 3D dependencies are large; raise warning threshold so CI stays clean.
        chunkSizeWarningLimit: 2000,
        modulePreload: {
            // Vite's own heuristic modulepreloads any chunk shared by enough
            // lazy routes from the root index.html itself -- three-vendor,
            // vendor, and gsap-vendor all qualify (nearly every route needs
            // three.js) and were confirmed via a real build to be eagerly
            // modulepreloaded from index.html even after the entry chunk's own
            // hard import of three-vendor was removed (2026-07-17 perf audit).
            // Filter them out of the HTML-level preload list only -- the
            // per-route preload lists used by each React.lazy() call (hostType
            // 'js') are untouched, so a route that actually needs three.js
            // still prefetches it the moment that route's own dynamic import
            // fires, just not from the very first paint.
            resolveDependencies: (filename, deps, { hostType }) => {
                if (hostType !== 'html') return deps
                // react-vendor (the React runtime itself) and app-runtime/
                // rolldown-runtime (tiny, genuinely needed to boot at all) stay.
                // Only the large, route-specific vendor bundles are deferred.
                return deps.filter((dep) => !/\/(three-vendor|vendor|gsap-vendor)-/.test(dep))
            }
        },
        rollupOptions: {
            output: {
                manualChunks(id) {
                    const normalizedId = id.split('\\').join('/')

                    // Vite/rolldown's internal dynamic-import preload helper (used to
                    // wrap EVERY React.lazy()/import() call in the app) is a virtual
                    // module, not a node_modules package, so the check below never
                    // classified it -- rolldown's own chunking then co-located it
                    // inside 'three-vendor', making that ~425KB-gzipped chunk a real
                    // static dependency of the entry chunk and eagerly
                    // modulepreloaded on every route, including ones with no 3D at
                    // all (confirmed via a real build + inspecting index.html's
                    // modulepreload list and the entry chunk's import statements;
                    // 2026-07-17 perf audit). Giving it its own tiny chunk keeps it
                    // out of three-vendor without touching three-vendor's own
                    // internal grouping (splitting THAT causes real cross-chunk TDZ
                    // crashes, see the comment below -- do not go there).
                    if (normalizedId.includes('vite/preload-helper')) return 'app-runtime'

                    if (!normalizedId.includes('node_modules/')) return

                    const parts = normalizedId.split('node_modules/')[1].split('/')
                    const pkg = parts[0].startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]

                    // All three.js ecosystem packages in one chunk.
                    // Must include ALL packages that import three (drei peer deps like
                    // detect-gpu, maath, camera-controls, @monogrid/gainmap-js,
                    // @react-spring/three) to avoid cross-chunk TDZ crashes
                    // from circular initialization order.
                    if (
                        pkg === 'three'
                        || pkg === 'three-mesh-bvh'
                        || pkg === 'three-stdlib'
                        || pkg.startsWith('@react-three/')
                        || pkg.startsWith('@react-spring/')
                        || pkg.startsWith('troika-')
                        || pkg === 'meshoptimizer'
                        || pkg === 'meshline'
                        || pkg === 'r3f-perf'
                        || pkg.startsWith('@pmndrs/')
                        || pkg.startsWith('@iwer/')
                        || pkg === 'iwer'
                        || pkg === 'camera-controls'
                        || pkg === 'detect-gpu'
                        || pkg === 'maath'
                        || pkg === '@monogrid/gainmap-js'
                    ) return 'three-vendor'

                    if (pkg === 'react' || pkg === 'react-dom') return 'react-vendor'

                    // react-router-dom is imported at RootApp.jsx's top level (routing
                    // has to exist before anything can render), so it's a genuine,
                    // unavoidable eager dependency of the entry -- but left in the
                    // generic 'vendor' bucket below, that forced MUI/emotion (only
                    // needed once AuthGate actually renders) to ride along eagerly
                    // too, since manualChunks merges everything mapped to the same
                    // name into one chunk regardless of why each piece is reachable.
                    // Its own chunk keeps the two decoupled (2026-07-17 perf audit).
                    if (pkg === 'react-router-dom' || pkg === 'react-router' || pkg === '@remix-run/router') return 'router-vendor'

                    if (pkg === 'jszip' || pkg === 'idb-keyval') return 'utils-vendor'

                    // gsap is only ever imported by the lazy-loaded wcc route
                    // (WccExperience.jsx / wccSite/landing/LandingPage.jsx). Left in
                    // the 'vendor' catch-all below, it gets merged into the SAME
                    // chunk as eagerly-loaded deps (e.g. MUI via AuthGate), which
                    // drags gsap into every route's eager load too. Giving it its
                    // own chunk name lets it stay lazy, loaded only when the wcc
                    // route actually mounts (2026-07-17 perf audit).
                    if (pkg === 'gsap') return 'gsap-vendor'

                    // CodeMirror 6 + its lezer parsers are only imported by the code window's
                    // editor (panels/CodeMirrorBox.jsx, React.lazy). In the 'vendor' catch-all
                    // it added ~495 KB to the chunk every route loads (measured, S18 2026-10-29);
                    // its own chunk loads only when a code file is opened.
                    if (pkg.startsWith('@codemirror/') || pkg.startsWith('@lezer/') || pkg === 'style-mod' || pkg === 'w3c-keyname' || pkg === 'crelt' || pkg === '@marijn/find-cluster-break') return 'codemirror-vendor'

                    // One helper file, @babel/runtime/helpers/esm/extends.js, is
                    // shared by drei (three-vendor) and MUI (vendor). Left to the
                    // catch-all, rolldown seated it inside three-vendor, so the
                    // generic vendor chunk imported three-vendor and EVERY route
                    // — /tools, /wiki, /login, /terms — fetched three.js (452 KB
                    // gzip) to render a page with no 3D on it. Measured on
                    // 2026-09-28 with scripts/kit-first-load.mjs: /tools 872 KB
                    // on the wire with three.js, 420 KB without. Its own chunk
                    // is a few hundred bytes and belongs to neither side.
                    if (pkg === '@babel/runtime') return 'babel-runtime'

                    return 'vendor'
                }
            }
        }
    },
    test:
    {
        include: [
            '**/*.{test,spec}.{js,jsx}',
            '../serverXR/src/**/*.{test,spec}.js',
            // Vitest's root is src/, so anything outside it needs naming
            // explicitly — same reason serverXR is listed above. Without this a
            // test file under scripts/ is silently never collected, which is
            // worse than having no test at all: it looks covered and is not.
            '../scripts/**/*.{test,spec}.{js,mjs}',
            '../shared/**/*.{test,spec}.{js,mjs}',
            '../sdk/**/*.{test,spec}.{js,mjs}',
            '../spaces/**/*.{test,spec}.{js,mjs}',
            '../services/**/*.{test,spec}.{js,mjs}'
        ],
        environment: 'jsdom',
        setupFiles: './setupTests.js',
        globals: true,
        // Half the cores, not vitest's run-mode default of all-but-one: on the
        // 16-thread dev laptop two sessions' runs at once put 33 processes on
        // the CPU (measured 2026-09-28, PR notes). `--maxWorkers` or
        // VITEST_MAX_WORKERS still override; CI keeps vitest's default.
        maxWorkers: process.env.CI ? undefined : '50%'
    }
}
