import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'

// The world's lens: three.js's own EffectComposer (the chain HdrBloom.jsx already
// uses for the rooms) — the scene into a half-float buffer, a glow only on light
// brighter than white (the cyan line and door edges, never the pages), then tone
// mapping, then one last pass of vignette and a light film grain in screen space.
// Desktop only: a phone draws the scene straight (NewWorld.jsx).
const GrainVignetteShader = {
    uniforms: {
        tDiffuse: { value: null },
        time: { value: 0 },
        grain: { value: 0.035 },
        vignette: { value: 1.15 }
    },
    vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse;
        uniform float time;
        uniform float grain;
        uniform float vignette;
        varying vec2 vUv;
        float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
            vec4 color = texture2D(tDiffuse, vUv);
            // Our white type and the cyan (a channel at full) leave this pass untouched.
            float exact = step(0.996, max(color.r, max(color.g, color.b)));
            float edge = smoothstep(0.95, 0.25, length(vUv - 0.5) * vignette);
            color.rgb *= mix(mix(0.42, 1.0, edge), 1.0, exact);
            float n = rand(vUv * vec2(1733.0, 977.0) + fract(time) * 61.0) - 0.5;
            color.rgb += n * grain * (1.0 - exact);
            gl_FragColor = color;
        }
    `
}

export default function WorldPost({ strength = 0.45, radius = 0.5, threshold = 1.0 }) {
    const { gl, scene, camera, size } = useThree()
    const chain = useMemo(() => {
        const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 })
        const composer = new EffectComposer(gl, target)
        composer.addPass(new RenderPass(scene, camera))
        composer.addPass(new UnrealBloomPass(new Vector2(256, 256), strength, radius, threshold))
        composer.addPass(new OutputPass())
        const grain = new ShaderPass(GrainVignetteShader)
        composer.addPass(grain)
        return { composer, grain }
    }, [gl, scene, camera, strength, radius, threshold])

    useEffect(() => {
        chain.composer.setPixelRatio(gl.getPixelRatio())
        chain.composer.setSize(size.width, size.height)
    }, [chain, gl, size])

    useEffect(() => () => chain.composer.dispose(), [chain])

    // Priority 1: this frame loop draws the picture, R3F's own render steps aside.
    useFrame((_, delta) => {
        chain.grain.uniforms.time.value += delta
        chain.composer.render(delta)
    }, 1)

    return null
}
