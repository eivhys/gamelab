import * as THREE from 'three'
import type { Look } from './look'

const plain = () => ({ x: 0, y: 0, z: 0, w: 0 })
/**
 * The air between you and what you see. Every material reads these same values, as three.js copies vectors for each material but
 * shares plain objects.
 */
export const AIR = {
  airSun: { value: plain() }, airColor: { value: plain() }, airGlow: { value: plain() },
  /** Haze per meter, mist per meter at `MIST_LEVEL`, and how strong and how far along the clouds' shadows are. */
  airMix: { value: plain() },
}
/** The mist lies in the low land. The road runs from 87 to 178 m above the sea. */
const MIST_LEVEL = 100, MIST_DEPTH = 15

export const AIR_PARS = `
  uniform vec3 airSun, airColor, airGlow; uniform vec4 airMix;
  // What the air itself looks like in one direction. It glows toward the sun.
  vec3 airLight(vec3 ray) { float s = max(0., dot(ray, airSun)); return airColor + airGlow * (pow(s, 4.) * .22 + pow(s, 32.) * .5); }
  // Haze is even, and mist thins out with height, summed up along the way there. Blue light scatters the most, so far things turn blue before they fade.
  vec3 airKeeps(vec3 to) {
    float far = length(to), k = to.y / ${MIST_DEPTH}., low = exp(-max(cameraPosition.y - ${MIST_LEVEL}., -15.) / ${MIST_DEPTH}.);
    float mist = low * (abs(k) < .001 ? 1. : (1. - exp(-max(k, -8.))) / k);
    return exp(-far * (airMix.x + airMix.y * mist) * vec3(.78, 1., 1.3)); }
  vec3 air(vec3 c, vec3 to) { vec3 keeps = airKeeps(to); return c * keeps + airLight(to / max(length(to), .001)) * (1. - keeps); }
  float airHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float airNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(airHash(i), airHash(i + vec2(1, 0)), f.x), mix(airHash(i + vec2(0, 1)), airHash(i + vec2(1, 1)), f.x), f.y); }
  // Shadows of clouds drift over the land.
  float cloudShade(vec3 at) {
    if (airMix.z <= 0.) return 1.;
    vec2 p = (at.xz - airSun.xz / airSun.y * at.y) * .0034 + vec2(airMix.w, airMix.w * .4) + 40.;
    return 1. - airMix.z * smoothstep(.46, .66, airNoise(p) * .7 + airNoise(p * 2.7) * .3); }`

// This replaces the fog in every built-in material.
const C = THREE.ShaderChunk
C.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vAir;\n#endif'
C.fog_vertex = '#ifdef USE_FOG\nvAir = ( vec4( mvPosition.xyz, 0. ) * viewMatrix ).xyz;\n#endif'
C.fog_pars_fragment = `#ifdef USE_FOG\nvarying vec3 vAir;${AIR_PARS}\n#endif`
C.fog_fragment = '#ifdef USE_FOG\ngl_FragColor.rgb = air( gl_FragColor.rgb, vAir );\n#endif'
for (const s of Object.values(THREE.ShaderLib)) Object.assign(s.uniforms, AIR)

export function setAir(look: Look, toSun: THREE.Vector3) {
  const c = new THREE.Color(look.fog), g = new THREE.Color(look.sunColor).multiplyScalar(look.glow)
  Object.assign(AIR.airSun.value, { x: toSun.x, y: toSun.y, z: toSun.z })
  Object.assign(AIR.airColor.value, { x: c.r, y: c.g, z: c.b })
  Object.assign(AIR.airGlow.value, { x: g.r, y: g.g, z: g.b })
  Object.assign(AIR.airMix.value, { x: look.haze, y: look.mist, z: look.clouds, w: 0 })
}
/** Moves the clouds' shadows with the wind. */
export const driftClouds = (seconds: number) => { AIR.airMix.value.w = seconds * 0.02 }
