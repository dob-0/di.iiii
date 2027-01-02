import { readFileSync, writeFileSync } from 'node:fs'
import { env } from 'node:process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { WIKI_ARTICLES } from './wiki/wikiContent.js'
import { NODE_TYPES } from './project/nodeRegistry.js'

// ONE WORD, ONE MEANING — the executable half of docs/ai/vocabulary.md.
//
// The audit of 2026-08-19 found the product calling one thing four names and
// four things one name: an *entity* in the Inspector was an *object* in the
// wiki, a *workspace* was the canvas here and the whole space there, `Beta`
// named a lane deleted in August, and `di.i` — the retired name — was still on
// the page. None of that fails a build. Copy rots silently, which is exactly
// why it rots: the only thing that ever noticed was a person reading the
// screen, and by then it had been wrong for months.
//
// So the dictionary is a test. It governs STRINGS A PERSON CAN READ and
// nothing else. Type ids, op names, document keys, CSS classes, route segments
// and filenames are deliberately out of scope — `space` alone appears 5,607
// times in source, renaming it would buy nothing, and a guard that touched
// identifiers would be deleted the first week. The two sets barely overlap:
// roughly 200 sentences carry the whole user-facing vocabulary.
//
// Three deliberate limits, so this stays a guard and not a nuisance:
//
//   1. Six banned words, not the contract's full list. The contract also bans
//      `scene`, `surface`, `chrome`, `seed` and `V1` — but those are live
//      identifiers (`presentation-scene`, `raw-graph-surface`, `--raw-bottom-
//      chrome`, `dii.seed.`), and a text scan cannot tell a class name from a
//      sentence. The six below appear in this codebase ONLY as copy, so a hit
//      is a real hit. Adding a seventh means first proving the same.
//   2. A curated file list, not a glob. A new copy-carrying file is added here
//      by hand, in the change that adds it.
//   3. Every exception is an ALLOWLIST row with a reason, and a row that stops
//      matching FAILS — so the list cannot quietly outlive its excuse.

const srcDir = dirname(fileURLToPath(import.meta.url))
const repoDir = join(srcDir, '..')

