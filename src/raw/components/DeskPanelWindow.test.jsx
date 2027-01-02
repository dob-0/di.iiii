import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'

// Two machines as the owner has them (2026-12-04): studio-laptop with the capture
// card, main-desk with the TV and the RTX 3080. What each machine's own di.iiii
// read (things.js) arrives in the same device list as what the page read.
vi.mock('../../project/tops/useMachinePresence.js', () => ({
    useMachinePresence: () => ({
        machine: { id: 'studio', name: 'studio-laptop' },
        link: null,
        ndiScan: null,
        machines: [
            {
                id: 'studio', name: 'studio-laptop', self: true, pages: 1,
                devices: [
                    { kind: 'camera', id: 'page-cam-id', label: 'USB Video: USB Video (534d:2109)' },
                    { kind: 'camera', id: '/dev/video2', label: 'Apple Facetime HD' },
                    { kind: 'screen', id: 'eDP-1', label: 'Built-in screen · eDP-1', width: 2560, height: 1600 },
                    { kind: 'gpu', id: '0000:00:02.0', label: 'Intel Iris Graphics 6100' },
                    { kind: 'clipboard', id: 'clipboard', label: 'Clipboard' }
                ]
            },
            {
                id: 'main-desk', name: 'main-desk', self: false, pages: 1,
                devices: [
                    { kind: 'screen', id: 'DP-3', label: 'MT5531 · DP-3', width: 1360, height: 768 },
                    { kind: 'gpu', id: '0000:01:00.0', label: 'NVIDIA GeForce RTX 3080 Mobile / Max-Q 8GB/16GB' },
                    { kind: 'speaker', id: 'mini', label: 'MiniFuse 1 Main Output L/R' },
                    { kind: 'midi-in', id: '24:0', label: 'MPK mini 3 MIDI 1' },
                    { kind: 'keyboard', id: 'Built-in keyboard', label: 'Built-in keyboard' },
                    { kind: 'mouse', id: 'Logitech PRO X 2', label: 'Logitech PRO X 2' },
                    { kind: 'usb', id: '1-3@1c75:af80', label: 'ARTURIA MiniFuse 1' },
                    { kind: 'camera', id: '/dev/video40', label: 'capture card - full', detail: 'virtual' }
                ]
            }
        ]
    })
}))
vi.mock('../../rig/rigVisibility.js', () => ({ describeRigRows: () => [], useRigVisibility: () => null }))

const { default: DeskPanelWindow } = await import('./DeskPanelWindow.jsx')

afterEach(cleanup)

describe('the Desk lists everything each machine has', () => {
    it('shows every kind of thing, per machine, under a plain heading', () => {
        const { container, getByText } = render(<DeskPanelWindow spaceId="s" />)
        const kinds = [...container.querySelectorAll('[data-desk-thing]')].map((li) => li.dataset.deskThing)
        expect(new Set(kinds)).toEqual(new Set(['camera', 'screen', 'gpu', 'clipboard', 'speaker', 'midi-in', 'keyboard', 'mouse', 'usb']))
        for (const heading of ['Graphics', 'Sound out', 'MIDI in', 'Keyboards', 'Mice and touchpads', 'USB devices', 'Clipboard', 'Cameras and capture cards']) {
            expect(container.textContent).toContain(heading)
        }
        expect(getByText('MT5531 · DP-3 · 1360×768')).toBeTruthy()
        expect(getByText('capture card - full · virtual')).toBeTruthy()
    })

    it('offers Camera In only for a camera the page itself can open', () => {
        const onPlace = vi.fn()
        const { container } = render(<DeskPanelWindow spaceId="s" onPlace={onPlace} />)
        const cameraRows = [...container.querySelectorAll('[data-desk-thing="camera"]')]
        const withButton = cameraRows.filter((li) => li.querySelector('button'))
        expect(withButton.map((li) => li.querySelector('span').textContent)).toEqual(['USB Video: USB Video (534d:2109)'])
        fireEvent.click(withButton[0].querySelector('button'))
        expect(onPlace).toHaveBeenCalledWith('top.camera', { machine: 'studio', device: 'page-cam-id', deviceLabel: 'USB Video: USB Video (534d:2109)' })
    })

    it('offers one Picture Out per machine, on the Screens heading, not one per screen', () => {
        const onPlace = vi.fn()
        const { container } = render(<DeskPanelWindow spaceId="s" onPlace={onPlace} />)
        expect(container.querySelectorAll('[data-desk-thing="screen"] button')).toHaveLength(0)
        const headings = [...container.querySelectorAll('h4')].filter((h) => h.textContent.startsWith('Screens'))
        expect(headings).toHaveLength(2)
        fireEvent.click(headings[1].querySelector('button'))
        expect(onPlace).toHaveBeenCalledWith('top.out', { machine: 'main-desk' })
    })
})
