import * as THREE from 'three'
import './air'

/** Soft noise for shaders. Coordinates reach 8 km here, which is too much for the usual sine hash. */
export const NOISE = `
  float h2(vec2 p) { p = mod(p, 1013.); vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }`

/** Half the width of what each shadow map covers, in meters. */
export const NEAR_MAP = 34, FAR_MAP = 210
/** Tells a shadow shader which of the two maps it is drawing. */
export const IN_NEAR_MAP = `projectionMatrix[0][0] > ${(2 / (NEAR_MAP + FAR_MAP)).toFixed(5)}`

/** Dims the light from the sky where little of it gets in. `amount` is a shader expression. */
export function occlude(s: { fragmentShader: string }, amount: string) {
  s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', `float open = ${amount}; reflectedLight.indirectDiffuse *= open; reflectedLight.indirectSpecular *= open;`)
}

// One sun with two shadow maps: a sharp one around the car, and a wide one for the forest. The second light is black, and only
// lends its shadow map to the first.
const C = THREE.ShaderChunk, LINE = /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \].*?: 1\.0;/
if (LINE.test(C.lights_fragment_begin)) {
  C.lights_fragment_begin = C.lights_fragment_begin.replace(LINE, `
    #if UNROLLED_LOOP_INDEX == 0
      directLight.color *= receiveShadow ? sunShadow() : 1.0;
      #ifdef USE_FOG
        directLight.color *= cloudShade( cameraPosition + vAir );
      #endif
    #endif`)
  const one = (i: number) => `getShadow( directionalShadowMap[ ${i} ], directionalLightShadows[ ${i} ].shadowMapSize, directionalLightShadows[ ${i} ].shadowIntensity, directionalLightShadows[ ${i} ].shadowBias, directionalLightShadows[ ${i} ].shadowRadius, vDirectionalShadowCoord[ ${i} ] )`
  C.shadowmap_pars_fragment += `
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
      float sunShadow() {
        vec3 c = abs( vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w - .5 );
        float inside = 1. - smoothstep( .42, .49, max( c.x, max( c.y, c.z ) ) ), a = 1., b = 1.;
        if ( inside > 0. ) a = ${one(0)};
        if ( inside < 1. ) b = ${one(1)};
        return mix( b, a, inside );
      }
    #endif`
}

export function createSun(color: number, power: number, toSun: THREE.Vector3) {
  const make = (half: number, size: number, c: number) => {
    const l = new THREE.DirectionalLight(c, power)
    l.castShadow = true
    l.shadow.mapSize.set(size, size)
    Object.assign(l.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: half * 2 + 260 })
    return l
  }
  const near = make(NEAR_MAP, 3072, color), far = make(FAR_MAP, 3072, 0)
  near.shadow.bias = -0.0003; near.shadow.normalBias = 0.03
  far.shadow.bias = -0.001; far.shadow.normalBias = 0.35; far.shadow.radius = 1.4
  far.shadow.autoUpdate = false
  const group = new THREE.Group(), at = new THREE.Vector3(), last = new THREE.Vector3(1e9, 0, 0)
  group.add(near, near.target, far, far.target)
  const put = (l: THREE.DirectionalLight, half: number) => {
    // Move in whole pixels, so shadow edges don't crawl.
    const px = ((half * 2) / 3072) * 8
    l.target.position.set(Math.round(at.x / px) * px, Math.round(at.y / px) * px, Math.round(at.z / px) * px)
    l.position.copy(l.target.position).addScaledVector(toSun, half + 130)
  }
  return {
    group,
    /** The wide shadow map, for what draws outside the scene. */
    shade: { shade: { get value() { return far.shadow.map?.depthTexture ?? null } }, toShade: { value: far.shadow.matrix } },
    /** Follows the view. The wide map only redraws every few meters. */
    update(focus: THREE.Vector3, ahead: THREE.Vector3, push: number, force: boolean) {
      put((at.copy(focus).addScaledVector(ahead, push * 20), near), NEAR_MAP)
      at.copy(focus).addScaledVector(ahead, push * 130)
      if (!force && last.distanceToSquared(at) < 100) return
      last.copy(at)
      put(far, FAR_MAP)
      far.shadow.needsUpdate = true
    },
    dispose() { near.shadow.map?.dispose(); far.shadow.map?.dispose() },
  }
}
