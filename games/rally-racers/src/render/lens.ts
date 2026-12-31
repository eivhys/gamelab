import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { NOISE } from './light'

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'
const WORLD = `uniform sampler2D depth; uniform mat4 toWorld; uniform vec3 eye;
  vec3 worldAt(vec2 uv) { vec4 p = toWorld * vec4(uv * 2. - 1., texture2D(depth, uv).r * 2. - 1., 1.); return p.xyz / p.w; }`

/**
 * What a real camera adds to the picture: soft contact shadows, glow, motion blur, softness far away, film colors, and grain.
 * Dust and smoke get drawn at half size and laid over the scene, so that they can fade where they touch something.
 * The scene is drawn in full brightness range first.
 */
export function createLens(renderer: THREE.WebGLRenderer, depth: THREE.IUniform) {
  const size = new THREE.Vector2(1, 1), half = { type: THREE.HalfFloatType, depthBuffer: false } as const
  const shot = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(1, 1, THREE.FloatType) })
  const corner = new THREE.WebGLRenderTarget(1, 1, { ...half, type: THREE.UnsignedByteType }), corner2 = corner.clone()
  const glow = new THREE.WebGLRenderTarget(1, 1, { ...half, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  const dust = new THREE.WebGLRenderTarget(1, 1, half)
  const shared = { depth: { value: shot.depthTexture }, toWorld: { value: new THREE.Matrix4() }, eye: { value: new THREE.Vector3() }, frame: { value: 0 }, sunAt: { value: new THREE.Vector3() }, toSun: { value: new THREE.Vector3(0, 1, 0) } }
  const quad = (fragmentShader: string, uniforms: Record<string, THREE.IUniform> = {}) => new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: `varying vec2 vUv; ${fragmentShader}`, uniforms: { ...shared, ...uniforms }, depthTest: false, depthWrite: false, toneMapped: false }))

  const ao = quad(`${WORLD} uniform mat4 toScreen; uniform vec2 px;
    float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
    void main() {
      vec3 p = worldAt(vUv); float far = distance(p, eye); if (far > 90.) { gl_FragColor = vec4(1.); return; }
      vec3 l = worldAt(vUv - vec2(px.x, 0.)), r = worldAt(vUv + vec2(px.x, 0.)), t = worldAt(vUv + vec2(0., px.y)), b = worldAt(vUv - vec2(0., px.y));
      vec3 dx = distance(l, p) < distance(r, p) ? p - l : r - p, dy = distance(b, p) < distance(t, p) ? p - b : t - p, n = normalize(cross(dx, dy));
      float sum = 0., spin = ign(gl_FragCoord.xy) * 6.2831853, R = .75, wide = R / far * .85;
      for (int i = 0; i < 10; i++) {
        float k = (float(i) + .5) / 10., a = spin + float(i) * 2.39996; vec2 uv = vUv + vec2(cos(a), sin(a) * px.y / px.x) * k * min(wide, .16);
        vec3 v = worldAt(uv) - p; float d = length(v); sum += max(0., dot(v, n) / max(d, .001) - .12) * (1. - smoothstep(R * .6, R * 1.6, d));
      }
      // Right in front of the lens there are too few samples for a smooth shadow.
      gl_FragColor = vec4(vec3(clamp(1. - sum * .26 * smoothstep(.2, 1.6, far), 0., 1.)), 1.); }`, { toScreen: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() } })
  const blur = quad(`uniform sampler2D map; uniform vec2 dir; ${WORLD}
    void main() { float d = distance(worldAt(vUv), eye), s = 0., w = 0.;
      for (int i = -5; i <= 5; i++) { vec2 uv = vUv + dir * float(i); float k = exp(-float(i * i) * .06) * (1. - smoothstep(.02, .06, abs(distance(worldAt(uv), eye) - d) / d)); s += texture2D(map, uv).r * k; w += k; }
      gl_FragColor = vec4(vec3(s / max(w, .01)), 1.); }`, { map: { value: corner.texture }, dir: { value: new THREE.Vector2() } })
  // Bright spots, and shafts of light between the trees.
  const bright = quad(`uniform sampler2D map; uniform vec3 sunAt;
    void main() { vec3 c = min(texture2D(map, vUv).rgb, vec3(30.)); gl_FragColor = vec4(c, 1.); }`, { map: { value: shot.texture } })
  const develop = quad(`uniform sampler2D map, ao, glow, dust; uniform mat4 before, carNow, carBefore; uniform vec2 px; uniform vec3 sunAt; uniform sampler2D meter; uniform float frame, blurry, exposure, warm, cold, glass; ${WORLD} ${NOISE}
    vec3 film(vec3 x) { // A gentle filmic curve: soft highlights, and shadows that keep some light
      x = max(vec3(0.), x); vec3 a = x * (x * 2.35 + .025), b = x * (x * 2.27 + .56) + .13; return clamp(a / b, 0., 1.); }
    void main() {
      vec2 mid = vUv - .5; float edge = dot(mid, mid) * glass;
      vec3 p = worldAt(vUv); float far = distance(p, eye); 
      // Where was this spot one frame ago? The car moves with the camera, so it stays sharp.
      vec3 own = (carNow * vec4(p, 1.)).xyz; bool onCar = all(lessThan(abs(own - vec3(0., .25, .15)), vec3(1.15, 1.05, 2.45)));
      vec4 q = before * (onCar ? carBefore * vec4(own, 1.) : vec4(p, 1.)); vec2 go = (vUv - (q.xy / q.w * .5 + .5)) * blurry; go *= min(1., .045 / max(length(go), 1e-5));
      float jitter = h2(gl_FragCoord.xy + frame * 17.) - .5, w = 0.; vec3 c = vec3(0.); float o = 0.;
      // Warm air between here and there takes the edge off what's far away.
      vec2 soft = px * 1.5 * smoothstep(90., 700., far) * step(far, 9000.);
      for (int i = 0; i < 9; i++) {
        vec2 uv = vUv + go * ((float(i) + jitter) / 8. - .5) + vec2(cos(float(i) * 2.4), sin(float(i) * 2.4)) * sqrt(float(i) / 8.) * soft; vec3 k = texture2D(map, uv).rgb;
        // The car must not smear over the road behind it.
        float fine = 1.;
        if (!onCar && i != 4) { vec3 s = (carNow * vec4(worldAt(uv), 1.)).xyz; if (all(lessThan(abs(s - vec3(0., .25, .15)), vec3(1.1, 1., 2.4)))) fine = 0.; }
        c += k * fine; w += fine; o += texture2D(ao, uv).r * fine;
      }
      c /= w; o /= w; if (far > 9000.) o = 1.;
      c *= mix(vec3(1.), vec3(o) * vec3(1.02, 1., .98), .9);
      // Lenses bend red and blue a little differently toward the edges.
      vec2 fringe = mid * edge * .006; c.r = mix(c.r, texture2D(map, vUv + fringe).r * o, step(length(go), .002)); c.b = mix(c.b, texture2D(map, vUv - fringe).b * o, step(length(go), .002));
      vec4 d = texture2D(dust, vUv); c = c * (1. - d.a) + d.rgb;
      vec3 g = textureLod(glow, vUv, 1.5).rgb * .2 + textureLod(glow, vUv, 3.).rgb * .3 + textureLod(glow, vUv, 4.5).rgb * .3 + textureLod(glow, vUv, 6.).rgb * .2;
      c = mix(c, g, .07);
      if (sunAt.z > 0.) { // Light shafts
        vec2 to = (sunAt.xy - vUv) / 14.; vec3 s = vec3(0.); vec2 uv = vUv + to * jitter; float f = 1.;
        for (int i = 0; i < 14; i++) { uv += to; s += max(vec3(0.), textureLod(glow, uv, 1.).rgb - 1.1) * f; f *= .92; }
        c += min(s / 14., vec3(2.)) * .16 * sunAt.z; }
      // The eye gets used to dark forest and bright fields.
      float lum = dot(textureLod(meter, vec2(.5, .42), 9.).rgb, vec3(.3, .55, .15)); c *= exposure * clamp(pow(.42 / max(lum, .02), .45), .65, 1.75);
      c *= 1. - edge * .75;
      c = film(c * .86);
      // Film grade: cool shadows, warm highlights, and slightly muted greens
      float y = dot(c, vec3(.25, .6, .15)); c = mix(vec3(y), c, .9); c *= mix(vec3(.97, 1., 1.035 + cold), vec3(1.025 + warm, 1., .97 - warm), smoothstep(.1, .75, y));
      c += (h2(gl_FragCoord.xy + frame * 31.7) + h2(gl_FragCoord.yx - frame * 13.1) - 1.) * mix(.007, .005, y);
      gl_FragColor = linearToOutputTexel(vec4(c, 1.)); }`, {
    map: { value: shot.texture }, ao: { value: corner.texture }, glow: { value: glow.texture }, dust: { value: dust.texture }, before: { value: new THREE.Matrix4() }, carNow: { value: new THREE.Matrix4() }, carBefore: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() },
    meter: { value: glow.texture }, glass: { value: 1 }, blurry: { value: 0 }, exposure: { value: 1 }, warm: { value: 0 }, cold: { value: 0 },
  })
  const u = (q: FullScreenQuad) => (q.material as THREE.ShaderMaterial).uniforms
  const now = new THREE.Matrix4(), sun = new THREE.Vector3()
  const whole = new THREE.Vector2()
  let fresh = true
  return {
    /** Holds the picture's brightness. Side screens borrow it from the middle one. */
    meter: glow.texture,
    look(o: { toSun: THREE.Vector3; exposure: number; warm: number; cold: number }) {
      shared.toSun.value.copy(o.toSun)
      for (const k of ['exposure', 'warm', 'cold'] as const) u(develop)[k].value = o[k]
      fresh = true
    },
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, car: THREE.Object3D, dt: number, cut: boolean, clouds: THREE.Scene, part = [0, 1], meter?: THREE.Texture) {
      renderer.getSize(whole)
      const ratio = renderer.getPixelRatio(), x = part[0] * whole.x, wide = (part[1] - part[0]) * whole.x
      size.set(Math.round(wide * ratio), Math.round(whole.y * ratio))
      depth.value = shot.depthTexture
      u(develop).meter.value = meter ?? glow.texture
      // One lens per screen would darken the seams between them.
      u(develop).glass.value = wide < whole.x ? 0 : 1
      if (shot.width !== size.x || shot.height !== size.y) {
        const w = Math.max(1, size.x >> 1), h = Math.max(1, size.y >> 1)
        shot.setSize(size.x, size.y); corner.setSize(w, h); corner2.setSize(w, h); glow.setSize(w, h); dust.setSize(w, h)
        u(ao).px.value.set(1 / w, 1 / h); u(develop).px.value.set(1 / size.x, 1 / size.y)
      }
      shared.frame.value = (shared.frame.value + 1) % 64
      renderer.setRenderTarget(shot)
      renderer.render(scene, camera)
      renderer.setRenderTarget(dust)
      renderer.render(clouds, camera)
      now.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      shared.toWorld.value.copy(now).invert(); shared.eye.value.copy(camera.position)
      car.updateMatrixWorld()
      const d = u(develop)
      d.carNow.value.copy(car.matrixWorld).invert()
      if (fresh || cut) { d.before.value.copy(now); d.carBefore.value.copy(car.matrixWorld) }
      fresh = false
      // A film camera keeps its shutter open for half of a 24 fps frame.
      d.blurry.value = Math.min(1, 0.0065 / Math.max(0.004, dt)) * (dt > 0 ? 1 : 0)
      sun.copy(shared.toSun.value).multiplyScalar(5000).add(camera.position).project(camera)
      const off = Math.max(Math.abs(sun.x), Math.abs(sun.y)), ahead = sun.z < 1
      shared.sunAt.value.set(sun.x / 2 + 0.5, sun.y / 2 + 0.5, ahead ? Math.max(0, Math.min(1, (1.5 - off) * 2)) : 0)
      renderer.setRenderTarget(corner); ao.render(renderer)
      for (const [from, to, x, y] of [[corner, corner2, 1 / corner.width, 0], [corner2, corner, 0, 1 / corner.height]] as const) { u(blur).map.value = from.texture; u(blur).dir.value.set(x, y); renderer.setRenderTarget(to); blur.render(renderer) }
      renderer.setRenderTarget(glow); bright.render(renderer)
      renderer.setRenderTarget(null)
      renderer.setViewport(x, 0, wide, whole.y); renderer.setScissor(x, 0, wide, whole.y); renderer.setScissorTest(true)
      develop.render(renderer)
      renderer.setScissorTest(false); renderer.setViewport(0, 0, whole.x, whole.y)
      d.before.value.copy(now); d.carBefore.value.copy(car.matrixWorld)
    },
  }
}
