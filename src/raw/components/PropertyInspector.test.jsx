import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import PropertyInspector from './PropertyInspector.jsx'
import { deriveNodeInspectorSections } from '../../project/graph/nodeInspectorSections.js'

describe('PropertyInspector', () => {
    it('never prints an object value as [object Object] in a text field', () => {
        const { container } = render(
            <PropertyInspector
                title="Out"
                subtitle="x"
                sections={[{ id: 'values', label: 'Ports', fields: [{ label: 'Any', path: ['any'], type: 'text', portType: 'any' }] }]}
                values={{ values: { any: { paths: [] } } }}
                onSectionChange={vi.fn()}
            />
        )
        expect(container.querySelector('input[type="text"]').value).toBe('')
    })

    it('renders a color field for a port-driven section and emits a merged values patch', () => {
        const onSectionChange = vi.fn()
        render(
            <PropertyInspector
                title="Cube"
                subtitle="geom.cube"
                sections={[
                    {
                        id: 'values',
                        label: 'Ports',
                        fields: [
                            { label: 'Color', path: ['color'], type: 'color', portType: 'color' }
                        ]
                    }
                ]}
                values={{ values: { color: '#5fa8ff' } }}
                onSectionChange={onSectionChange}
            />
        )

        const colorInput = screen.getByDisplayValue('#5fa8ff')
        fireEvent.input(colorInput, { target: { value: '#ff0000' } })
        expect(onSectionChange).toHaveBeenCalledWith('values', { color: '#ff0000' })
    })

    it('renders a vec3 field as three number inputs and emits an array patch', () => {
        const onSectionChange = vi.fn()
        render(
            <PropertyInspector
                title="Cube"
                sections={[
                    {
                        id: 'values',
                        label: 'Ports',
                        fields: [
                            { label: 'Position', path: ['position'], type: 'vec3', portType: 'vec3' }
                        ]
                    }
                ]}
                values={{ values: { position: [0, 0, 0] } }}
                onSectionChange={onSectionChange}
            />
        )

        const numberInputs = screen.getAllByRole('spinbutton')
        expect(numberInputs).toHaveLength(3)
        fireEvent.change(numberInputs[1], { target: { value: '2.5' } })
        expect(onSectionChange).toHaveBeenCalledWith('values', { position: [0, 2.5, 0] })
    })

    it('renders a connection pill for geometry/texture/signal ports', () => {
        render(
            <PropertyInspector
                title="Node"
                sections={[
                    {
                        id: 'values',
                        label: 'Ports',
                        fields: [
                            { label: 'Mesh', path: ['mesh'], type: 'connection', portType: 'geometry' }
                        ]
                    }
                ]}
                values={{ values: { mesh: null } }}
                onSectionChange={() => {}}
            />
        )

        // Was '—', which said nothing (panel audit 2026-10-02): it names what to wire in.
        expect(screen.getByText('Wire a shape in')).toBeTruthy()
    })

    it('filters asset picker options to the field asset kind', () => {
        render(
            <PropertyInspector
                title="Image"
                sections={[
                    {
                        id: 'values',
                        label: 'Ports',
                        fields: [
                            { label: 'Source', path: ['src'], type: 'asset', portType: 'texture', assetKind: 'image' }
                        ]
                    }
                ]}
                values={{ values: { src: '' } }}
                assetOptions={[
                    { id: 'img-1', name: 'poster.webp', mimeType: 'image/webp' },
                    { id: 'vid-1', name: 'clip.mp4', mimeType: 'video/mp4' }
                ]}
                onSectionChange={() => {}}
            />
        )

        expect(screen.getByRole('option', { name: 'poster.webp' })).toBeTruthy()
        expect(screen.queryByRole('option', { name: 'clip.mp4' })).toBeNull()
    })

    // Universal code panel (product decision 2026-07-19): the Code section has
    // its own distinct id/label from the Ports section but must route back to
    // the same node.values object via component: 'values' on both the section
    // and its field — this is the actual mechanism under test, not the field's
    // own rendering (already covered generically by the textarea case above).
    it('routes the Code section\'s edits into the same values patch as the Ports section, alongside existing values', () => {
        const onSectionChange = vi.fn()
        render(
            <PropertyInspector
                title="Cube"
                subtitle="geom.cube"
                sections={[
                    { id: 'values', label: 'Ports', fields: [{ label: 'Color', path: ['color'], type: 'color', portType: 'color' }] },
                    { id: 'code', label: 'Code', component: 'values', fields: [{ label: 'Body', path: ['__code'], type: 'textarea', portType: 'string', component: 'values' }] }
                ]}
                values={{ values: { color: '#5fa8ff' } }}
                onSectionChange={onSectionChange}
            />
        )

        const codeTextarea = screen.getByText('Body').parentElement.querySelector('textarea')
        fireEvent.change(codeTextarea, { target: { value: 'some code' } })
        // Merged patch preserves the untouched Ports field (color) alongside
        // the new __code value — proof it wrote into the shared values object.
        expect(onSectionChange).toHaveBeenCalledWith('values', { color: '#5fa8ff', __code: 'some code' })
    })
})

