import { describe, expect, it } from 'vitest'
import {
    BASE_LAYER_ID,
    MAX_EXTRA_LAYERS,
    addLayer,
    allLayersOf,
    layerBlendCss,
    layerNumbersOf,
    layerOneValue,
    layersInUse,
    patchLayer,
    removeLayer
} from './mapLayers.js'

describe('mapLayers helpers', () => {
    it('addLayer adds an empty screen layer on top and caps at 3 extra', () => {
        let layers = []
        layers = addLayer(layers, 'a')
        expect(layers).toEqual([{ id: 'a', playing: '', opacity: 1, blend: 'screen' }])
        layers = addLayer(layers, 'b')
        layers = addLayer(layers, 'c')
        expect(layers).toHaveLength(MAX_EXTRA_LAYERS)
        const full = addLayer(layers, 'd')
        expect(full).toHaveLength(3)
        expect(full.map((layer) => layer.id)).toEqual(['a', 'b', 'c'])
    })

    it('patchLayer clamps opacity, resets an unknown blend, and drops bypass:false', () => {
        const layers = [{ id: 'a', playing: 'v', opacity: 1, blend: 'add', bypass: true }, { id: 'b', playing: '', opacity: 1, blend: 'screen' }]
        expect(patchLayer(layers, 'a', { opacity: 5 })[0].opacity).toBe(1)
        expect(patchLayer(layers, 'a', { opacity: -2 })[0].opacity).toBe(0)
        expect(patchLayer(layers, 'a', { blend: 'wobble' })[0].blend).toBe('screen')
        expect(patchLayer(layers, 'a', { blend: 'multiply' })[0].blend).toBe('multiply')
        expect('bypass' in patchLayer(layers, 'a', { bypass: false })[0]).toBe(false)
        expect(patchLayer(layers, 'a', { opacity: 0.4 })[0].bypass).toBe(true)
        expect(patchLayer(layers, 'a', { opacity: 0.4 })[1]).toBe(layers[1])
    })

    it('removeLayer removes by id', () => {
        const layers = [{ id: 'a' }, { id: 'b' }]
        expect(removeLayer(layers, 'a')).toEqual([{ id: 'b' }])
        expect(removeLayer(layers, 'zzz')).toEqual(layers)
        expect(removeLayer(undefined, 'a')).toEqual([])
    })

    it('allLayersOf numbers bottom to top with Layer 1 from playing', () => {
        const all = allLayersOf({ playing: 'one', layers: [{ id: 'a', playing: 'two', opacity: 0.5, blend: 'add' }, { id: 'b', playing: '', opacity: 1, blend: 'screen' }] })
        expect(all.map((layer) => layer.number)).toEqual([1, 2, 3])
        expect(all[0]).toMatchObject({ id: BASE_LAYER_ID, playing: 'one', opacity: 1, bypass: false })
        expect(all[1].id).toBe('a')
        expect(all[2].id).toBe('b')
        expect(allLayersOf({})).toHaveLength(1)
    })

    it('layersInUse is false for a plain mapping, true for layer1 fader, bypass or any extra layer', () => {
        expect(layersInUse({ playing: 'v' })).toBe(false)
        expect(layersInUse({})).toBe(false)
        expect(layersInUse({ layer1: { opacity: 0.5 } })).toBe(true)
        expect(layersInUse({ layer1: { bypass: true } })).toBe(true)
        expect(layersInUse({ layers: [{ id: 'a', playing: '', opacity: 1, blend: 'screen' }] })).toBe(true)
    })

    it('layerOneValue is null for defaults, and null survives JSON where undefined would not', () => {
        expect(layerOneValue({ opacity: 1, bypass: false })).toBeNull()
        expect(layerOneValue()).toBeNull()
        expect(JSON.parse(JSON.stringify({ layer1: layerOneValue({ opacity: 1, bypass: false }) }))).toEqual({ layer1: null })
        expect(JSON.stringify({ layer1: layerOneValue({ opacity: 1, bypass: false }) })).toContain('"layer1"')
        expect(layerOneValue({ opacity: 0.3 })).toEqual({ opacity: 0.3 })
        expect(layerOneValue({ opacity: 0, bypass: true })).toEqual({ opacity: 0, bypass: true })
    })

    it('layerBlendCss maps add to plus-lighter and unknown to normal', () => {
        expect(layerBlendCss('add')).toBe('plus-lighter')
        expect(layerBlendCss('screen')).toBe('screen')
        expect(layerBlendCss('normal')).toBe('normal')
        expect(layerBlendCss('nope')).toBe('normal')
        expect(layerBlendCss(undefined)).toBe('normal')
    })

    it('layerNumbersOf finds a clip on two layers', () => {
        const mapping = { playing: 'x', layers: [{ id: 'a', playing: 'y' }, { id: 'b', playing: 'x' }] }
        expect(layerNumbersOf(mapping, 'x')).toEqual([1, 3])
        expect(layerNumbersOf(mapping, 'y')).toEqual([2])
        expect(layerNumbersOf(mapping, 'q')).toEqual([])
        expect(layerNumbersOf(mapping, '')).toEqual([])
    })
})
