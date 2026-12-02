import { useEffect, useMemo, useState } from 'react'
import { getProjectDocument } from '../project/services/projectsApi.js'
import { lightingApiUrl, probeLightingDesk } from '../map/lightingLink.js'
import { TYPE_LIBRARY } from './types/index.js'
import { libraryWithShow } from './rental.js'
import { SHEET_CSS, patchCsv, powerCsv, renderSheetBody, sheetModel } from './sheet.js'
import { buildPlotPath } from './plotRouting.js'
import { rigProgress } from './rigProgress.js'
import RigBar from './RigSteps.jsx'
import useLocalInstall from '../hooks/useLocalInstall.js'

// THE PATCH SHEET PAGE — /{space}/patch/{projectId}. docs/architecture/RIG_BUILD.md §3.
//
// What the light engineers are handed: the patch by universe and address, the fixture
// types, the power by circuit and the flags, read from the project document alone —
// so the link works on every tier and needs no desk. Where a desk IS here (a local
// install), its rig is read too and any fixture it holds differently is flagged.
//
// Prints to A4 (the print CSS lives with the markup in sheet.js — the terminal's
// standalone file is the same markup), and each table downloads as CSV. No colour:
// a flag is a word and a mark.

const download = (name, text) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// The app pins html/body/#root (position: fixed, 100% high) for its full-screen
// surfaces; a document must flow, or the browser prints its first page only (seen:
// a 4-page sheet printed as one). Scoped to this page by a class on <html>, and the
// tier mark stays on screen but not on paper.
const PAGE_CSS = `
html.rigsheet-page, html.rigsheet-page body, html.rigsheet-page #root { position: static; margin: 0; height: auto; min-height: 100%; overflow: visible; background: #fff; }
@media print { html.rigsheet-page .mode-mark { display: none !important; } }
.rigsheet-ground { min-height: 100vh; background: #fff; }
/* New look (2026-11-29): dark on screen. Paper stays for print, for the downloaded file
   (SHEET_CSS alone) and for the classic look (html[data-look="classic"]). */
@media screen {
  html.rigsheet-page:not([data-look="classic"]), html.rigsheet-page:not([data-look="classic"]) body,
  html.rigsheet-page:not([data-look="classic"]) #root, html:not([data-look="classic"]) .rigsheet-ground { background: var(--di-black); }
  html:not([data-look="classic"]) .rigsheet { --ink: var(--di-text); --rule: var(--di-front-rule); --soft: var(--di-front-dim);
    background: var(--di-black); font-family: var(--di-sans); color-scheme: dark; }
  html:not([data-look="classic"]) .rigsheet :is(.mono, td, th, dl.block dd) { font-family: var(--di-mono); }
  html:not([data-look="classic"]) .rigsheet h2 { border-bottom-width: 1px; }
  html:not([data-look="classic"]) .rigsheet td { border-bottom-color: var(--di-front-rule); }
  html:not([data-look="classic"]) .rigsheet .wrap:focus-visible { outline-color: var(--di-cyan); }
  html:not([data-look="classic"]) .rigsheet .actions a, html:not([data-look="classic"]) .rigsheet .actions button {
    background: transparent; color: var(--di-text); border-color: var(--ui-border); font-family: var(--di-mono); }
  html:not([data-look="classic"]) .rigsheet .actions a:hover, html:not([data-look="classic"]) .rigsheet .actions button:hover { border-color: var(--di-cyan); color: var(--di-cyan); }
  html:not([data-look="classic"]) .rigsheet .foot { padding-bottom: 40px; }
}
`

const sourceSentence = (model) => (model.source === 'desk'
    ? `Addresses from the desk on this machine (${model.deskHeld} of ${model.totals.lamps} lamps are on it), not from the document.`
    : model.source === 'document'
        ? 'The desk on this machine holds none of this project\'s fixtures: addresses are from the document.'
        : 'No desk on this tier: addresses are from the document only.')

