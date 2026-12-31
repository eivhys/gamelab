// Step 2 of the trees: photographs the sample boughs, simplifies the wood, and packs assets/trees.bin and the bough pictures.
// Arguments: the folder with the glTF downloads, the folder that build-trees.py wrote, the folder with alpha pictures, and the address of a running dev server.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { MeshoptSimplifier } from 'meshoptimizer'
import { chromium } from 'playwright'

const [SRC, BAKE, ALPHA, HOST = 'http://localhost:5173'] = process.argv.slice(2), OUT = new URL('../assets/', import.meta.url).pathname
const NAMES = ['pine0', 'pine1', 'pine2', 'spruce0', 'spruce1', 'spruce2', 'birch0', 'birch1', 'birch2'], KINDS = ['pine0', 'spruce2', 'birch0', 'birch0bare']
const meta = Object.fromEntries(NAMES.map((n) => [n, JSON.parse(readFileSync(join(BAKE, `${n}.json`), 'utf8'))]))
const raw = (f, T) => { const b = readFileSync(join(BAKE, f)); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] }), page = await browser.newPage()
page.on('console', (m) => m.type() === 'error' && console.log(m.text()))
await page.route('**/bake/*', (r) => r.fulfill({ body: readFileSync(join(BAKE, r.request().url().split('/').pop())) }))
await page.route('**/scan/*', (r) => { const n = r.request().url().split('/').pop(); return r.fulfill({ contentType: 'image/jpeg', body: readFileSync(join(SRC, n.replace(/_(twigs?|bark|branches)_.*/, ''), 'textures', n)) }) })
await page.route('**/blank.html', (r) => r.fulfill({ contentType: 'text/html', body: '<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script><script type="module">import * as T from "three"; import { GLTFLoader } from "/node_modules/three/examples/jsm/loaders/GLTFLoader.js"; window.G = GLTFLoader; window.T = T</script>' }))
await page.route('**/ph/**', (r) => { const f = decodeURIComponent(new URL(r.request().url()).pathname.slice(4)); return r.fulfill({ body: readFileSync(f.endsWith('_Alpha.png') ? join(ALPHA, f.split('/').pop()) : join(SRC, f)) }) })
await page.goto(`${HOST}/blank.html`)
await page.waitForFunction(() => window.T)
const samples = KINDS.flatMap((k) => { const n = k.replace('bare', ''); return meta[n].samples.filter((s) => s.file.startsWith(`${k}.`)) })
const shots = await page.evaluate(async (samples) => {
  const T = window.T, CELL = 1024, r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: false })
  r.setSize(CELL * 4, CELL * 4, false)
  r.autoClear = false
  const load = async (n) => { const t = await new T.TextureLoader().loadAsync(`/scan/${n}`); t.colorSpace = T.SRGBColorSpace; t.flipY = false; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 16; return t }
  const map = { pine: [await load('pine_tree_01_twig_diff_1k.jpg'), await load('pine_tree_01_bark_diff_1k.jpg')], spruce: [await load('fir_tree_01_twig_diff_1k.jpg'), await load('fir_tree_01_bark_diff_1k.jpg')] }
  const get = async (f, A) => new A(await (await fetch(`/bake/${f}`)).arrayBuffer()), out = []
  for (const normals of [false, true]) {
    r.setClearColor(0x000000, 0); r.setScissorTest(false); r.clear(); r.setScissorTest(true)
    for (const [i, s] of samples.entries()) {
      const kind = s.file.match(/^[a-z]+?(?=\d)/)[0], scene = new T.Scene(), f = s.frame, v = (k) => new T.Vector3(...f.slice(k, k + 3)), a = v(3), b = v(6), n = v(9)
      for (const part of s.wood ? ['leaf', 'wood'] : ['leaf']) {
        const g = new T.BufferGeometry()
        g.setAttribute('position', new T.BufferAttribute(await get(`${s.file}.${part}.pos`, Float32Array), 3)); g.setAttribute('normal', new T.BufferAttribute(await get(`${s.file}.${part}.nor`, Float32Array), 3))
        g.setAttribute('uv', new T.BufferAttribute(await get(`${s.file}.${part}.uv`, Float32Array), 2)); g.setIndex(new T.BufferAttribute(await get(`${s.file}.${part}.idx`, Uint32Array), 1))
        const mesh = new T.Mesh(g, new T.ShaderMaterial({
          side: T.DoubleSide,
          uniforms: { map: { value: map[kind]?.[part === 'leaf' ? 0 : 1] ?? null }, c: { value: v(0) }, a: { value: a.clone().divideScalar(a.lengthSq()) }, b: { value: b.clone().divideScalar(b.lengthSq()) }, n: { value: n.clone().divideScalar(n.lengthSq()) } },
          vertexShader: `uniform vec3 c, a, b, n; varying vec2 vUv; varying vec3 N, L; void main() { vUv = uv; vec3 p = position - c; L = vec3(dot(p, b), dot(p, a), dot(p, n));
            N = vec3(dot(normal, normalize(b)), dot(normal, normalize(a)), dot(normal, normalize(n))); gl_Position = vec4(L.xy, -L.z * .5, 1.); }`,
          fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 N, L;
            void main() { ${normals ? 'vec3 n = normalize(N); if (n.z < 0.) n = -n; gl_FragColor = vec4(n * .5 + .5, 1.);' : `vec3 k = ${map[kind] ? 'texture2D(map, vUv).rgb' : `vUv.x > 50. || ${part === 'wood' || s.file.includes('bare') ? 'true' : 'false'} ? vec3(.075, .045, .04) : vec3(.62, .66, .5) * (.62 + .11 * floor(vUv.x / 2.)) * (1. - .22 * smoothstep(.06, .0, abs(fract(vUv.x) - .5)))`};
              gl_FragColor = vec4(k * mix(.42, 1.08, smoothstep(-1., .9, L.z)), 1.); gl_FragColor = linearToOutputTexel(gl_FragColor);`} }`,
        }))
        mesh.frustumCulled = false
        scene.add(mesh)
      }
      r.setViewport((i % 4) * CELL, (3 - Math.floor(i / 4)) * CELL, CELL, CELL); r.setScissor((i % 4) * CELL, (3 - Math.floor(i / 4)) * CELL, CELL, CELL)
      r.render(scene, new T.Camera())
    }
    out.push(r.domElement.toDataURL('image/png'))
  }
  return out
}, samples)
// Roadside plants, seen from the side: tall grass, short grass, ferns, and shrubs. Each picture is 1.4 m wide.
const meadow = await page.evaluate(async () => {
  const T = window.T, W = 2048, H = 1024, r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: false })
  r.setSize(W * 2, H * 2, false); r.setClearColor(0, 0); r.autoClear = false; r.clear(); r.setScissorTest(true)
  let seed = 9; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const plants = {}
  for (const n of ['grass_medium_01', 'grass_medium_02', 'fern_02', 'shrub_02', 'shrub_04', 'dandelion_01']) {
    const g = await new window.G().loadAsync(`/ph/${n}/${n}.gltf`), alpha = await new T.TextureLoader().loadAsync(`/ph/${n}/${n}_Alpha.png`)
    alpha.flipY = false; g.scene.updateMatrixWorld(true); plants[n] = []
    g.scene.traverse((m) => { if (m.isMesh) plants[n].push([m.name, new T.Mesh(m.geometry, new T.ShaderMaterial({ side: T.DoubleSide, uniforms: { map: { value: m.material.map }, alpha: { value: alpha }, tone: { value: 1 } },
      vertexShader: 'varying vec2 vUv; varying float y, z; void main() { vUv = uv; vec4 p = modelMatrix * vec4(position, 1.); y = p.y; z = p.z; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: 'uniform sampler2D map, alpha; uniform float tone; varying vec2 vUv; varying float y, z; void main() { if (texture2D(alpha, vUv).r < .45) discard; gl_FragColor = vec4(texture2D(map, vUv).rgb * mix(.3, 1.1, smoothstep(0., .22, y)) * mix(.6, 1., smoothstep(-.3, .2, z)), 1.); gl_FragColor = linearToOutputTexel(gl_FragColor); }' }))]) })
  }
  const camera = new T.OrthographicCamera(-.7, .7, .7, 0, -3, 3)
  const cells = [[['grass_medium_02', /[cde]$/, 95, 1.75], ['grass_medium_01', /tall/, 60, 1.7]], [['grass_medium_01', /large|mid/, 34, 1.5], ['dandelion_01', /./, 7, 1.1], ['grass_medium_02', /[ab]$/, 26, 1.1]],
    [['fern_02', /./, 12, 1.15], ['grass_medium_01', /mid|tall/, 24, 1.3]], [['shrub_02', /./, 9, .62], ['shrub_04', /./, 16, 1.5], ['grass_medium_02', /[abc]$/, 16, 1.1]]]
  cells.forEach((list, i) => {
    const scene = new T.Scene()
    for (const [n, which, many, size] of list) for (let k = 0; k < many; k++) {
      const set = plants[n].filter(([name]) => which.test(name.replace(/_LOD0.*/, ''))), src = set[Math.floor(rand() * set.length)][1], m = new T.Mesh(src.geometry, src.material)
      const x = (rand() + rand() - 1) * .52; m.position.set(x, -.015, (rand() - .5) * .5); m.rotation.y = rand() * 7; m.scale.setScalar(size * (.65 + rand() * .5) * (1 - Math.abs(x) * .5)); scene.add(m)
    }
    const v = [(i % 2) * W, (1 - (i >> 1)) * H, W, H]; r.setViewport(...v); r.setScissor(...v); r.render(scene, camera)
  })
  return r.domElement.toDataURL('image/png')
})
writeFileSync(join(BAKE, 'meadow.png'), Buffer.from(meadow.split(',')[1], 'base64'))
await browser.close()
;['color', 'normal'].forEach((n, i) => writeFileSync(join(BAKE, `boughs-${n}.png`), Buffer.from(shots[i].split(',')[1], 'base64')))

// Pack: per tree, simplified wood in 16-bit positions, and 13 numbers per bough.
await MeshoptSimplifier.ready
const parts = [], head = []
for (const name of NAMES) {
  const pos = raw(`${name}.wood.pos`, Float32Array), idx = raw(`${name}.wood.idx`, Uint32Array), seen = new Map(), P = [], to = new Uint32Array(pos.length / 3)
  for (let i = 0; i < to.length; i++) {
    const k = [0, 1, 2].map((c) => Math.round(pos[i * 3 + c] * 5000)).join()
    if (!seen.has(k)) { seen.set(k, P.length / 3); P.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) }
    to[i] = seen.get(k)
  }
  const welded = Uint32Array.from(idx, (i) => to[i]), V = new Float32Array(P)
  const top = Math.max(...meta[name].frames.map((f) => f[1])) * 1.02, short = (v) => Math.max(-32767, Math.min(32767, Math.round((v / top) * 30000)))
  const h = { name, top, sheets: meta[name].sheets, boughs: meta[name].frames.length, wood: [] }
  // One version for close up, and one for farther away.
  for (const [many, error] of [[1500, 0.02], [260, 0.08]]) {
    const [thin] = MeshoptSimplifier.simplify(welded, V, 3, Math.min(welded.length, many * 3), error, ['Prune'])
    const used = new Map(), Q = [], I = Array.from(thin, (i) => { if (!used.has(i)) { used.set(i, used.size); Q.push(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]) } return used.get(i) })
    h.wood.push([Q.length, I.length]); parts.push(Int16Array.from(Q, short), Uint16Array.from(I))
  }
  head.push(h)
  parts.push(Int16Array.from(meta[name].frames.flat().map((v, i) => (i % 13 === 12 ? Math.round(v * 30000) : short(v)))))
  console.log(name, 'wood', welded.length / 3, '->', h.wood.map((w) => w[1] / 3), 'boughs', h.boughs, 'height', top.toFixed(1))
}
// Mossy rocks keep their texture coordinates.
{
  const g = JSON.parse(readFileSync(join(SRC, 'rock_moss_set_01/rock_moss_set_01.gltf'), 'utf8')), bin = readFileSync(join(SRC, 'rock_moss_set_01/rock_moss_set_01.bin'))
  const acc = (i) => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], o = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), n = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type], T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType]; return new T(bin.buffer.slice(o, o + n * T.BYTES_PER_ELEMENT)) }
  for (const m of g.meshes) {
    const p = m.primitives[0], V = acc(p.attributes.POSITION), U = acc(p.attributes.TEXCOORD_0), idx = Uint32Array.from(acc(p.indices))
    const [thin] = MeshoptSimplifier.simplifyWithAttributes(idx, V, 3, U, 2, [0.6, 0.6], null, 700 * 3, 0.05, [])
    const used = new Map(), Q = [], W = [], I = Array.from(thin, (i) => { if (!used.has(i)) { used.set(i, used.size); Q.push(V[i * 3], V[i * 3 + 1], V[i * 3 + 2]); W.push(U[i * 2], U[i * 2 + 1]) } return used.get(i) })
    head.push({ name: 'rock', top: 2, sheets: 0, boughs: 0, wood: [[Q.length, I.length]] })
    parts.push(Int16Array.from(Q, (v) => Math.round((v / 2) * 30000)), Uint16Array.from(I), Uint16Array.from(W, (v) => Math.round(Math.max(0, Math.min(1, v)) * 65535)))
    console.log('rock', idx.length / 3, '->', I.length / 3)
  }
}
const text = Buffer.from(JSON.stringify(head)), size = Buffer.alloc(4)
size.writeUInt32LE(text.length + (text.length % 2))
writeFileSync(join(OUT, 'trees.bin'), Buffer.concat([size, text, Buffer.alloc(text.length % 2, 32), ...parts.map((p) => Buffer.from(p.buffer))]))
