import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import StudioPresentationSurface from './StudioPresentationSurface.jsx'
import { PREVIEW_HOST_MESSAGE_TYPE } from '../../utils/presentationPreviewDocument.js'

const viewportPropsSpy = vi.fn()

vi.mock('./StudioViewport.jsx', () => ({
    default: function MockStudioViewport(props) {
        viewportPropsSpy(props)
        return <div>studio-viewport:{props.enableNavigation === false ? 'locked' : 'free'}</div>
    }
}))

const buildDocument = (presentationState = {}) => ({
    projectMeta: {
        id: 'studio-project',
        title: 'Studio Project'
    },
    worldState: {
        savedView: {
            position: [0, 2, 5],
            target: [0, 0, 0],
            projection: 'perspective',
            fov: 50,
            zoom: 1,
            near: 0.1,
            far: 200
        }
    },
    presentationState: {
        mode: 'scene',
        entryView: 'scene',
        codeHtml: '',
        fixedCamera: {
            position: [3, 4, 5],
            target: [0, 1, 0],
            projection: 'orthographic',
            fov: 35,
            zoom: 1.5,
            near: 0.1,
            far: 120
        },
        ...presentationState
    },
    entities: [],
    assets: []
})

describe('StudioPresentationSurface', () => {
    afterEach(() => {
        viewportPropsSpy.mockReset()
    })

    it('renders a live code preview when Studio preview mode is code', () => {
        const { container } = render(
            <StudioPresentationSurface
                document={buildDocument({
                    mode: 'code',
                    codeHtml: '<main>Studio code preview</main>'
                })}
                selectedEntityId={null}
                onSelectEntity={vi.fn()}
                cursors={{}}
                onCursorMove={vi.fn()}
                onCursorLeave={vi.fn()}
                cameraView={{ position: [0, 2, 5], target: [0, 0, 0] }}
                controlsRef={{ current: null }}
                xrStore={{}}
                onCameraChange={vi.fn()}
            />
        )

        const iframe = container.querySelector('iframe')
        expect(iframe).not.toBeNull()
        expect(iframe?.getAttribute('srcdoc')).toContain('Studio code preview')
        expect(iframe?.getAttribute('srcdoc')).toContain(PREVIEW_HOST_MESSAGE_TYPE)
        // The page learns its host, as on the public view (di.laser hung without it, 2026-10-05).
        expect(iframe?.getAttribute('srcdoc')).toContain(`window.diiPageOrigin = "${window.location.origin}"`)
        // Without escape, tabs opened by preview content inherit the sandbox's
        // opaque origin and white-screen (module loads become cross-origin).
        expect(iframe?.getAttribute('sandbox')).toContain('allow-popups-to-escape-sandbox')
        expect(iframe?.getAttribute('sandbox')).toContain('allow-downloads')
        expect(viewportPropsSpy).not.toHaveBeenCalled()
    })

    it('delegates Web MIDI to the page only when the owner opts into deviceAccess', () => {
        const props = {
            selectedEntityId: null, onSelectEntity: vi.fn(), cursors: {}, onCursorMove: vi.fn(), onCursorLeave: vi.fn(),
            cameraView: { position: [0, 2, 5], target: [0, 0, 0] }, controlsRef: { current: null }, xrStore: {}, onCameraChange: vi.fn()
        }
        const off = render(<StudioPresentationSurface {...props} document={buildDocument({ mode: 'code', codeHtml: '<main>a</main>' })} />)
        const offFrame = off.container.querySelector('iframe')
        expect(offFrame?.getAttribute('allow')).toContain('camera')
        expect(offFrame?.getAttribute('allow')).not.toContain('midi')
        expect(offFrame?.getAttribute('sandbox')).not.toContain('allow-same-origin')
        off.unmount()
        const on = render(<StudioPresentationSurface {...props} document={buildDocument({ mode: 'code', codeHtml: '<main>a</main>', deviceAccess: true })} />)
        const onFrame = on.container.querySelector('iframe')
        expect(onFrame?.getAttribute('allow')).toContain('midi')
        expect(onFrame?.getAttribute('sandbox')).toContain('allow-same-origin')
        on.unmount()
    })

    // Owner 2026-11-27: the Sample Night page opened in Studio kept its live tiles empty;
    // the Studio frame now answers the page's desk reads like the public view.
    it('answers a code page read from its own frame through the read bridge', async () => {
        const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ live: 1 }) }))
        vi.stubGlobal('fetch', fetchMock)
        const props = {
            selectedEntityId: null, onSelectEntity: vi.fn(), cursors: {}, onCursorMove: vi.fn(), onCursorLeave: vi.fn(),
            cameraView: { position: [0, 2, 5], target: [0, 0, 0] }, controlsRef: { current: null }, xrStore: {}, onCameraChange: vi.fn()
        }
        const view = render(<StudioPresentationSurface {...props} document={buildDocument({ mode: 'code', codeHtml: '<main>a</main>' })} />)
        const frameWindow = view.container.querySelector('iframe').contentWindow
        const post = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => {})
        window.dispatchEvent(new MessageEvent('message', { source: frameWindow, origin: 'null', data: { type: 'di-code-page-read', id: 'x', path: '/light/api/dmx' } }))
        await vi.waitFor(() => expect(post).toHaveBeenCalled())
        expect(fetchMock.mock.calls[0][0]).toBe('/light/api/dmx')
        expect(post.mock.calls[0][0]).toMatchObject({ type: 'di-code-page-read-result', id: 'x', ok: true, body: { live: 1 } })
        view.unmount()
        vi.unstubAllGlobals()
    })

    // Owner 2026-10-28: a project that is a page opened the empty 3D grid because the stored mode defaults to 'scene'.
    it('shows the page, not the empty 3D grid, for a project that holds code files and no scene (stored mode still the default)', () => {
        const props = {
            selectedEntityId: null, onSelectEntity: vi.fn(), cursors: {}, onCursorMove: vi.fn(), onCursorLeave: vi.fn(),
            cameraView: { position: [0, 2, 5], target: [0, 0, 0] }, controlsRef: { current: null }, xrStore: {}, onCameraChange: vi.fn()
        }
        const { container, unmount } = render(
            <StudioPresentationSurface {...props} document={buildDocument({ codeFiles: [{ name: 'index.html', content: '<main>A page</main>' }] })} />
        )
        expect(container.querySelector('iframe')?.getAttribute('srcdoc')).toContain('A page')
        expect(viewportPropsSpy).not.toHaveBeenCalled()
        unmount()

        // a scene project that also holds code keeps the 3D scene
        render(<StudioPresentationSurface {...props} document={{ ...buildDocument({ codeHtml: '<main>A page</main>' }), entities: [{ id: 'e1', type: 'box' }] }} />)
        expect(screen.getByText('studio-viewport:free')).toBeInTheDocument()
    })

    // known-fixes "Studio would not move on MOXIR": the mode alone locked the editor's
    // camera. A composed shot is where the camera starts; only locked: true holds it.
    it('starts at the fixed camera but lets it move when the shot is not locked', () => {
        render(
            <StudioPresentationSurface
                document={buildDocument({ mode: 'fixed-camera', fixedCamera: { position: [3, 4, 5], target: [0, 1, 0], projection: 'perspective', fov: 60, locked: false } })}
                selectedEntityId={null}
                onSelectEntity={vi.fn()}
                cursors={{}}
                onCursorMove={vi.fn()}
                onCursorLeave={vi.fn()}
                cameraView={{ position: [0, 2, 5], target: [0, 0, 0] }}
                controlsRef={{ current: null }}
                xrStore={{}}
                onCameraChange={vi.fn()}
            />
        )

        expect(screen.getByText('studio-viewport:free')).toBeInTheDocument()
        expect(viewportPropsSpy).toHaveBeenCalledWith(expect.objectContaining({
            enableNavigation: undefined,
            cameraView: expect.objectContaining({ position: [3, 4, 5], target: [0, 1, 0] })
        }))
    })

    it('locks camera navigation when the fixed camera is locked', () => {
        render(
            <StudioPresentationSurface
                document={buildDocument({ mode: 'fixed-camera', fixedCamera: { position: [3, 4, 5], target: [0, 1, 0], projection: 'orthographic', fov: 35, zoom: 1.5, near: 0.1, far: 120, locked: true } })}
                selectedEntityId={null}
                onSelectEntity={vi.fn()}
                cursors={{}}
                onCursorMove={vi.fn()}
                onCursorLeave={vi.fn()}
                cameraView={{ position: [0, 2, 5], target: [0, 0, 0] }}
                controlsRef={{ current: null }}
                xrStore={{}}
                onCameraChange={vi.fn()}
            />
        )

        expect(screen.getByText('studio-viewport:locked')).toBeInTheDocument()
        expect(viewportPropsSpy).toHaveBeenCalledWith(expect.objectContaining({
            enableNavigation: false,
            cameraView: expect.objectContaining({
                position: [3, 4, 5],
                target: [0, 1, 0],
                projection: 'orthographic'
            })
        }))
    })

    // Brief 2026-10-13 item 2: the view bar's gate was setEditMode, which nothing hands this
    // surface, so the bar looked wired and was dead. The contract is explicit now.
    it('hands the viewport an explicit "no view bar" and a wired Scenes picker', () => {
        render(<StudioPresentationSurface document={buildDocument()} />)
        const props = viewportPropsSpy.mock.calls.at(-1)[0]
        expect(props.viewBar).toBe(false)
        expect(typeof props.onRigLook).toBe('function')
    })
})