const readDeskRig = async (projectId) => {
    try {
        if (!(await probeLightingDesk())) return null
        const response = await fetch(lightingApiUrl(`api/rig?project=${encodeURIComponent(projectId)}`))
        if (!response.ok) return null
        return (await response.json()).fixtures || null
    } catch {
        return null
    }
}

export default function PatchSheetSurface({ spaceId, projectId, library: baseLibrary = TYPE_LIBRARY, loadDocument = getProjectDocument, loadDesk = readDeskRig }) {
    const [state, setState] = useState({ status: 'loading', document: null, version: null, desk: null, error: '' })

    useEffect(() => {
        let alive = true
        Promise.all([loadDocument(projectId), loadDesk(projectId)])
            .then(([response, desk]) => {
                if (!alive) return
                setState({ status: 'ready', document: response?.document || null, version: response?.version ?? null, desk, error: '' })
            })
            .catch((error) => {
                if (!alive) return
                const status = Number(error?.status)
                const message = status === 401 || status === 403
                    ? 'This sheet belongs to a private space. Sign in, or ask for an invite to it.'
                    : status === 404 ? 'There is no project here.' : `The sheet could not be read (${error?.message || 'no answer'}).`
                setState({ status: 'error', document: null, version: null, desk: null, error: message })
            })
        return () => { alive = false }
    }, [projectId, loadDocument, loadDesk])

    const model = useMemo(() => (state.document
        ? sheetModel({ entities: state.document.entities || [], library: libraryWithShow(baseLibrary, state.document.entities || []), desk: state.desk, projectId })
        : null), [state.document, state.desk, baseLibrary, projectId])

    useEffect(() => {
        const root = document.documentElement
        root.classList.add('rigsheet-page')
        return () => root.classList.remove('rigsheet-page')
    }, [])

    const title = state.document?.projectMeta?.title || projectId
    const localInstall = useLocalInstall()
    const progress = useMemo(() => {
        const entities = state.document?.entities
        return entities ? rigProgress({ entities, library: libraryWithShow(baseLibrary, entities), projectId, desk: state.desk }) : null
    }, [state.document, state.desk, baseLibrary, projectId])
    useEffect(() => {
        const previous = document.title
        document.title = `Patch sheet — ${title}`
        return () => { document.title = previous }
    }, [title])

    const body = useMemo(() => (model ? renderSheetBody(model, {
        title: `${title} — patch sheet`,
        space: spaceId,
        project: projectId,
        version: state.version,
        generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
        source: sourceSentence(model)
    }) : ''), [model, title, spaceId, projectId, state.version])

    return (
        <div className="rigsheet-ground">
            <style>{PAGE_CSS + SHEET_CSS}</style>
            <RigBar spaceId={spaceId} projectId={projectId} projectLabel={title} here="patch" progress={progress} isLocalInstall={localInstall.isLocal} layout="flow" />
            <main className="rigsheet" aria-busy={state.status === 'loading'}>
                {state.status === 'loading' ? <p>Reading the rig…</p> : null}
                {state.status === 'error' ? <p role="alert">{state.error}</p> : null}
                {model ? (
                    <>
                        <div className="actions">
                            <a href={buildPlotPath(spaceId, projectId)}>Sheet 1 · the plot</a>
                            <button type="button" onClick={() => window.print()}>Print</button>
                            <button type="button" onClick={() => download(`${projectId}-patch.csv`, patchCsv(model))}>Patch CSV</button>
                            <button type="button" onClick={() => download(`${projectId}-power.csv`, powerCsv(model))}>Power CSV</button>
                        </div>
                        {model.totals.lamps === 0 ? <p>No lamp in this project has a fixture type yet.</p> : null}
                        {/* renderSheetBody escapes every value it writes (sheet.js `esc`). */}
                        <div dangerouslySetInnerHTML={{ __html: body }} />
                    </>
                ) : null}
            </main>
        </div>
    )
}