describe('a wired port (festival-machine inventory, 2026-09-06)', () => {
    it('renders the field read-only with a "wired" hint instead of a box that ignores what you type', () => {
        const onSectionChange = vi.fn()
        render(
            <PropertyInspector
                title="Cube"
                sections={[{
                    id: 'values',
                    label: 'Ports',
                    fields: [
                        { label: 'Colour', path: ['color'], type: 'color', portType: 'color', wired: true },
                        { label: 'Size', path: ['size'], type: 'number', portType: 'number', default: 1 }
                    ]
                }]}
                values={{ values: { color: '#5fa8ff', size: 1 } }}
                onSectionChange={onSectionChange}
            />
        )
        const colour = screen.getByDisplayValue('#5fa8ff')
        expect(colour.disabled).toBe(true)
        expect(screen.getByText('wired')).toBeTruthy()
        // The unwired neighbour is untouched.
        expect(screen.getByRole('spinbutton').disabled).toBe(false)
    })

    it('disables every axis of a wired vec3', () => {
        render(
            <PropertyInspector
                title="Cube"
                sections={[{
                    id: 'values',
                    label: 'Ports',
                    fields: [{ label: 'Position', path: ['position'], type: 'vec3', portType: 'vec3', wired: true }]
                }]}
                values={{ values: { position: [0, 0, 0] } }}
                onSectionChange={vi.fn()}
            />
        )
        expect(screen.getAllByRole('spinbutton').every((input) => input.disabled)).toBe(true)
    })
})

describe('the number edit buffer (phone audit, 2026-08-20)', () => {
    const numberSection = () => [{
        id: 'values',
        label: 'Ports',
        fields: [{ label: 'Radius', path: ['radius'], type: 'number', portType: 'number', default: 0.5 }]
    }]

    it('never commits an emptied field — Number("") is 0 and that 0 was corrupting values', () => {
        const onSectionChange = vi.fn()
        render(
            <PropertyInspector
                title="Sphere"
                sections={numberSection()}
                values={{ values: { radius: 0.5 } }}
                onSectionChange={onSectionChange}
            />
        )
        const input = screen.getByDisplayValue('0.5')
        fireEvent.focus(input)
        fireEvent.change(input, { target: { value: '' } })
        expect(onSectionChange).not.toHaveBeenCalled()
        fireEvent.change(input, { target: { value: '2' } })
        expect(onSectionChange).toHaveBeenCalledWith('values', { radius: 2 })
    })

    it('blur drops the draft back to the canonical value', () => {
        render(
            <PropertyInspector
                title="Sphere"
                sections={numberSection()}
                values={{ values: { radius: 0.5 } }}
                onSectionChange={vi.fn()}
            />
        )
        const input = screen.getByDisplayValue('0.5')
        fireEvent.focus(input)
        fireEvent.change(input, { target: { value: '' } })
        fireEvent.blur(input)
        expect(input.value).toBe('0.5')
    })
})

describe('a Send Out\'s sheet (a picture leaving the machine as an NDI® source)', () => {
    const sendOut = () => ({ id: 'send-1', typeId: 'top.send', values: { machine: '', name: '' } })

    it('draws the name as a plain text box, capped at what the server takes', () => {
        const onSectionChange = vi.fn()
        render(
            <PropertyInspector
                title="Send Out"
                sections={deriveNodeInspectorSections(sendOut(), { wiredPortIds: [] })}
                values={{ values: { name: '' } }}
                onSectionChange={onSectionChange}
            />
        )
        const box = screen.getByLabelText(/Called on the network/)
        expect(box.type).toBe('text')
        expect(box.maxLength).toBe(200)
        fireEvent.change(box, { target: { value: 'di test' } })
        expect(onSectionChange).toHaveBeenCalledWith('values', { name: 'di test' })
    })

    it('carries the trademark line and the link to ndi.video beside the box — a licence condition, not decoration', () => {
        // di.iiii never ships the NDI runtime: its licence cannot be passed on
        // under the AGPL, the person installs it themselves, and the
        // attribution plus the link are the terms on which we may name it.
        // docs/architecture/NDI.md. Do not delete this test to make a layout fit.
        const { container } = render(
            <PropertyInspector
                title="Send Out"
                sections={deriveNodeInspectorSections(sendOut(), { wiredPortIds: [] })}
                values={{ values: { name: '' } }}
                onSectionChange={() => {}}
            />
        )
        expect(screen.getByText(/NDI® is a registered trademark of Vizrt NDI AB\./)).toBeTruthy()
        const link = container.querySelector('a[href="https://ndi.video"]')
        expect(link).toBeTruthy()
        expect(link.textContent).toBe('ndi.video')
    })

    it('shows none of it on any other picture operator', () => {
        const { container } = render(
            <PropertyInspector
                title="Picture Out"
                sections={deriveNodeInspectorSections({ id: 'out-1', typeId: 'top.out', values: {} }, { wiredPortIds: [] })}
                values={{ values: {} }}
                onSectionChange={() => {}}
            />
        )
        expect(container.querySelector('a[href="https://ndi.video"]')).toBeNull()
        expect(container.querySelector('.raw-property-note')).toBeNull()
    })
})