// From the contract's "Banned in user-visible strings" table. `use` is what the
// failure message tells the next person to write instead.
const BANNED = [
    { word: 'entity', pattern: /\bentit(y|ies)\b/i, use: 'object' },
    { word: 'Beta', pattern: /\bBeta\b/, use: 'nothing — the lane was deleted 2026-08-06' },
    { word: 'lane', pattern: /\blanes?\b/i, use: 'the thing itself' },
    { word: 'workspace', pattern: /\bworkspaces?\b/i, use: 'canvas (the surface) · space (the place) · layout (Studio\'s panels)' },
    // Capital R only: `src/raw/`, `/main/raw` and "raw JSON" are fine, the
    // proper noun is not. `RawEditor` has no word break after Raw, so an
    // identifier written into a string cannot trip this.
    //
    // The node canvas is called Nodes (2026-09-23). The walk of 2026-09-22
    // found it named "Raw" on /tools and the local home and "Nodes" in the
    // surface bar — one tool, two names, one screen apart. The routes, the
    // `raw` keys and `src/raw/` do not move; only the name a person reads.
    { word: 'Raw', pattern: /\bRaw\b/, use: 'Nodes (the node canvas — its routes stay /raw)' },
    // The studio's signature, not the product's name: a person signs `Name — di.i`,
    // the platform is `di.iiii` (di-brand NAMING.md). Product copy names the
    // product, so `di.i` inside src/ is a slip. `di.iiii` is not a hit — the
    // lookahead stops it.
    { word: 'di.i', pattern: /\bdi\.i(?!i)/, use: 'di.iiii' },
    // `room` as a name for a thing inside di.iiii (the 3D place is a Scene; the place
    // that is yours is a space) was retired on 2026-08-19. Until 2026-11-04 this
    // matched capital "Room" only, so lowercase "the room", "rooms" and "a room page"
    // slipped through (measured that day: 205 live strings; 249 distinct once every match was counted). It is now case-insensitive.
    // "place it in your own room" is ordinary English about the room a visitor stands
    // in -- such a string gets an ALLOWLIST row with its reason, like any exception.
    // The 249 distinct strings that existed when the guard was widened are NOT silently
    // accepted: they are listed in src/copyVocabulary.room-baseline.json and the
    // guard fails on any string NOT in it (new copy) and on any baseline row whose
    // string is gone (the list only shrinks). Fix copy, then regenerate with
    // `UPDATE_VOCAB_BASELINE=1 npx vitest run src/copyVocabulary.test.js`.
    { word: 'Room', pattern: /\brooms?\b/i, baselined: true, use: 'Scene (the 3D place) · space (the place that is yours)' },
    // Retired 2026-09-16: "we have not staging anymore." The second tier is the
    // dev tier, at dev.diiii.xyz; its identifiers were renamed `dev` too.
    // Word-bounded, so `restaging` is not a hit, and a separator-joined token
    // (`cpanel-staging`) is dropped as code before this runs. An address inside a sentence ("open staging.di-studio.xyz") is a hit, on
    // purpose: copy names dev.diiii.xyz. A string that is ONLY the address reads
    // as code and is dropped, like any other dotted token.
    // Retired 2026-10-15: the room's render quality is Quality, Low / High. `Lite` alone (capital L, whole word) is a hit;
    // `Full` is too common an English word to ban alone, so only the pair `Full / Lite` (either order) is. The code keys
    // 'lite' / 'full' and ?quality=lite|full stay as aliases and are lower case, so they never trip this.
    { word: 'Lite', pattern: /\bLite\b|\bFull\s*\/\s*Lite\b/, use: 'Low / High (the room\'s Quality)' },
    { word: 'staging', pattern: /\bstaging\b/i, use: 'the dev tier (dev.diiii.xyz)' }
]

