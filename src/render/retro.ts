import * as THREE from 'three'

export const FOG = 0x39406e
const LINES = 270

/** Shared by every material: half the render size, used to snap vertices to the pixel grid. */
const grid = { value: new THREE.Vector2(240, 135) }
const time = { value: 0 }

export type RetroOptions = { glow?: number; glowPower?: number; glitch?: { value: number }; flash?: { value: number }; dissolve?: { value: number }; slice?: boolean }

/** A flat-shaded material with wobbling vertices and optional curse effects. */
export function retro(color: THREE.ColorRepresentation, o: RetroOptions = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({
    color,
    flatShading: true,
    emissive: o.glow ?? 0x000000,
    emissiveIntensity: o.glowPower ?? 1,
  })
  const glitch = o.glitch ?? { value: 0 }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uGrid: grid, uTime: time, uGlitch: glitch, uFlash: o.flash ?? { value: 0 }, uDissolve: o.dissolve ?? { value: 0 }, uSlice: { value: o.slice ? 1 : 0 } })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uGrid; uniform float uSlice; varying vec3 vSpot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = position;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        float band = floor((modelMatrix * vec4(transformed, 1.0)).y * 7.0);
        gl_Position.x += uSlice * (fract(sin(band * 91.7) * 437.5) - 0.5) * 0.02 * gl_Position.w;
        gl_Position.xy = floor(gl_Position.xy / gl_Position.w * uGrid + 0.5) / uGrid * gl_Position.w;`,
      )
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uGlitch, uTime, uFlash, uDissolve; varying vec3 vSpot;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), uFlash);')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float crumb = fract(sin(dot(floor(vSpot * 6.0), vec3(41.3, 17.9, 63.1))) * 24634.6);
        if (crumb < uDissolve) discard;
        float cell = fract(sin(dot(floor(vSpot * 5.0), vec3(12.9, 78.2, 37.7)) + floor(uTime * 3.0)) * 43758.5);
        if (cell < uGlitch * 0.3) diffuseColor.rgb = cell < uGlitch * 0.1 ? vec3(0.9, 0.05, 0.8) : diffuseColor.brg * 1.6;`,
      )
  }
  return m
}

/** Draws the scene at low resolution, then scales it up with dithering and few color steps. */
export function createRetroRenderer(canvas: HTMLCanvasElement, wobble: boolean) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false })
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    type: THREE.HalfFloatType,
  })
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      depthTest: false,
      uniforms: { tex: { value: target.texture }, size: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        varying vec2 vUv; uniform sampler2D tex; uniform vec2 size;
        float bayer2(vec2 a) { a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
        float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
        void main() {
          vec3 c = pow(clamp(texture2D(tex, vUv).rgb, 0.0, 1.0), vec3(1.0 / 2.2));
          gl_FragColor = vec4(floor(c * 14.0 + bayer4(vUv * size)) / 14.0, 1.0);
        }`,
    }),
  )
  screen.frustumCulled = false
  const flat = new THREE.Camera()
  let shown = ''

  return {
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, seconds: number) {
      const { clientWidth: w, clientHeight: h } = canvas
      if (!w || !h) return
      if (shown !== `${w}x${h}`) {
        shown = `${w}x${h}`
        const low = new THREE.Vector2(Math.round((LINES * w) / h), LINES)
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
        renderer.setSize(w, h, false)
        target.setSize(low.x, low.y)
        screen.material.uniforms.size.value.copy(low)
        // Without wobble, the grid is too fine to notice.
        grid.value.copy(low).multiplyScalar(wobble ? 0.5 : 50)
        camera.aspect = w / h
        camera.updateProjectionMatrix()
      }
      time.value = wobble ? seconds : 0
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      renderer.render(screen, flat)
    },
  }
}