// Nodes audit F11 (2026-10-02): selecting a List (no inspector sections) drew
// a 2px teal stripe under the toolbar. The empty message reused the CANVAS's
// empty-state class — absolutely positioned — so the selection sheet had no
// in-flow content and collapsed to its two borders. A selection with nothing
// to set still says what it is, in flow.
describe('PropertyInspector with a selection that has no sections', () => {
    it('keeps the header and an in-flow note, never the canvas empty-state', () => {
        const { container } = render(
            <PropertyInspector
                title="Gear"
                subtitle="view.list"
                sections={[]}
                showHeaderWhenEmpty
                emptyMessage="Nothing to set here."
            />
        )
        expect(container.querySelector('.raw-empty-state')).toBeNull()
        expect(container.querySelector('.raw-property-sheet-header').textContent).toContain('Gear')
        expect(screen.getByText('Nothing to set here.').className).toBe('raw-property-empty')
    })

    it('without a selection (the Inspector window) keeps its centred empty state', () => {
        const { container } = render(<PropertyInspector title="World" sections={[]} emptyMessage="Select a node to inspect it." />)
        expect(container.querySelector('.raw-empty-state').textContent).toBe('Select a node to inspect it.')
    })
})

describe('PropertyInspector — the gaps the 2026-10-02 panel audit found', () => {
    it('says the type name once: no "Scene / Scene"', () => {
        const { container } = render(<PropertyInspector title="Scene" subtitle="Scene" onRename={vi.fn()} sections={deriveNodeInspectorSections({ id: 'w', typeId: 'universe.world', values: {} })} />)
        expect(container.querySelector('.raw-property-sheet-header p')).toBeNull()
        const renamed = render(<PropertyInspector title="Bar" subtitle="Scene" onRename={vi.fn()} sections={deriveNodeInspectorSections({ id: 'w', typeId: 'universe.world', values: {} })} />)
        expect(renamed.container.querySelector('.raw-property-sheet-header p').textContent).toBe('Scene')
    })

    it('a selected node with nothing to set keeps its name (renamable) and says where its settings are', () => {
        const { container, getByText } = render(<PropertyInspector title="Gear" subtitle="List" onRename={vi.fn()} sections={[]} emptyMessage="Double-click the world or the view to start authoring." />)
        expect(container.querySelector('.raw-property-title-button').textContent).toBe('Gear')
        expect(getByText(/Open it to see everything it holds/)).toBeTruthy()
        expect(container.textContent).not.toMatch(/Double-click the world/)
    })

    it('nothing selected still shows the empty message', () => {
        const { getByText } = render(<PropertyInspector sections={[]} emptyMessage="Nothing selected yet." />)
        expect(getByText('Nothing selected yet.')).toBeTruthy()
    })

    it('a wire-only port says what to wire in, or that its wire fills it', () => {
        const sections = deriveNodeInspectorSections({ id: 'w', typeId: 'universe.world', values: {} })
        const unwired = render(<PropertyInspector title="Scene" sections={sections} />)
        expect(unwired.getByText('Wire a shape in')).toBeTruthy()
        const wired = render(<PropertyInspector title="Scene" sections={deriveNodeInspectorSections({ id: 'w', typeId: 'universe.world', values: {} }, { wiredPortIds: ['objects'] })} />)
        expect(wired.getByText('comes in by its wire')).toBeTruthy()
    })
})

describe('textareaRows — the box grows with the note', () => {
    it('4 at least, 16 at most, more for more lines', async () => {
        const { textareaRows } = await import('./PropertyInspector.jsx')
        expect(textareaRows('')).toBe(4)
        expect(textareaRows('a\nb\nc\nd\ne\nf')).toBe(7)
        expect(textareaRows('x'.repeat(5000))).toBe(16)
    })
})

describe('PropertyInspector: Open', () => {
    // Audit 2026-10-05 §3.5: name, settings, ports, then Open; Delete in the footer.
    it('comes after the settings and the ports, runs onOpen, and is absent when nothing can be opened', () => {
        const onOpen = vi.fn()
        const { container, rerender } = render(
            <PropertyInspector title="Bar" subtitle="List" sections={[]} showHeaderWhenEmpty onOpen={onOpen} footer={<button type="button">Delete</button>}>
                <section data-testid="ports">ports</section>
            </PropertyInspector>
        )
        const open = screen.getByRole('button', { name: /^Open/ })
        expect(open.previousElementSibling).toBe(screen.getByTestId('ports'))
        expect(container.querySelector('.raw-property-footer').contains(screen.getByRole('button', { name: 'Delete' }))).toBe(true)
        expect(container.querySelector('.raw-property-empty')).toBeNull()
        fireEvent.click(open)
        expect(onOpen).toHaveBeenCalledTimes(1)
        rerender(<PropertyInspector title="Bar" subtitle="List" sections={[]} showHeaderWhenEmpty />)
        expect(container.querySelector('.raw-property-open')).toBeNull()
    })
})