// Copy-carrying files, read as text. Everything a visitor, a guest or an owner
// reads on the way through the product: landing, hubs, editors, panels, the
// preferences pages, the published-page templates, the share cards, and the
// public README.
//
// NOT here, on purpose:
//   src/project/hooks/useOpHistory.js — its edit-history labels still read
//     "Workspace" and "Create entity" as of 2026-08-19. That file belonged to
//     no partition in the vocabulary pass and was left untouched rather than
//     edited blind. Add it to this list in the same change that fixes it.
//   README.md — the internal repo guide, written for agents, where `lane` and
//     `V1` are the architecture's own words. public-README.md is the one a
//     visitor lands on, and that one is guarded.
//   *.test.js(x) — a test asserting old copy is a broken test, not copy.
const COPY_FILES = [
    'public-README.md',
    'desktop/README.md',
    'desktop/src/main.js',
    'desktop/src/menu.js',
    'desktop/src/offline.html',
    'desktop/src/chrome/toolbar.html',
    'desktop/src/chrome/toolbar.js',
    'desktop/src/tabs.js',
    'desktop/src/diWindow.js',
    'desktop/src/screens.js',
    'serverXR/src/routes/ogRoutes.js',
    'src/index.html',
    'src/Menu.jsx',
    'src/RootApp.jsx',
    'src/pages/AiSetupPage.jsx',
    'docs/ai/public/setup.md',
    'src/pages/shoot/ShootPage.jsx',
    'src/SpaceSurfaceApp.jsx',
    'src/SpacesPanel.jsx',
    'src/ViewPanel.jsx',
    'src/components/AppSurfaceSwitch.jsx',
    'src/components/AuthGate.jsx',
    'src/components/EditorLayoutContainer.jsx',
    'src/components/EditorOverlays.jsx',
    'src/components/HomeDoors.jsx',
    'src/components/MobileEditorShell.jsx',
    'src/components/PreferencesPage.jsx',
    'src/components/WebglContextGuard.jsx',
    'src/components/preferences/AdminManageSection.jsx',
    'src/components/preferences/AgentsSection.jsx',
    'src/components/preferences/PreferencesShared.jsx',
    'src/hooks/useControlButtons.js',
    'src/hooks/useControlSections.js',
    'src/hooks/usePreferencesData.js',
    'src/hooks/useSceneActions.js',
    'src/hooks/useSpaceLabel.js',
    'src/hooks/useStatusItems.js',
    'src/landing/LandingPage.jsx',
    'src/landing/LocalHome.jsx',
    'src/pages/DeviceLoginPage.jsx',
    'src/landing/GuestAddressPanel.jsx',
    'src/pages/PrivacyPage.jsx',
    'src/pages/TermsPage.jsx',
    'src/pages/SpaceContentsPage.jsx',
    'src/project/doors.js',
    'src/project/shelves.js',
    'src/project/components/JamSheet.jsx',
    'src/project/components/JamSurface.jsx',
    'src/project/components/PublicProjectViewer.jsx',
    'src/project/entityPalette.js',
    'src/project/entityRegistry.js',
    'src/project/graph/examples/allNodesExample.js',
    'src/project/graph/nodeInspectorSections.js',
    'src/project/graph/studioNode.js',
    'src/project/jam/jamPresence.js',
    'src/project/nodeRegistry.js',
    'src/scan/ScanSurface.jsx',
    'src/scan/ar/ArScan.jsx',
    'src/raw/components/AgentRunPanel.jsx',
    'src/raw/components/CreatePanelWindow.jsx',
    'src/raw/components/DesktopWindow.jsx',
    'src/raw/components/KeeperPanelWindow.jsx',
    'src/raw/components/LaserOutPanelWindow.jsx',
    'src/raw/components/NodePalette.jsx',
    'src/raw/components/OutlinerPanelWindow.jsx',
    'src/raw/components/RawEditor.jsx',
    'src/raw/components/RawGraphSurface.jsx',
    'src/raw/components/RawHelpDialog.jsx',
    'src/raw/components/RawViewport.jsx',
    'src/raw/components/TextPanelWindow.jsx',
    'src/raw/components/WorkStatusPanel.jsx',
    'src/raw/components/WorldPanelWindow.jsx',
    'src/raw/director/DispersionPanel.jsx',
    'src/raw/utils/dropAsset.js',
    'src/raw/utils/rawGuide.js',
    'src/studio/components/SpaceHub.jsx',
    'src/studio/components/StudioCodeSpaceDirector.jsx',
    'src/studio/components/StudioControlCluster.jsx',
    'src/studio/components/StudioCueStrip.jsx',
    'src/studio/components/StudioEditor.jsx',
    'src/studio/components/StudioGraphSurface.jsx',
    'src/studio/components/StudioHub.jsx',
    'src/studio/components/StudioInspector.jsx',
    'src/studio/components/StudioProjectsPanel.jsx',
    'src/studio/components/StudioQuickInsert.jsx',
    'src/studio/components/StudioShell.jsx',
    'src/studio/components/StudioShellPanels.jsx',
    // Its panels moved one file per window into panels/ (2026-10-29, slice S08); the copy scan follows them.
    'src/studio/components/panels/ActivityPanel.jsx',
    'src/studio/components/panels/AssetsPanel.jsx',
    'src/studio/components/panels/CodeEditorArea.jsx',
    'src/studio/components/panels/FilesPanel.jsx',
    'src/studio/components/panels/HistoryPanel.jsx',
    'src/studio/components/panels/LibraryPanel.jsx',
    'src/studio/components/panels/PanelHeader.jsx',
    'src/studio/components/panels/PopoutDialog.jsx',
    'src/studio/components/panels/ProjectPanel.jsx',
    'src/studio/components/panels/ProjectSections.jsx',
    'src/studio/components/panels/PublishPanel.jsx',
    'src/studio/components/panels/StructurePanel.jsx',
    'src/studio/components/panels/TimelinePanel.jsx',
    'src/studio/components/panels/fields.jsx',
    'src/studio/components/StudioViewportLayout.jsx',
    'src/studio/components/StudioWorldSurface.jsx',
    'src/studio/utils/assetFormats.js',
    'src/studio/utils/codeSpaces.js',
    'src/studio/utils/studioGuide.js',
    // The Kit at /tools names every tool and says what each is made of. Its
    // forerunner said "Raw" for the node canvas until 2026-09-23, beside a
    // surface bar that said Nodes, and was not on this list, so nothing
    // noticed. Same for LocalHome above.
    'src/kit/KitPage.jsx',
    'src/kit/KitPreview.jsx',
    'src/kit/kitCatalogue.js',
    'src/kit/kitStack.js',
    'src/utils/presentationTemplates.js',
    // Added 2026-10-21 with the brand-words pass, which fixed copy in each of them.
    'serverXR/src/lighting/ui/index.html',
    // The show desk (2026-10-31): one page for both desks, read by a person in a dark room.
    'serverXR/src/showDesk/ui/index.html',
    'serverXR/src/showDesk/ui/show.js',
    'src/AssetPanel.jsx',
    'src/WorldPanel.jsx',
    'src/hooks/useSceneArchiveIO.js',
    'src/rigbuild/ScenesDeck.jsx',
    'src/rigbuild/sheet.js'
]

