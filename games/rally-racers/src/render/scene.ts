import * as THREE from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import type { Car, Hit } from '../car'
import { type Screens, SCREENS, windowOf } from '../rig'
import type { SeasonId } from '../season'
import { FINISH, START, type World } from '../world'
import { AIR, AIR_PARS, driftClouds, setAir } from './air'
import { type CarModel, createCarModel } from './car'
import { STRIP, farMesh, groundMaterial, houseMeshes, roadMesh, tileMesh, waterMesh } from './land'
import { createLens } from './lens'
import { createSun } from './light'
import { LOOKS } from './look'
import { createParticles } from './particles'
import { createPlants } from './plants'

const urls = import.meta.glob<string>('../../assets/{*.webp,*.hdr,trees.bin}', { eager: true, import: 'default', query: '?url' })
const asset = (name: string) => urls[`../../assets/${name}`]
export const VIEWS = ['chase', 'far', 'hood', 'cockpit'] as const
export type View = (typeof VIEWS)[number]

export function createStage(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  // The lens develops the picture.
  renderer.toneMapping = THREE.NoToneMapping
  const depth: THREE.IUniform = { value: null }
  /** One lens for each screen. The side ones only get made when you have them. */
  const lenses = [createLens(renderer, depth)], eyes = [0, 1, 2].map(() => new THREE.PerspectiveCamera())
  let screens: Screens = SCREENS
  const camera = new THREE.PerspectiveCamera(58, 1, 0.12, 14000)
  let detail = Math.min(devicePixelRatio, 1.75)
  function resize() {
    renderer.setPixelRatio(detail)
    renderer.setSize(innerWidth, innerHeight, false)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()

  const textures = new Map<string, Promise<THREE.Texture>>()
  const picture = (name: string, color = false, repeat = true) => {
    const old = textures.get(name)
    if (old) return old
    const p = new THREE.TextureLoader().loadAsync(asset(name)).then((t) => {
      if (color) t.colorSpace = THREE.SRGBColorSpace
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.anisotropy = 8
      return t
    })
    textures.set(name, p)
    return p
  }

  /** Builds the stage in one season. */
  async function build(world: World, id: SeasonId) {
    const look = LOOKS[id]
    const both = (n: string) => [picture(`${n}-color.webp`, true), picture(`${n}-normal.webp`)]
    const [road, roadN, gravel, gravelN, floor, floorN, grass, grassN, rock, rockN, boughs, boughsN] = await Promise.all(['road', 'gravel', look.floor, 'grass', 'rock', 'boughs'].flatMap(both))
    const [moss, bark, meadow, sky, hdr, trees] = await Promise.all([
      picture('forest-color.webp', true), picture('bark.webp', true), picture('meadow.webp', true, false), picture(`${id}-sky.webp`, true, false),
      new HDRLoader().loadAsync(asset(`${id}.hdr`)), fetch(asset('trees.bin')).then((r) => r.arrayBuffer()),
    ])
    const scene = new THREE.Scene()
    // This only turns the air on. `air.ts` says what it does.
    scene.fog = new THREE.Fog(look.fog)
    hdr.mapping = THREE.EquirectangularReflectionMapping
    const pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromEquirectangular(hdr)
    scene.environment = env.texture
    scene.environmentIntensity = look.light
    pmrem.dispose()

    // The sun shines from the brightest spot in the picture.
    const { data, width, height } = hdr.image as unknown as { data: Uint16Array; width: number; height: number }
    const ch = data.length / width / height
    let bright = 0, spot = 0
    for (let i = 0; i < (width * height) / 2; i++) {
      const v = data[i * ch] + data[i * ch + 1] + data[i * ch + 2]
      if (v > bright) { bright = v; spot = i }
    }
    const lat = Math.max(0.2, (0.5 - (Math.floor(spot / width) + 0.5) / height) * Math.PI), lon = (((spot % width) + 0.5) / width - 0.5) * Math.PI * 2
    const toSun = new THREE.Vector3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat))
    hdr.dispose()
    setAir(look, toSun)
    const sun = createSun(look.sunColor, look.sun, toSun)
    // Light bounces off the ground, and the sky pictures don't include that.
    scene.add(sun.group, new THREE.HemisphereLight(0x000000, look.snow ? 0xc8d4e4 : 0x8a7a5c, look.snow ? 0.8 : 0.9))

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(12000, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, fog: false,
        uniforms: { ...AIR, map: { value: sky }, power: { value: look.sky }, disc: { value: look.disc } },
        vertexShader: 'varying vec3 v; void main() { v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `varying vec3 v; uniform sampler2D map; uniform float power, disc;${AIR_PARS}
          void main() { vec3 d = normalize(v); float u = atan(d.z, d.x) / 6.2831853 + .5, h = asin(d.y) / 3.14159265;
            // The picture holds the sky down to a little below the horizon.
            float y = clamp(1. - (.5 - h) / .53125, .002, .998);
            vec3 c = textureGrad(map, vec2(u, y), vec2(dFdx(d.x) * .2, 0.), vec2(0., dFdy(d.y) * .4)).rgb; c = c * power + c * c * c * .7;
            float s = max(0., dot(d, airSun)); c += disc * vec3(1., .9, .72) * (smoothstep(.99985, .99995, s) * 60. + pow(s, 900.) * 3. + pow(s, 60.) * .25);
            // At the horizon you look through so much air that hills and sky get the same color.
            gl_FragColor = vec4(mix(c, airLight(d), exp(-max(0., d.y) * .009 / airMix.x)), 1.);
          }`,
      }),
    )
    dome.renderOrder = -1
    dome.frustumCulled = false
    scene.add(dome)

    const ground = groundMaterial({ road, roadN, gravel, gravelN, floor, floorN, grass, grassN, moss }, look)
    const lake = new THREE.MeshStandardMaterial({ color: look.water, roughness: look.snow ? 0.7 : 0.06, metalness: 0, envMapIntensity: 1.2 })
    const houses = houseMeshes(world, look)
    scene.add(farMesh(world, look), houses)
    const plants = createPlants(renderer, world, trees, { boughs, boughsN, bark, meadow, rock, rockN }, look, toSun)
    scene.add(plants.group)
    scene.add(props(world))
    const film = { toSun, exposure: look.exposure, warm: look.warm, cold: look.snow ? 0.03 : 0 }
    lenses.forEach((l) => l.look(film))

    const model: CarModel = createCarModel(look)
    scene.add(model.root)
    // The car reflects the forest it drives through. One side of the view is drawn per frame, and then the set is used at once.
    const around = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType }), looker = new THREE.CubeCamera(0.3, 9000, around)
    const mirror = new THREE.PMREMGenerator(renderer)
    let side = -1, shine: THREE.WebGLRenderTarget | undefined
    const seen = new THREE.Vector3(1e9, 0, 0)
    function reflect() {
      if (side < 0) {
        if (seen.distanceToSquared(model.root.position) < 24 ** 2) return
        seen.copy(model.root.position)
        looker.position.copy(seen).y += 0.9
        if (looker.coordinateSystem !== renderer.coordinateSystem) { looker.coordinateSystem = renderer.coordinateSystem; looker.updateCoordinateSystem() }
        looker.updateMatrixWorld()
        side = 0
      }
      if (side < 6) {
        const auto = renderer.shadowMap.autoUpdate
        renderer.shadowMap.autoUpdate = false
        model.root.visible = particles.points.visible = false
        renderer.setRenderTarget(around, side++)
        renderer.render(scene, looker.children[looker.children.length - 6 + side - 1] as THREE.Camera)
        renderer.setRenderTarget(null)
        model.root.visible = particles.points.visible = true
        renderer.shadowMap.autoUpdate = auto
        return
      }
      const next = mirror.fromCubemap(around.texture)
      model.reflect(next.texture)
      shine?.dispose()
      shine = next
      side = -1
    }
    const particles = createParticles(look, depth, sun.shade)
    scene.add(particles.points)

    // Land and road pieces come and go with the car.
    type Piece = { group: THREE.Group; own: THREE.BufferGeometry[] }
    const tiles = new Map<string, Piece>(), strips = new Map<number, Piece>()
    const drop = (p: Piece) => {
      scene.remove(p.group)
      p.own.forEach((g) => g.dispose())
      p.group.traverse((o) => o instanceof THREE.InstancedMesh && o.dispose())
    }
    /** Loads what's missing around `s`. Returns whether anything is left to load. */
    function stream(s: number, most: number): boolean {
      let left = most
      const REACH = look.haze > 0.0014 ? 1100 : 1500, S = world.SIZE
      const wantTiles = new Set<string>()
      for (let a = -250; a < REACH; a += 45) {
        const p = world.at(Math.min(world.length, Math.max(0, s + a)))
        const wide = a < 700 ? 1 : 0
        for (let i = -wide; i <= wide; i++) for (let j = -wide; j <= wide; j++) {
          const x = p.x + i * S * 0.75, z = p.z + j * S * 0.75, k = `${Math.floor(x / S)},${Math.floor(z / S)}`
          if (wantTiles.has(k) || !world.hasTile(x, z)) continue
          wantTiles.add(k)
          if (tiles.has(k)) continue
          if (left-- <= 0) return true
          const t = world.tile(x, z)!, land = tileMesh(world, t, ground), far = plants.distant(t), water = waterMesh(t, world.T, world.cell, lake), group = new THREE.Group()
          group.add(land, far)
          if (water) group.add(water)
          scene.add(group)
          tiles.set(k, { group, own: [land.geometry, far.geometry, ...(water ? [water.geometry] : [])] })
        }
      }
      const first = Math.floor((s - 140) / STRIP), last = Math.floor((s + 900) / STRIP)
      for (let i = Math.max(0, first); i <= last && i * STRIP < world.length; i++) {
        if (strips.has(i)) continue
        if (left-- <= 0) return true
        const road = roadMesh(world, i * STRIP, ground), group = new THREE.Group()
        group.add(road, plants.undergrowth(i * STRIP, STRIP))
        scene.add(group)
        strips.set(i, { group, own: [road.geometry] })
      }
      for (const [i, p] of strips) {
        if (i < first - 1 || i > last + 2) { drop(p); strips.delete(i) }
        else p.group.children[1].visible = Math.abs(i * STRIP + STRIP / 2 - s) < 175
      }
      for (const [k, p] of tiles) if (!wantTiles.has(k)) { drop(p); tiles.delete(k) }
      return false
    }

    // Pieces that fell off the car
    const debris: { o: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3; age: number }[] = []
    const eye = new THREE.Vector3(), aim = new THREE.Vector3(), v = new THREE.Vector3(), q = new THREE.Quaternion(), back = new THREE.Vector3(0, 0, 1)
    let shake = 0, seconds = 0, fresh = true
    /** Whether the last picture covered three screens. */
    let wide = false
    /** How long each wheel has been in the air, in seconds. */
    const flying = [0, 0, 0, 0]

    function impact(hits: Hit[]) {
      for (const h of hits) {
        model.dent(h)
        shake = Math.min(1, shake + h.force * 0.06)
        if (h.kind !== 'landing') {
          v.set(...h.at).applyQuaternion(model.root.quaternion).add(model.root.position)
          particles.burst(v, Math.min(40, 6 + h.force * 3), h.kind === 'ground' || h.kind === 'rock' ? 'stone' : 'splinter')
        }
      }
    }

    function draw(car: Car, view: View, input: { brake: number; lookBack: boolean }, kilometers: number, dt: number, orbit?: number) {
      seconds += dt
      model.update(car, input.brake > 0.05, kilometers, dt)
      const speed = car.speed()
      for (const l of model.loose.splice(0)) {
        scene.add(l.object)
        debris.push({ o: l.object, v: new THREE.Vector3(...car.vel).multiplyScalar(0.75).add(l.push.applyQuaternion(model.root.quaternion).multiplyScalar(2.5)).add(v.set(0, 2.2, 0)), spin: new THREE.Vector3(Math.sin(seconds * 91) * 5, Math.cos(seconds * 57) * 4, Math.sin(seconds * 33) * 5), age: 0 })
      }
      for (const d of debris) {
        if (d.v.lengthSq() < 0.05 && d.age > 1) continue
        d.age += dt
        d.v.y -= 9.81 * dt
        d.o.position.addScaledVector(d.v, dt)
        d.o.quaternion.premultiply(q.setFromAxisAngle(v.copy(d.spin).normalize(), d.spin.length() * dt))
        const g = world.height(d.o.position.x, d.o.position.z) + 0.1
        if (d.o.position.y < g) {
          d.o.position.y = g
          d.v.y = Math.abs(d.v.y) * 0.25
          d.v.x *= 0.9; d.v.z *= 0.9
          d.spin.multiplyScalar(0.82)
          if (Math.abs(d.v.y) < 0.4 && Math.hypot(d.v.x, d.v.z) < 0.6) d.v.set(0, 0, 0)
        }
      }

      // Dust and stones from the tires, and smoke from what's broken
      car.wheels.forEach((w, i) => {
        if (!w.contact) { flying[i] += dt; return }
        if (flying[i] > 0.12) particles.land(v.set(w.x, w.y, w.z), car.vel, Math.min(2, flying[i] * 2.5))
        flying[i] = 0
        const throwing = Math.min(1, (speed / 38 + w.slide / 14) * 0.75) * look.dustAmount * (w.surface === 'road' ? 1 : look.snow ? 1.4 : 0.45)
        particles.dust(v.set(w.x, w.y + 0.12, w.z), car.vel, i % 2 ? 1 : -1, i, throwing * (i > 1 ? 1.2 : 0.5), dt)
        if (w.slide > 4 || speed > 24) particles.stones(v, car.vel, Math.min(1, w.slide / 12 + speed / 90), dt)
      })
      v.set(0, 0.4, -1.4).applyQuaternion(model.root.quaternion).add(model.root.position)
      if (car.engine.temp > 112) particles.smoke(v, 0xe8ecf0, Math.min(1, (car.engine.temp - 112) / 14), car.vel, dt)
      if (car.health.engine < 0.45) particles.smoke(v, car.health.engine <= 0 ? 0x26241f : 0x5a5650, 0.25 + (0.45 - car.health.engine) * 1.6, car.vel, dt)
      if (look.snow) particles.snowfall(camera.position, car.vel, dt)

      // Camera
      const cut = fresh
      model.cabin.sit(view === 'cockpit' && orbit === undefined)
      const quat = model.root.quaternion, pos = model.root.position
      shake = Math.max(0, shake - dt * 2.2)
      const rumble = Math.min(1, speed / 55) * 0.012 + shake * 0.11
      const jx = Math.sin(seconds * 61) * Math.sin(seconds * 23) * rumble, jy = Math.sin(seconds * 73 + 1) * Math.sin(seconds * 31) * rumble
      if (orbit !== undefined) {
        const r = innerWidth < innerHeight ? 8.4 : 5.6
        camera.position.set(pos.x + Math.sin(orbit) * r, 0, pos.z + Math.cos(orbit) * r)
        camera.position.y = Math.max(world.height(camera.position.x, camera.position.z) + 0.5, pos.y + 0.75)
        camera.lookAt(pos.x, pos.y + 0.15, pos.z)
        camera.fov = 42
        fresh = true
      } else if (view === 'hood' || view === 'cockpit') {
        const at = view === 'hood' ? v.set(0, 0.68, -0.62) : v.set(-0.36, 0.63, 0.13)
        camera.position.copy(at.applyQuaternion(quat)).add(pos)
        camera.quaternion.copy(quat)
        if (input.lookBack) camera.quaternion.multiply(q.setFromAxisAngle(aim.set(0, 1, 0), Math.PI))
        // In the driver's seat only the car moves your head. A view that turns or zooms by itself makes people sick.
        const seat = view === 'cockpit'
        camera.rotateX((seat ? -0.085 : -0.045) + jy * (seat ? 0.12 : 0.35))
        camera.rotateY(seat ? jx * 0.08 : -car.steer * 0.12 + jx * 0.25)
        camera.fov = seat ? screens.fov : 66 + speed * 0.12
        fresh = true
      } else {
        // The camera trails the way the car travels, which shows the slide.
        const reach = view === 'chase' ? 5.7 : 8.6, high = view === 'chase' ? 1.16 : 2.5
        back.set(0, 0, 1).applyQuaternion(quat)
        back.y = 0
        back.normalize()
        if (speed > 4) back.lerp(v.set(-car.vel[0], 0, -car.vel[2]).normalize(), 0.45).normalize()
        if (input.lookBack) back.negate()
        const want = v.copy(pos).addScaledVector(back, reach)
        want.y = Math.max(pos.y + high, world.height(want.x, want.z) + 0.7)
        const k = fresh || input.lookBack ? 1 : 1 - Math.exp(-dt * 9)
        eye.x += (want.x - pos.x - eye.x) * k; eye.z += (want.z - pos.z - eye.z) * k
        eye.y += (want.y - pos.y - eye.y) * (fresh ? 1 : 1 - Math.exp(-dt * 6))
        fresh = false
        camera.position.copy(pos).add(eye)
        camera.position.x += jx; camera.position.y += jy
        camera.lookAt(pos.x - back.x * 5, pos.y + 0.6, pos.z - back.z * 5)
        camera.fov = 56 + Math.min(14, speed * 0.24)
      }
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      dome.position.copy(camera.position)
      driftClouds(seconds)
      particles.update(dt, camera)
      for (const h of houses.children) h.visible = h.position.distanceToSquared(camera.position) < 700 ** 2
      plants.update(camera.position, seconds)
      sun.update(pos, v.set(-back.x, 0, -back.z), orbit === undefined ? 1 : 0, cut)
      reflect()
      if (screens.count === 1 || orbit !== undefined) { lenses[0].render(scene, camera, model.root, dt, cut || wide, particles.clouds); wide = false; return }
      while (lenses.length < 3) { const l = createLens(renderer, depth); l.look(film); lenses.push(l) }
      const tall = (innerHeight / (innerWidth / 3)) * screens.width / 2
      for (const [i, side] of ([0, -1, 1] as const).entries()) {
        const e = eyes[i], w = windowOf(screens, side), n = camera.near
        e.position.copy(camera.position)
        e.quaternion.copy(camera.quaternion).multiply(q.setFromAxisAngle(aim.set(0, 1, 0), w.yaw))
        e.near = n; e.far = camera.far
        e.projectionMatrix.makePerspective(w.left * n, w.right * n, tall * w.unit * n, -tall * w.unit * n, n, camera.far)
        e.projectionMatrixInverse.copy(e.projectionMatrix).invert()
        e.updateMatrixWorld()
        // All screens share the shadows of the first.
        renderer.shadowMap.autoUpdate = i === 0
        lenses[i].render(scene, e, model.root, dt, cut || !wide, particles.clouds, [(side + 1) / 3, (side + 2) / 3], lenses[0].meter)
      }
      renderer.shadowMap.autoUpdate = true
      wide = true
    }
    function dispose() {
      for (const p of [...tiles.values(), ...strips.values()]) drop(p)
      scene.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) { o.geometry.dispose(); for (const m of [o.material].flat()) m.dispose() } })
      plants.dispose()
      particles.dispose()
      env.dispose()
      sun.dispose(); around.dispose(); shine?.dispose(); mirror.dispose()
    }
    return { stream, draw, impact, model, scene, dispose, reset: () => { fresh = true } }
  }
  /** Lowers or raises the resolution to hold the frame rate. */
  const setDetail = (v: number) => { detail = v; resize() }
  const setScreens = (s: Screens) => { screens = s }
  return { renderer, camera, build, setDetail, setScreens, detail: () => detail }
}
export type Stage = ReturnType<typeof createStage>
export type Built = Awaited<ReturnType<Stage['build']>>

/** Start and finish arches, split boards, and kilometer posts. */
function props(world: World) {
  const g = new THREE.Group()
  const sign = (text: string, w: number, h: number, bg: string, fg: string) => {
    const c = document.createElement('canvas')
    c.width = 1024; c.height = Math.round((1024 * h) / w)
    const x = c.getContext('2d')!
    x.fillStyle = bg
    x.fillRect(0, 0, c.width, c.height)
    x.fillStyle = fg
    x.font = `italic 700 ${c.height * 0.72}px 'Barlow Condensed', 'Arial Narrow', sans-serif`
    x.textAlign = 'center'; x.textBaseline = 'middle'
    x.fillText(text, 512, c.height * 0.54, 960)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }))
  }
  const post = new THREE.MeshStandardMaterial({ color: 0xd8d8d4, roughness: 0.6 })
  const stand = (s: number, build: (o: THREE.Group) => void) => {
    const p = world.at(s), o = new THREE.Group()
    o.position.set(p.x, p.y, p.z)
    o.rotation.y = Math.atan2(-p.dx, -p.dz)
    build(o)
    o.traverse((m) => { m.castShadow = true })
    g.add(o)
  }
  for (const [s, text, bg] of [[START, 'LÄHTÖ  START', '#1f5b34'], [FINISH, 'MAALI  FINISH', '#a81e26']] as const) stand(s, (o) => {
    for (const x of [-4.4, 4.4]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.28, 5.2, 0.28), post)
      m.position.set(x, 2.1, 0)
      o.add(m)
    }
    const m = sign(text, 9.2, 0.95, bg, '#fff')
    m.position.y = 4.5
    o.add(m)
  })
  for (let km = 1; km < 25; km++) stand(START + km * 1000, (o) => {
    const split = km % 5 === 0
    const m = sign(split ? `SPLIT ${km / 5}` : `${km} km`, split ? 1.3 : 0.62, split ? 0.62 : 0.32, split ? '#e8c02a' : '#f2f0ea', '#141414'), leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2, 0.06), post)
    m.position.set(4.6, 1.35, 0); leg.position.set(4.6, 0.4, 0.06)
    o.add(m, leg)
  })
  return g
}
