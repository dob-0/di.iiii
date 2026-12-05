import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { PortList } from './NodePorts.jsx'

// Review of #1430, S5d: a machine's wired thing on the phone sheet read
// "nothing" above "from Machine A · Camera 1" — as if the wire were empty.
describe('PortList', () => {
    it('a wired row with nothing in it yet says where it comes from, without "nothing"', () => {
        const rows = [
            { port: { id: 'board', label: 'Demo LED board', type: 'picture' }, value: undefined, origin: 'wire-empty', fromNode: { label: 'Machine A' }, fromPortLabel: 'Camera 1' },
            { port: { id: 'screen', label: 'Screen', type: 'picture' }, value: undefined, origin: 'default' }
        ]
        const { container } = render(<PortList rows={rows} side="in" label="In" />)
        const [wired, open] = container.querySelectorAll('.raw-port-row')
        expect(wired.textContent).toContain('from Machine A · Camera 1')
        expect(wired.querySelector('.raw-port-value')).toBeNull()
        // An unwired row still says it holds nothing.
        expect(open.querySelector('.raw-port-value')).not.toBeNull()
    })
})