// Survivors, each with the reason it survives. A row here is a decision on the
// record; a row that no longer matches anything is a lie, and fails below.
const ALLOWLIST = [
    {
        file: 'src/raw/components/RawEditor.jsx',
        string: '[local-workspace] save failed — browser storage is full or unavailable',
        why: 'console.error, not a sentence anyone reads in the product — `local-workspace` names the storage mode it reports on. The alert() one line down is the copy a person actually sees, and that one says canvas.'
    },
    {
        file: 'src/project/entityRegistry.js',
        string: 'entity',
        why: "generateId('entity') — an id prefix that lands in document keys, which the contract explicitly does not govern."
    }
]

// --- extraction -------------------------------------------------------------
//
// Two honest passes and no parser. Quoted string literals and JSX text nodes
// cover labels, aria-labels, titles, placeholders, toasts, errors and prose;
// a template literal with an interpolation in it is skipped rather than
// half-read. Anything that reads as an identifier — `raw-graph-surface`,
// `application/x-dii-entity`, `--raw-bottom-chrome` — is dropped, because a
// class name is not copy and flagging one is how a guard earns its deletion.

const isIdentifierish = (token) => (
    // kebab / snake / dotted / slashed: needs at least one separator, so a
    // plain English word is never mistaken for a class name.
    /^(--)?[A-Za-z0-9]+([-_.:/][A-Za-z0-9]+)+$/.test(token)
    // CSS values, hex colours, urls, paths, template leftovers.
    || /^[#@$/.]/.test(token)
)

const looksLikeCode = (value) => {
    const tokens = value.split(/\s+/).filter(Boolean)
    return tokens.length > 0 && tokens.every(isIdentifierish)
}

const stripComments = (source) => source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    // Line comments go too: developer prose is full of the words this file
    // bans, and it is allowed to be — `// the Raw lane` explains the code.
    .map((line) => line.replace(/^\s*\/\/.*$/, '').replace(/([^:'"`])\/\/.*$/, '$1'))
    .join('\n')

const readableStringsFromCode = (source) => {
    const found = []
    stripComments(source).split('\n').forEach((line, index) => {
        for (const match of line.matchAll(/'([^'\\\n]{2,})'|"([^"\\\n]{2,})"|`([^`\\\n$]{2,})`/g)) {
            found.push({ line: index + 1, value: match[1] ?? match[2] ?? match[3] })
        }
        for (const match of line.matchAll(/>([^<>{}\n]{2,})</g)) {
            found.push({ line: index + 1, value: match[1] })
        }
    })
    return found
}

const readableStringsFromMarkdown = (source) => {
    const found = []
    let inFence = false
    source.split('\n').forEach((raw, index) => {
        if (raw.trimStart().startsWith('```')) { inFence = !inFence; return }
        if (inFence) return
        // Inline code is identifiers by definition — routes, paths, type ids.
        const line = raw.replace(/`[^`]*`/g, ' ').replace(/\(https?:[^)]*\)/g, ' ')
        if (line.trim().length > 1) found.push({ line: index + 1, value: line })
    })
    return found
}

const readableStrings = (path, source) => (
    path.endsWith('.md') ? readableStringsFromMarkdown(source) : readableStringsFromCode(source)
)

const isAllowed = (path, value) => ALLOWLIST.some((row) => row.file === path && row.string === value.trim())

// Strings that already said a baselined word when its guard was widened. A key is
// `<file>\t<trimmed string>`; see the Room rule above.
const BASELINE_PATH = join(srcDir, 'copyVocabulary.room-baseline.json')
const UPDATING_BASELINE = env.UPDATE_VOCAB_BASELINE === '1'
const baselineKeys = new Set(JSON.parse(readFileSync(BASELINE_PATH, 'utf8')))
const seenBaselined = new Set()
const baselineKey = (path, value) => `${path}\t${value.trim()}`

const offencesIn = (path, entries) => {
    const offences = []
    for (const { line, value } of entries) {
        if (looksLikeCode(value)) continue
        if (isAllowed(path, value)) continue
        for (const { word, pattern, use, baselined } of BANNED) {
            if (!pattern.test(value)) continue
            if (baselined) {
                seenBaselined.add(baselineKey(path, value))
                if (baselineKeys.has(baselineKey(path, value))) continue
            }
            offences.push(`${path}:${line}  banned word "${word}" — say ${use}\n    in: ${value.trim().slice(0, 140)}`)
        }
    }
    return offences
}

const report = (offences) => (
    `${offences.length} banned word(s) in strings a person can read.\n`
    + 'Fix the copy, or — if it is genuinely not copy — add an ALLOWLIST row\n'
    + `in src/copyVocabulary.test.js saying why. Contract: docs/ai/vocabulary.md\n\n${offences.join('\n')}`
)

// --- the wiki ---------------------------------------------------------------

describe('the wiki says only the words the contract sanctions', () => {
    // Walked structurally off the real export, not parsed out of the file: the
    // wiki is the longest piece of prose in the product and the one place a
    // person goes when a word confuses them. It has to be right first.
    const wikiStrings = []
    for (const article of WIKI_ARTICLES) {
        const at = `${article.id}`
        if (typeof article.title === 'string') wikiStrings.push({ where: `${at} · title`, value: article.title })
        if (typeof article.summary === 'string') wikiStrings.push({ where: `${at} · summary`, value: article.summary })
        for (const block of article.body || []) {
            if (typeof block === 'string') wikiStrings.push({ where: `${at} · body`, value: block })
            else if (block && Array.isArray(block.list)) {
                for (const item of block.list) {
                    if (typeof item === 'string') wikiStrings.push({ where: `${at} · list`, value: item })
                }
            }
        }
    }

    it('has articles to check at all', () => {
        // A restructure that renamed `body` would otherwise turn this whole
        // describe into a green no-op — the quietest failure there is.
        expect(WIKI_ARTICLES.length).toBeGreaterThan(20)
        expect(wikiStrings.length).toBeGreaterThan(200)
    })

    it('uses none of the banned words', () => {
        const offences = []
        for (const { where, value } of wikiStrings) {
            for (const { word, pattern, use, baselined } of BANNED) {
                if (!pattern.test(value)) continue
                if (baselined) {
                    seenBaselined.add(baselineKey('src/wiki/wikiContent.js', value))
                    if (baselineKeys.has(baselineKey('src/wiki/wikiContent.js', value))) continue
                }
                offences.push(`src/wiki/wikiContent.js  ${where}  banned word "${word}" — say ${use}\n    in: ${value.slice(0, 140)}`)
            }
        }
        expect(offences, report(offences)).toEqual([])
    })

    // `page` cannot join BANNED: it is a sanctioned word (a published web page)
    // and a live identifier (window.diiPageQuery), so a bare text scan would be
    // all noise. The one place it is always wrong is a URL template — the slot
    // after the space id holds a PROJECT's slug, and writing it `<page>` teaches
    // the reader the slot is named page. The wiki shipped exactly that, three
    // sentences after the article that rules it out.
    it('never names the project slot in a URL "page"', () => {
        const SLOT = /[/](<|\{|:)space(>|\})?[/](<|\{|:)page\b/i
        const offences = []
        for (const { where, value } of wikiStrings) {
            if (SLOT.test(value)) offences.push(`src/wiki/wikiContent.js  ${where}\n    in: ${value.slice(0, 140)}`)
        }
        expect(
            offences,
            `The slot after a space id holds a project's slug — write it <slug>, not <page>:\n${offences.join('\n')}`,
        ).toEqual([])
    })
})

// --- the product's own strings ----------------------------------------------

describe('the product says only the words the contract sanctions', () => {
    const sources = COPY_FILES.map((path) => {
        let source = null
        try { source = readFileSync(join(repoDir, path), 'utf8') } catch { /* reported below */ }
        return { path, source }
    })

    it('can still find every file it guards', () => {
        // A renamed file must not silently drop out of coverage.
        const missing = sources.filter((f) => f.source === null).map((f) => f.path)
        expect(missing, `COPY_FILES lists file(s) that no longer exist: ${missing.join(', ')}`).toEqual([])
    })

    it('uses none of the banned words', () => {
        const offences = []
        for (const { path, source } of sources) {
            if (source === null) continue
            offences.push(...offencesIn(path, readableStrings(path, source)))
        }
        expect(offences, report(offences)).toEqual([])
    })

    it('keeps every allowlisted exception real', () => {
        // An ALLOWLIST row outliving its string means the reason it records is
        // no longer true of anything. Delete the row.
        const stale = []
        for (const row of ALLOWLIST) {
            const file = sources.find((f) => f.path === row.file)
            const hit = file?.source && readableStrings(row.file, file.source).some((e) => e.value.trim() === row.string)
            if (!hit) stale.push(`${row.file} :: "${row.string}"`)
        }
        expect(stale, `ALLOWLIST row(s) match nothing any more — delete them:\n${stale.join('\n')}`).toEqual([])
    })

    it('gives every allowlisted exception a reason', () => {
        for (const row of ALLOWLIST) {
            expect(row.why, `ALLOWLIST row for ${row.file} has no reason`).toBeTruthy()
            expect(row.why.length, `ALLOWLIST reason for ${row.file} is too short to be a reason`).toBeGreaterThan(30)
        }
    })
})

// --- retired strings --------------------------------------------------------
//
// The banned words above catch a noun wherever it lands. What they cannot catch
// is a sentence that breaks the dictionary's other rules (the 2026-10-21 rows of
// docs/ai/vocabulary.md): Title Case on a label,
// capitals typed into the source, an exclamation mark outside the jam, a
// lowercase "rooms" (the hole the Room rule states), a metaphor the dictionary
// says to replace with the true thing, a headline capitalised in the source.
// The brand-words pass of 2026-10-21 fixed each of those strings by hand; this
// list keeps each one from coming back in the file it left. A headline is
// written with its markup (`>Spaces</h1>`), because the same word as a link
// label elsewhere in the file keeps its case.

const RETIRED_COPY = [
    // Title Case → sentence case.
    { file: 'src/AssetPanel.jsx', string: 'Optimize This Asset' },
    { file: 'src/SpacesPanel.jsx', string: 'Open After Create' },
    { file: 'src/SpacesPanel.jsx', string: 'New Temp Space' },
    { file: 'src/SpacesPanel.jsx', string: 'Copy Live Link' },
    { file: 'src/SpacesPanel.jsx', string: 'Copy Link' },
    { file: 'src/WorldPanel.jsx', string: 'Grid Cell Size' },
    { file: 'src/WorldPanel.jsx', string: 'Grid Section Size' },
    { file: 'src/WorldPanel.jsx', string: 'Grid Fade Distance' },
    { file: 'src/WorldPanel.jsx', string: 'Grid Fade Strength' },
    { file: 'src/WorldPanel.jsx', string: 'Reset to Defaults' },
    { file: 'src/hooks/useControlButtons.js', string: 'Live Sync' },
    // Capitals typed into the source; CSS draws them where the design wants caps.
    { file: 'src/pages/shoot/ShootPage.jsx', string: 'KEEP EVERYTHING HERE' },
    { file: 'src/rigbuild/ScenesDeck.jsx', string: 'PLAY THE LOOP' },
    // Exclamations outside the jam.
    { file: 'src/hooks/useSceneActions.js', string: 'View saved!' },
    { file: 'src/hooks/useSceneArchiveIO.js', string: 'successfully!' },
    { file: 'src/SpacesPanel.jsx', string: 'Copied!' },
    // Retired words and a metaphor.
    { file: 'src/landing/LandingPage.jsx', string: 'a room on the same desk' },
    { file: 'src/landing/LandingPage.jsx', string: 'Made for everyone' },
    // Headlines lowercase in the source (names keep their case).
    { file: 'src/studio/components/SpaceHub.jsx', string: '>Spaces</h1>' },
    { file: 'src/kit/KitPage.jsx', string: '>Tools</h1>' },
    { file: 'src/pages/DeviceLoginPage.jsx', string: 'Sign a terminal in' },
    { file: 'src/studio/components/StudioCodeSpaceDirector.jsx', string: 'No director here' },
    { file: 'src/studio/components/StudioHub.jsx', string: '>Projects</h1>' },
    // British spelling (docs/ai/vocabulary.md, Spelling): the label a person reads.
    { file: 'src/WorldPanel.jsx', string: 'Ambient color' },
    { file: 'src/WorldPanel.jsx', string: 'Sun color' },
    // One row, one casing: the Spaces panel's buttons and labels.
    { file: 'src/SpacesPanel.jsx', string: 'Space Name' },
    { file: 'src/SpacesPanel.jsx', string: 'Permanent Space' },
    { file: 'src/SpacesPanel.jsx', string: 'View Live' },
    { file: 'src/SpacesPanel.jsx', string: 'Make Temp' },
    { file: 'src/SpacesPanel.jsx', string: 'Keep Forever' },
    { file: 'src/SpacesPanel.jsx', string: 'Make Private' },
    { file: 'src/SpacesPanel.jsx', string: 'Make Public' }
]

describe('retired strings stay retired', () => {
    // Matched against the file's plain text, not the extracted strings: the
    // extraction skips JSX text that wraps onto its own line, and its comment
    // stripper reads the `/*` in `accept="image/*"` as a comment opening, which
    // hid SpaceHub's headline. A retired string must not survive in either.
    it.each(RETIRED_COPY)('$file no longer says "$string"', ({ file, string }) => {
        const hits = readFileSync(join(repoDir, file), 'utf8').split('\n')
            .map((text, index) => ({ line: index + 1, text }))
            .filter(({ text }) => text.includes(string))
            .map(({ line, text }) => `line ${line}: ${text.trim()}`)
        expect(hits, `${file} says a retired string again — docs/ai/vocabulary.md`).toEqual([])
    })
})

// --- node labels ------------------------------------------------------------

describe('node labels match the contract', () => {
    // Settled 2026-08-19. The type ids do NOT move — they are document keys —
    // and that is the whole point: one type had been wearing three names on
    // screen (`World` in the palette, `Scene` inside Studio, "the room" in the
    // prose) while its id sat still.
    //
    // Scene, not Room: it is what Blender, Unity, Godot and three.js — the
    // engine actually underneath this — all call the 3D place, and what
    // serverXR's own `/api/spaces/:spaceId/scene` calls it. The word was
    // banned in the first pass because it meant four things at once; giving it
    // back exactly one meaning is the better fix than retiring it, and it is
    // the rare word that is native to both 3D and theatre.
    it('labels universe.world Scene', () => {
        expect(NODE_TYPES['universe.world']?.label).toBe('Scene')
    })

    it('labels universe.space Kiosk', () => {
        // Not a space and not a universe: a container you enter, whose one
        // setting hides the editor's furniture for everything inside it.
        // NOT "Container": Geo shipped as "the plain container" while this
        // pass was in flight, so two palette entries would answer to one word
        // and Geo is the one people should reach for. Kiosk names what only
        // this node does — a view with the machinery hidden — and is the word
        // its own registry comment already used.
        expect(NODE_TYPES['universe.space']?.label).toBe('Kiosk')
    })

    it('names that container\'s one setting in plain words', () => {
        const showChrome = NODE_TYPES['universe.space']?.inputs?.find((port) => port.id === 'showChrome')
        expect(showChrome?.label).toBe('Show the toolbar')
    })

    it('carries no banned word in any label a person reads', () => {
        const offences = []
        for (const [typeId, type] of Object.entries(NODE_TYPES)) {
            const fields = [['label', type.label], ['description', type.description]]
            for (const port of type.inputs || []) fields.push([`input ${port.id}`, port.label])
            for (const port of type.outputs || []) fields.push([`output ${port.id}`, port.label])
            for (const [field, value] of fields) {
                if (typeof value !== 'string') continue
                for (const { word, pattern, use } of BANNED) {
                    if (!pattern.test(value)) continue
                    offences.push(`nodeRegistry ${typeId} · ${field}  banned word "${word}" — say ${use}\n    in: ${value}`)
                }
            }
        }
        expect(offences, report(offences)).toEqual([])
    })
})

// --- the baseline only shrinks ------------------------------------------------
// Runs last (file order): every guarded string has been scanned by now.
describe('the Room baseline', () => {
    it('lists only strings that still say it (fix copy, then regenerate)', () => {
        if (UPDATING_BASELINE) {
            writeFileSync(BASELINE_PATH, JSON.stringify([...seenBaselined].sort(), null, 1) + '\n')
            return
        }
        const stale = [...baselineKeys].filter((k) => !seenBaselined.has(k))
        expect(
            stale,
            `${stale.length} baseline row(s) no longer match any string -- the copy was fixed or changed. `
            + 'Regenerate: UPDATE_VOCAB_BASELINE=1 npx vitest run src/copyVocabulary.test.js\n' + stale.join('\n'),
        ).toEqual([])
    })
})

describe('the Room rule is case-insensitive (2026-11-04)', () => {
    const room = BANNED.find((b) => b.word === 'Room')
    it.each(['Add a Room', 'open the room', 'Build rooms, place objects', 'ROOM page'])('catches "%s"', (s) => {
        expect(room.pattern.test(s)).toBe(true)
    })
    it.each(['broom', 'bedroom', 'roomy'])('does not catch the substring in "%s"', (s) => {
        expect(room.pattern.test(s)).toBe(false)
    })
    it('flags a NEW lowercase string that is not in the baseline', () => {
        const fresh = offencesIn('src/wiki/wikiContent.js', [{ line: 1, value: 'Walk through the room 2026-11-04 brand new sentence.' }])
        expect(fresh).toHaveLength(1)
    })
})
