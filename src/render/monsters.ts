import * as THREE from 'three'
import { BONE, ORANGE, type P, ball, bossModel, boulderModel, box, group, joint, limb } from './models'
import { type RetroOptions, retro } from './retro'

/**
 * Every monster has the same named joints, so src/render/boss.ts can animate them all:
 * torso, head, jaw, snout, eyes, leg0-1 (arms or wings), leg2-3, tail0-6, and the
 * breakable tail, shell, horn, and weak. All face +z.
 */
export type Look = 'crustjaw' | 'mourngale' | 'stag' | 'gnawdeep' | 'tollkeeper'
export const GHOSTFIRE = 0x58ffd0
type Fx = Pick<RetroOptions, 'glitch' | 'flash' | 'dissolve'>

function paints(fx: Fx) {
  const m = (c: number, glow?: number, glowPower?: number) => retro(c, { glow, glowPower, ...fx })
  const flesh = m(0xff8fd0, 0xff50b0, 1.1)
  return {
    m,
    /** For the weapons of the mecha variants. */
    steel: m(0x9aa8b8),
    gun: m(0x2a2f3a),
    /** Breakable parts have their own materials, so their orange glow can pulse alone. */
    part: (c: number) => m(c, ORANGE, 0.1),
    /** Claw marks that stay hidden until the spot is torn open. */
    gash(name: string, ...marks: [P, P][]) {
      const g = group(name, ...marks.map(([at, size]) => ball(at, size, flesh, 5)))
      g.visible = false
      return g
    },
  }
}

/** A tail of nested segments through these points, so each bend carries to the tip. */
function tailOf(at: P, points: P[], piece: (i: number, step: P) => THREE.Object3D[]): THREE.Group {
  const tail = group('tail')
  tail.position.set(...at)
  let end: THREE.Object3D = tail
  let from: P = [0, 0, 0]
  points.forEach((to, i) => {
    const step: P = [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
    const segment = group(`tail${i}`, ...piece(i, step))
    end.add(segment)
    const next = group('')
    next.position.set(...step)
    segment.add(next)
    end = next
    from = to
  })
  return tail
}
const both = <T>(f: (s: number) => T[]) => [-1, 1].flatMap(f)

/** A starved marsh horror on stilts. The lights in its ribs are the last hunters it ate. */
function mourngale(fx: Fx): THREE.Group {
  const { m, part, gash, steel, gun } = paints(fx)
  const skin = m(0x39405e)
  const dark = m(0x1c1c30)
  const claw = m(BONE)
  const soul = m(0x9fffe8, 0x58ffd0, 1.3)

  const stilt = (name: string, s: number) =>
    joint(name, [s * 0.45, 2.1, -0.3],
      limb([s * 0.45, 2.1, -0.3], [s * 0.85, 1.25, -0.95], 0.2, 0.11, skin),
      limb([s * 0.85, 1.25, -0.95], [s * 0.75, 0.12, 0], 0.1, 0.08, claw, 5),
      ...[-0.5, 0, 0.5].map((t) => limb([s * 0.75, 0.1, 0], [s * 0.75 + t, 0.03, 0.75 - Math.abs(t) * 0.3], 0.08, 0.01, claw, 4)),
      limb([s * 0.75, 0.1, 0], [s * 0.8, 0.03, -0.5], 0.07, 0.01, claw, 4))

  const wing = (name: string, s: number) =>
    joint(name, [s * 0.6, 2.95, 0.3],
      limb([s * 0.6, 2.95, 0.3], [s * 1.9, 3.5, -0.2], 0.18, 0.12, skin),
      limb([s * 1.9, 3.5, -0.2], [s * 2.75, 2.2, 0.35], 0.12, 0.07, skin),
      // Tattered feathers hang from the arm like wet rags.
      ...[0, 1, 2, 3, 4, 5].map((i) => {
        const x = 0.95 + i * 0.33
        const top = i < 3 ? 3.05 + i * 0.17 : 3.4 - (i - 3) * 0.4
        return limb([s * x, top, 0], [s * (x + 0.12), top - 1.5 - (i % 2) * 0.35, -0.35], 0.19, 0.02, i % 2 ? dark : skin, 3)
      }),
      ...[-0.2, 0, 0.2].map((t) => limb([s * 2.75, 2.2, 0.35], [s * 2.85 + t, 1.65, 0.8], 0.07, 0.01, claw, 4)))

  const rib = part(BONE)
  // Ribs curve out from the spine and back in under the belly, with a gap to look through.
  const ribs = group('shell', ...both((s) => [0, 1, 2, 3, 4].flatMap((i) => {
    const z = 0.75 - i * 0.4
    const w = 0.95 - Math.abs(i - 1.5) * 0.09
    return [limb([s * 0.1, 3.02, z], [s * w, 2.65, z + 0.05], 0.09, 0.08, rib, 4), limb([s * w, 2.65, z + 0.05], [s * w * 0.75, 1.95, z + 0.12], 0.08, 0.05, rib, 4), limb([s * w * 0.75, 1.95, z + 0.12], [s * 0.18, 1.75, z + 0.2], 0.05, 0.01, rib, 4)]
  })))
  const souls = [[0.2, 2.4, 0.45], [-0.25, 2.3, 0], [0.12, 2.25, -0.5]].flatMap(([x, y, z]) => [
    ball([x, y, z], [0.24, 0.29, 0.24], soul, 6),
    // Small, frightened faces.
    ...[-0.08, 0.08].map((e) => ball([x + e, y + 0.06, z + 0.21], [0.035, 0.06, 0.03], dark, 4)),
    ball([x, y - 0.09, z + 0.21], [0.045, 0.07, 0.03], dark, 4),
  ])

  const plume = part(0x59608c)
  const tip = part(0x2a2c48)
  const tail = tailOf([0, 2.5, -1], Array.from({ length: 7 }, (_, i): P => [Math.sin(i * 0.5) * 0.2, -0.1 - i * i * 0.022, -0.45 - i * 0.44]), (i, step) => [
    limb([0, 0, 0], step, 0.2 - i * 0.02, 0.18 - i * 0.02, plume, 5),
    ...both((s) => [limb([0, 0, 0], [s * (0.5 + i * 0.1), -0.12, step[2] - 0.55 - i * 0.05], 0.15, 0.01, i % 2 ? tip : plume, 3)]),
    ...(i > 0 && i < 6 ? [gash(`gash-tail${i}`, [[0, 0.2, step[2] / 2], [0.26, 0.09, 0.09]])] : []),
  ])

  // Mecha weapons: a gatling on each flank, and jets beside the plume.
  ribs.add(group('mecha-shell', ...both((s) => [
    box([s * 1.08, 2.7, 0.2], [0.34, 0.4, 0.8], steel),
    ...[[0, 0.1], [0.09, -0.06], [-0.09, -0.06]].map(([x, y]) => limb([s * 1.08 + x, 2.7 + y, 0.5], [s * 1.08 + x, 2.66 + y, 1.55], 0.06, 0.06, gun, 5)),
  ])))
  tail.add(group('mecha-tail', ...both((s) => [limb([s * 0.42, 0.05, 0.1], [s * 0.46, -0.02, -0.85], 0.2, 0.27, steel), limb([s * 0.46, -0.02, -0.85], [s * 0.47, -0.04, -1.05], 0.22, 0.17, gun), ...flames([[s * 0.47, -0.1, -1.2]], 0.6)])))

  const beak = part(BONE)
  const horn = group('horn', limb([0, 3.95, 1.75], [0, 3.72, 2.5], 0.3, 0.19, beak, 5), limb([0, 3.72, 2.5], [0, 3.05, 3.35], 0.19, 0.01, beak, 5))
  const needle = (x: number, z: number, y: number, up: number) => limb([x, y, z], [x, y + up, z + 0.03], 0.035, 0.004, claw, 3)
  const jaw = joint('jaw', [0, 3.75, 1.55],
    limb([0, 3.68, 1.6], [0, 3.35, 2.75], 0.22, 0.03, skin, 5),
    ...both((s) => [0, 1, 2, 3].map((i) => needle(s * (0.15 - i * 0.03), 1.95 + i * 0.2, 3.62 - i * 0.055, 0.24))))
  const eye = m(0xe0ff70, 0xc0ff30, 0.9)
  const eyes = group('eyes', ...both((s) => [ball([s * 0.31, 4.12, 1.6], [0.1, 0.14, 0.13], eye, 5), ball([s * 0.34, 3.96, 1.35], 0.07, eye, 4), ball([s * 0.24, 4.28, 1.4], 0.06, eye, 4)]))
  const snout = group('snout')
  snout.position.set(0, 3.6, 2.7)
  const head = joint('head', [0, 3.6, 1],
    ball([0, 4.05, 1.4], [0.38, 0.36, 0.5], claw, 7), eyes, snout, horn, jaw,
    // A crown of quills.
    ...[-2, -1, 0, 1, 2].map((i) => limb([i * 0.11, 4.3, 1.15], [i * 0.32, 4.95 - Math.abs(i) * 0.14, 0.6], 0.07, 0.005, dark, 3)),
    gash('gash-horn', ...[-0.2, 0, 0.2].map((x): [P, P] => [[x, 4.36 - Math.abs(x) * 0.4, 1.6], [0.05, 0.07, 0.26]])))

  const weak = group('weak', ball([-0.95, 2.45, 0], [0.36, 0.42, 0.42], m(ORANGE, ORANGE, 1.2), 6))
  const extra = group('extra', limb([0.3, 3.1, -0.4], [1.2, 4.3, -0.9], 0.13, 0.08, skin), limb([1.2, 4.3, -0.9], [1.9, 3.4, -0.5], 0.08, 0.02, skin))
  weak.visible = extra.visible = false
  const torso = joint('torso', [0, 2.1, -0.4],
    limb([0, 2.95, -1.05], [0, 3.05, 0.95], 0.24, 0.3, skin), ball([0, 2.1, -0.75], [0.5, 0.42, 0.5], skin), ball([0, 3, 0.55], [0.72, 0.36, 0.5], skin),
    // A long neck that folds back on itself.
    limb([0, 3, 0.8], [0, 3.2, 1.45], 0.26, 0.2, skin), limb([0, 3.15, 1.4], [0, 3.95, 1.1], 0.2, 0.17, skin),
    ...[0, 1, 2, 3].map((i) => limb([0, 3.1, 0.7 - i * 0.45], [0, 3.6 - i * 0.05, 0.35 - i * 0.5], 0.1, 0.005, dark, 3)),
    ...souls, head, wing('leg0', -1), wing('leg1', 1), ribs,
    gash('gash-shell', ...both((s) => [0.45, 0.05, -0.35].map((z): [P, P] => [[s * 0.9, 2.6, z], [0.1, 0.36, 0.08]]))),
    tail, weak, extra)
  return group('boss', torso, stilt('leg2', -1), stilt('leg3', 1))
}

/** Tongues of ghost fire. */
const flames = (spots: P[], size = 1) => {
  const fire = retro(0xa8ffe8, { glow: GHOSTFIRE, glowPower: 1.3 })
  return spots.flatMap(([x, y, z]) => [limb([x, y - 0.1, z], [x, y + 0.62 * size, z - 0.08], 0.17 * size, 0.01, fire, 5), limb([x + 0.1 * size, y - 0.05, z], [x + 0.18 * size, y + 0.36 * size, z], 0.1 * size, 0.01, fire, 4)])
}

/** The forest it died in still burns in its antlers. It runs on four legs and drags a rotten third pair. */
function stag(fx: Fx): THREE.Group {
  const { m, part, gash, steel, gun } = paints(fx)
  const flesh = m(0x4a4658)
  const dark = m(0x15121e)
  const bone = m(BONE)
  const moss = m(0x4f6b58)

  const leg = (name: string, s: number, z: number, bend: number) =>
    joint(name, [s * 0.5, 2.3, z],
      limb([s * 0.5, 2.4, z], [s * 0.62, 1.25, z + bend], 0.27, 0.13, flesh), limb([s * 0.62, 1.25, z + bend], [s * 0.6, 0.22, z - bend * 0.3], 0.11, 0.08, bone, 5),
      limb([s * 0.6, 0.25, z - bend * 0.3], [s * 0.6, 0, z - bend * 0.3 + 0.1], 0.12, 0.17, dark, 5))

  // Only a torn pelt covers the hollow chest.
  const pelt = part(0x7a6a62)
  const scrap = part(0x5d5058)
  const shell = group('shell',
    ball([0, 3.02, -0.1], [0.66, 0.3, 1.15], pelt, 7), ball([0, 3.05, 0.85], [0.56, 0.42, 0.5], scrap, 6),
    ...both((s) => [0, 1, 2, 3].map((i) => limb([s * 0.52, 3, 0.75 - i * 0.55], [s * (0.86 - (i % 2) * 0.12), 1.95 + (i % 2) * 0.35, 0.65 - i * 0.55], 0.3, 0.03, i % 2 ? scrap : pelt, 3))))
  const ribs = both((s) => [0, 1, 2, 3].flatMap((i) => {
    const z = 0.75 - i * 0.42
    return [limb([s * 0.08, 2.95, z], [s * 0.6, 2.5, z], 0.08, 0.07, bone, 4), limb([s * 0.6, 2.5, z], [s * 0.2, 1.85, z + 0.1], 0.07, 0.02, bone, 4)]
  }))

  // The dead hind legs hang off a bare spine.
  const spine = part(0xb8b094)
  const rot = part(0x6a5f68)
  const tail = tailOf([0, 2.5, -1.15], Array.from({ length: 7 }, (_, i): P => [0, -Math.min(1.75, 0.12 + i * i * 0.075), -0.42 - i * 0.45]), (i, step) => [
    limb([0, 0, 0], step, 0.2 - i * 0.015, 0.17 - i * 0.015, i < 2 ? rot : spine, 5), limb([step[0] / 2, step[1] / 2 + 0.1, step[2] / 2], [step[0] / 2, step[1] / 2 + 0.42, step[2] / 2 - 0.15], 0.08, 0.01, spine, 3),
    ...(i === 2 ? [ball([0, 0, -0.1], [0.42, 0.32, 0.4], rot, 6), ...both((s) => [limb([s * 0.3, 0, -0.1], [s * 0.55, -0.85, -0.75], 0.24, 0.13, rot), limb([s * 0.55, -0.85, -0.75], [s * 0.5, -1.45, -1.75], 0.11, 0.08, spine, 5), limb([s * 0.5, -1.45, -1.75], [s * 0.5, -1.55, -2.05], 0.11, 0.17, rot, 5)])] : []),
    ...(i > 0 && i < 6 ? [gash(`gash-tail${i}`, [[0, 0.22, step[2] / 2], [0.24, 0.09, 0.09]])] : []),
  ])

  const rack = part(0x8c7c68)
  const horn = group('horn', ...both((s) => [
    limb([s * 0.16, 4.25, 1.95], [s * 0.85, 5.1, 1.6], 0.13, 0.1, rack, 5), limb([s * 0.85, 5.1, 1.6], [s * 1.75, 5.55, 1.7], 0.1, 0.07, rack, 5), limb([s * 1.75, 5.55, 1.7], [s * 2.15, 6.3, 1.9], 0.07, 0.01, rack, 4),
    limb([s * 0.5, 4.67, 1.78], [s * 0.75, 4.85, 2.75], 0.08, 0.01, rack, 4), limb([s * 0.85, 5.1, 1.6], [s * 0.7, 6.1, 1.35], 0.08, 0.01, rack, 4), limb([s * 1.3, 5.32, 1.65], [s * 1.35, 6.35, 1.5], 0.07, 0.01, rack, 4), limb([s * 1.6, 5.47, 1.68], [s * 2.35, 5.45, 2.25], 0.07, 0.01, rack, 4),
  ]))
  // Mecha weapons: a saw blade on each antler, and rockets along the dead hind legs.
  horn.add(group('mecha-horn', ...both((s) => [limb([s * 1.72, 5.6, 1.72], [s * 1.72, 5.6, 1.82], 0.62, 0.62, steel, 10), limb([s * 1.72, 5.6, 1.68], [s * 1.72, 5.6, 1.86], 0.16, 0.16, gun, 6)])))
  tail.add(group('mecha-tail', ...both((s) => [limb([s * 0.38, 0.12, -0.2], [s * 0.42, -0.2, -1.5], 0.17, 0.24, steel), limb([s * 0.42, -0.2, -1.5], [s * 0.43, -0.25, -1.72], 0.2, 0.15, gun), ...flames([[s * 0.43, -0.3, -1.9]], 0.7)])))
  const fire = group('flames', ...both((s) => flames([[s * 0.75, 5.85, 1.4], [s * 1.35, 6.05, 1.55], [s * 2.05, 6.05, 1.85], [s * 1, 5.2, 1.65]], 1.15)))
  const heart = group('embers', ...flames([[0, 2.2, 0.35], [0.12, 2.15, -0.25]], 0.9))
  const eye = m(0xc8fff0, GHOSTFIRE, 1)
  const eyes = group('eyes', ...both((s) => [ball([s * 0.24, 4.12, 2.32], [0.09, 0.12, 0.12], eye, 5)]))
  const jaw = joint('jaw', [0, 3.85, 2.1], limb([0, 3.82, 2.15], [0, 3.42, 3.05], 0.2, 0.08, bone, 5), ...both((s) => [0, 1, 2].map((i) => limb([s * 0.12, 3.72 - i * 0.1, 2.5 + i * 0.2], [s * 0.12, 3.92 - i * 0.1, 2.52 + i * 0.2], 0.035, 0.005, bone, 3))))
  const snout = group('snout')
  snout.position.set(0, 3.65, 3)
  const head = joint('head', [0, 3.75, 1.7],
    ball([0, 4.08, 2.05], [0.32, 0.34, 0.4], bone, 7), limb([0, 4.05, 2.2], [0, 3.62, 3.2], 0.28, 0.12, bone, 6), ...both((s) => [ball([s * 0.09, 3.68, 3.17], 0.05, dark, 4), limb([s * 0.3, 4.2, 1.85], [s * 0.72, 4.3, 1.7], 0.12, 0.01, flesh, 4)]),
    eyes, snout, horn, fire, jaw, limb([0, 3.6, 2.3], [0, 2.95, 2.35], 0.12, 0.01, moss, 3),
    gash('gash-horn', ...[-0.14, 0, 0.14].map((x): [P, P] => [[x, 4.32 - Math.abs(x), 2.25], [0.05, 0.08, 0.26]])))

  const weak = group('weak', ball([-0.85, 2.5, 0], [0.36, 0.42, 0.42], m(ORANGE, ORANGE, 1.2), 6))
  const extra = group('extra', limb([0.3, 4.4, 1.7], [0.2, 5.6, 0.9], 0.1, 0.05, bone), limb([0.2, 5.2, 1.15], [-0.4, 5.9, 0.7], 0.06, 0.01, bone))
  weak.visible = extra.visible = false
  const torso = joint('torso', [0, 2.3, -0.3],
    limb([0, 2.85, -1.2], [0, 2.95, 1.05], 0.22, 0.3, flesh), ball([0, 2.55, -0.95], [0.55, 0.5, 0.5], flesh), ball([0, 2.65, 0.95], [0.55, 0.55, 0.4], flesh),
    limb([0, 2.85, 1.05], [0, 3.95, 1.85], 0.42, 0.24, flesh), ...[0, 1, 2].map((i) => limb([0, 3 + i * 0.35, 0.95 + i * 0.28], [0, 3.35 + i * 0.35, 0.6 + i * 0.28], 0.16, 0.01, moss, 3)),
    ...ribs, heart, head, shell,
    gash('gash-shell', ...both((s) => [0.45, 0.05, -0.35].map((z): [P, P] => [[s * 0.82, 2.65, z], [0.1, 0.36, 0.08]]))),
    tail, weak, extra)
  return group('boss', torso, leg('leg0', -1, 0.9, 0.12), leg('leg1', 1, 0.9, 0.12), leg('leg2', -1, -0.95, -0.35), leg('leg3', 1, -0.95, -0.35))
}

/** Too deep for eyes, it grew a hand where its face should be. Another drags behind it. */
function gnawdeep(fx: Fx): THREE.Group {
  const { m, part, gash, steel, gun } = paints(fx)
  const hide = m(0x5b4a58)
  const belly = m(0x8c7078)
  const dark = m(0x140e18)
  const claw = m(BONE)

  // Shovels for hands, with claws as long as a hunter.
  const arm = (name: string, s: number) =>
    joint(name, [s * 1.1, 1.6, 0.7],
      ball([s * 1.25, 1.6, 0.7], [0.6, 0.6, 0.65], hide, 7), limb([s * 1.4, 1.5, 0.8], [s * 1.95, 0.6, 1.5], 0.48, 0.36, hide), ball([s * 1.98, 0.5, 1.7], [0.52, 0.32, 0.5], belly, 7),
      ...[-0.42, -0.14, 0.14, 0.42].map((t) => limb([s * 1.98 + t, 0.5, 2], [s * 1.98 + t * 1.7, 0.06, 3 - Math.abs(t) * 0.7], 0.15, 0.01, claw, 4)))
  const leg = (name: string, s: number) =>
    joint(name, [s * 0.9, 1, -1.2], ball([s * 0.95, 0.85, -1.2], [0.5, 0.55, 0.65], hide, 6), limb([s * 1, 0.6, -1.1], [s * 1.2, 0.12, -0.7], 0.3, 0.26, belly), ...[-0.15, 0, 0.15].map((t) => limb([s * 1.2 + t, 0.14, -0.55], [s * 1.2 + t * 1.5, 0.03, -0.15], 0.07, 0.01, claw, 4)))

  // Slabs of cave floor have grown into its back.
  const slab = part(0x6f7688)
  const seam = part(0x545a6c)
  const plate = (at: P, tilt: P, w: number, l: number) => {
    const b = box([0, 0, 0], [w, 0.34, l], slab)
    const under = box([0, -0.14, 0.03], [w * 1.08, 0.2, l * 1.06], seam)
    const g = group('', b, under)
    g.position.set(...at)
    g.rotation.set(...tilt)
    return g
  }
  const shell = group('shell',
    plate([0, 2.75, 0.55], [0.35, 0.1, 0], 1.25, 0.95), plate([0, 2.95, -0.35], [-0.05, -0.12, 0.05], 1.45, 1), plate([0, 2.6, -1.25], [-0.5, 0.1, -0.04], 1.2, 0.95),
    ...both((s) => [plate([s * 0.98, 2.4, 0.3], [0.2, 0, -s * 0.75], 0.85, 1.05), plate([s * 1.02, 2.3, -0.75], [-0.25, 0, -s * 0.8], 0.8, 0.95)]),
    ...([[0.25, 3.1, -0.4], [-0.3, 3.05, 0.1], [0.1, 2.85, -1.2]] as P[]).map(([x, y, z]) => limb([x, y, z], [x * 1.3, y + 0.55, z - 0.15], 0.17, 0.01, slab, 4)))

  // The third arm is all it has for a tail.
  const skin = part(0x7c606c)
  const nail = part(BONE)
  const tail = tailOf([0, 1.4, -1.6], Array.from({ length: 7 }, (_, i): P => [Math.sin(i * 0.6) * 0.22, Math.sin((i / 6) * Math.PI) * 0.55 - 0.13 * i, -0.38 - i * 0.39]), (i, step) => [
    limb([0, 0, 0], step, 0.36 - i * 0.03, 0.33 - i * 0.03, skin, 6), ball(step, 0.3 - i * 0.02, skin, 5),
    ...(i === 6 ? [ball([0, 0, -0.45], [0.42, 0.24, 0.36], skin, 6), ...[-0.32, -0.11, 0.11, 0.32].map((t) => limb([t, 0, -0.65], [t * 2, -0.42, -1.35 + Math.abs(t) * 0.6], 0.11, 0.01, nail, 4))] : []),
    ...(i > 0 && i < 6 ? [gash(`gash-tail${i}`, [[step[0] / 2, 0.32 - i * 0.02, step[2] / 2], [0.24, 0.09, 0.09]])] : []),
  ])

  // Fingers around a hole, spread like a star.
  const finger = part(0xc88a90)
  const tip = part(0xe8b8b0)
  const horn = group('horn', ...Array.from({ length: 11 }, (_, i) => {
    const a = (i / 11) * Math.PI * 2
    const [x, y] = [Math.sin(a), Math.cos(a)]
    const r = i % 2 ? 0.95 : 1.2
    return group('', limb([x * 0.36, 1.45 + y * 0.36, 2.65], [x * r * 0.85, 1.45 + y * r * 0.85, 3], 0.14, 0.1, finger, 5), limb([x * r * 0.85, 1.45 + y * r * 0.85, 3], [x * r * 0.95, 1.45 + y * r * 0.95, 3.45], 0.1, 0.02, tip, 5))
  }))
  // Mecha weapons: a sonar dish over the snout, and a mine layer on the tail claw.
  horn.add(group('mecha-horn', limb([0, 2.75, 2.5], [0, 2.95, 2.75], 0.75, 0.2, steel, 10), limb([0, 2.2, 2.4], [0, 2.8, 2.55], 0.1, 0.1, gun, 5), limb([0, 2.95, 2.75], [0, 3.2, 3.05], 0.05, 0.05, gun, 4), ball([0, 3.22, 3.08], 0.1, m(0xe8ffff, 0x9fe8ff, 1.6), 5)))
  tail.add(group('mecha-tail', box([0, 0.3, -0.5], [0.8, 0.5, 0.9], steel), ...both((s) => [ball([s * 0.25, 0.3, -1], [0.2, 0.2, 0.12], gun, 6)])))
  const glow = m(0xffe6b0, 0xffb860, 0.9)
  // There are no eyes. What lights up is its throat.
  const eyes = group('eyes', ball([0, 1.45, 2.62], [0.2, 0.2, 0.1], glow, 6))
  const teeth = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 9) * Math.PI * 2
    return limb([Math.sin(a) * 0.36, 1.45 + Math.cos(a) * 0.36, 2.7], [Math.sin(a) * 0.14, 1.45 + Math.cos(a) * 0.14, 2.86], 0.07, 0.005, claw, 4)
  })
  const jaw = joint('jaw', [0, 1.15, 1.6], ball([0, 0.98, 2.05], [0.5, 0.22, 0.6], belly, 7), ...[-0.25, 0, 0.25].map((x) => limb([x, 1.08, 2.45], [x, 1.32, 2.55], 0.07, 0.01, claw, 4)))
  const snout = group('snout')
  snout.position.set(0, 1.45, 3)
  const head = joint('head', [0, 1.6, 1.1],
    ball([0, 1.65, 1.6], [0.8, 0.75, 0.85], hide, 8), limb([0, 1.55, 1.9], [0, 1.45, 2.65], 0.62, 0.44, belly, 8), ball([0, 1.45, 2.6], [0.38, 0.38, 0.12], dark, 8),
    // Scars where eyes once were.
    ...both((s) => [limb([s * 0.42, 1.95, 2.05], [s * 0.72, 1.8, 1.85], 0.05, 0.05, dark, 4)]),
    eyes, ...teeth, jaw, snout, horn,
    gash('gash-horn', ...[-0.22, 0, 0.22].map((x): [P, P] => [[x, 2.2 - Math.abs(x) * 0.3, 1.95], [0.07, 0.1, 0.36]])))

  const weak = group('weak', ball([-1.25, 1.5, -0.3], [0.4, 0.45, 0.45], m(ORANGE, ORANGE, 1.2), 6))
  const extra = arm('extra', 1)
  extra.position.add(new THREE.Vector3(-0.4, 0.9, -0.9))
  extra.rotation.set(-1.2, 0, 0.5)
  weak.visible = extra.visible = false
  const torso = joint('torso', [0, 1, -0.9],
    ball([0, 1.65, -0.3], [1.3, 1.1, 1.7], hide, 9), ball([0, 1.1, 0], [1.1, 0.75, 1.4], belly, 8), head, arm('leg0', -1), arm('leg1', 1), shell,
    gash('gash-shell', ...both((s) => [0.35, 0, -0.35].map((z): [P, P] => [[s * 1.32, 1.95, z - 0.2], [0.1, 0.36, 0.08]]))),
    tail, weak, extra)
  return group('boss', torso, leg('leg2', -1), leg('leg3', 1))
}

/** It has rung for every funeral in the marsh. Under the bell, it still has a face. */
function tollkeeper(fx: Fx): THREE.Group {
  const { m, part, gash, steel, gun } = paints(fx)
  const cloth = m(0x3b3050)
  const rag = m(0x251e36)
  const flesh = m(0x9a93a8)
  const claw = m(BONE)
  const dark = m(0x120e1c)

  const leg = (name: string, s: number) =>
    joint(name, [s * 0.65, 1.9, -0.4], limb([s * 0.65, 1.9, -0.4], [s * 0.85, 0.2, -0.1], 0.42, 0.26, rag), ball([s * 0.88, 0.17, 0.1], [0.32, 0.18, 0.48], flesh, 6))

  const arm = (name: string, s: number) =>
    joint(name, [s * 1.2, 3.5, 0.2],
      ball([s * 1.25, 3.5, 0.15], [0.55, 0.5, 0.5], cloth, 6),
      limb([s * 1.3, 3.4, 0.2], [s * 2, 2, 0.45], 0.3, 0.2, flesh), limb([s * 2, 2, 0.45], [s * 1.7, 0.75, 1.3], 0.21, 0.17, flesh),
      // Sleeves hang off the arms.
      limb([s * 1.5, 3, 0.3], [s * 1.95, 1.5, 0.2], 0.2, 0.42, cloth, 5),
      ball([s * 1.68, 0.65, 1.38], [0.27, 0.2, 0.3], flesh, 6),
      // The fingers are far too long.
      ...[-0.3, -0.1, 0.1, 0.3].flatMap((t) => [limb([s * 1.68 + t * 0.8, 0.62, 1.55], [s * 1.68 + t * 1.5, 0.6, 2.05], 0.07, 0.055, flesh, 4), limb([s * 1.68 + t * 1.5, 0.6, 2.05], [s * 1.68 + t * 1.6, 0.04, 2.4], 0.055, 0.01, claw, 4)]))

  // The dead it has buried ride on its back.
  const stone = part(0x8088a0)
  const moss = part(0x5c7a66)
  const grave = (at: P, tilt: P, k: number, cross = false) => {
    const g = group('', ...(cross ? [box([0, 0.5, 0], [0.18, 1.2, 0.16], stone), box([0, 0.72, 0], [0.7, 0.18, 0.16], stone)] : [box([0, 0.35, 0], [0.66, 0.9, 0.2], stone), ball([0, 0.8, 0], [0.33, 0.28, 0.1], stone, 8), box([0, 0.02, 0.05], [0.72, 0.2, 0.26], moss)]))
    g.position.set(...at)
    g.rotation.set(...tilt)
    g.scale.setScalar(k)
    return g
  }
  const shell = group('shell',
    grave([0, 3.95, -0.6], [-0.45, 0, 0.06], 1.25), grave([-0.75, 3.8, -0.4], [-0.3, 0.4, 0.5], 1), grave([0.8, 3.8, -0.45], [-0.35, -0.3, -0.5], 1, true),
    grave([-0.6, 3.2, -1.05], [-1, 0.2, 0.3], 1, true), grave([0.55, 3.15, -1.1], [-1.05, -0.2, -0.25], 1),
    grave([-1.2, 2.9, -0.3], [-0.2, 1.2, 1], 0.9), grave([1.2, 2.9, -0.3], [-0.2, -1.2, -1], 0.9))

  // It drags its chain through the mud, with an anchor of small bells.
  const iron = part(0x6b7088)
  const tail = tailOf([0, 1.5, -0.9], Array.from({ length: 7 }, (_, i): P => [Math.sin(i * 0.9) * 0.3, -Math.min(1.25, 0.35 + i * 0.32), -0.4 - i * 0.46]), (i, step) => {
    const link = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.095, 4, 7), iron)
    link.position.set(step[0] / 2, step[1] / 2, step[2] / 2)
    link.rotation.set(i % 2 ? Math.PI / 2 : 0.2, i % 2 ? 0 : Math.PI / 2, 0)
    const weight = i === 6 ? [limb([0, 0.45, -0.5], [0, -0.05, -0.5], 0.14, 0.42, iron, 7), ...both((s) => [limb([s * 0.4, 0.35, -0.3], [s * 0.45, 0, -0.3], 0.08, 0.24, iron, 6)])] : []
    return [link, limb([0, 0, 0], step, 0.07, 0.07, iron, 4), ...weight, ...(i > 0 && i < 6 ? [gash(`gash-tail${i}`, [[step[0] / 2, 0.22, step[2] / 2], [0.24, 0.09, 0.09]])] : [])]
  })

  const bronze = part(0x6f9478)
  const rim = part(0xb08a4c)
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.86, 1.35, 9, 1, true), bronze)
  ;(bell.material as THREE.Material).side = THREE.DoubleSide
  bell.position.set(0, 4.55, 0.95)
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.1, 4, 9).rotateX(Math.PI / 2), rim)
  lip.position.set(0, 3.9, 0.95)
  const horn = group('horn', bell, lip, ball([0, 5.2, 0.95], [0.44, 0.24, 0.44], bronze, 8), limb([0, 5.3, 0.95], [0, 5.65, 0.95], 0.14, 0.1, rim, 5))
  // Mecha weapons: a horseshoe magnet over the bell, and a searchlight on the chain.
  horn.add(group('mecha-horn', box([0, 6.05, 0.95], [1.5, 0.3, 0.4], steel), ...both((s) => [box([s * 0.62, 5.65, 0.95], [0.3, 0.6, 0.4], steel), box([s * 0.62, 5.28, 0.95], [0.32, 0.2, 0.42], gun)])))
  tail.add(group('mecha-tail', limb([0, 0.25, -0.1], [0, 0.6, -0.35], 0.1, 0.1, gun, 5), limb([0, 0.75, -0.2], [0, 0.6, -0.75], 0.42, 0.3, steel, 8), ball([0, 0.78, -0.14], [0.36, 0.36, 0.12], m(0xfff4c8, 0xffd890, 1.6), 7)))
  const crack = m(0xffd070, 0xffa830, 1)
  // Eyes shine through the crack, and stay when the bell is gone.
  const eyes = group('eyes', ...both((s) => [ball([s * 0.27, 4.5, 1.62], [0.13, 0.17, 0.08], crack, 5)]), ball([0.02, 4.25, 1.72], [0.035, 0.2, 0.05], crack, 4))
  const skull = [ball([0, 4.45, 1], [0.5, 0.62, 0.52], flesh, 7), ...both((s) => [ball([s * 0.24, 4.5, 1.42], [0.16, 0.2, 0.1], dark, 5)])]
  const fangs = (y: number, up: number) => [-3, -2, -1, 0, 1, 2, 3].map((i) => limb([Math.sin(i * 0.38) * 0.55, y, 0.95 + Math.cos(i * 0.38) * 0.55], [Math.sin(i * 0.38) * 0.55, y + up, 0.97 + Math.cos(i * 0.38) * 0.57], 0.07, 0.01, claw, 4))
  const jaw = joint('jaw', [0, 3.85, 0.75], ball([0, 3.6, 1.05], [0.6, 0.2, 0.58], flesh, 7), ball([0, 3.71, 1.08], [0.5, 0.12, 0.5], dark, 7), ...fangs(3.66, 0.28))
  const snout = group('snout')
  snout.position.set(0, 3.8, 1.7)
  const head = joint('head', [0, 3.6, 0.6], ...skull, eyes, snout, horn, jaw, ...fangs(3.98, -0.24),
    gash('gash-horn', ...[-0.3, 0, 0.3].map((x): [P, P] => [[x, 4.95, 1.5 - Math.abs(x) * 0.4], [0.06, 0.3, 0.07]])))

  const weak = group('weak', ball([-1.25, 2.6, 0], [0.4, 0.45, 0.45], m(ORANGE, ORANGE, 1.2), 6))
  const extra = arm('extra', 1)
  extra.position.add(new THREE.Vector3(-0.5, 0.6, -0.6))
  extra.rotation.set(-2.2, 0, -0.5)
  weak.visible = extra.visible = false
  const torso = joint('torso', [0, 1.9, -0.4],
    ball([0, 3.05, -0.1], [1.25, 1.05, 1], cloth, 8), limb([0, 0.45, -0.25], [0, 2.9, -0.15], 1.25, 0.95, cloth, 9), limb([0, 0.3, -0.3], [0, 1.2, -0.25], 1.35, 1.1, rag, 7),
    limb([0, 3.3, 0.3], [0, 3.85, 0.9], 0.36, 0.28, flesh),
    ...[-2, -1, 0, 1, 2].map((i) => limb([i * 0.42, 1, 0.75 - Math.abs(i) * 0.16], [i * 0.48, 0.1, 1 - Math.abs(i) * 0.18], 0.24, 0.02, rag, 3)),
    head, arm('leg0', -1), arm('leg1', 1), shell,
    gash('gash-shell', ...both((s) => [0.4, 0.1, -0.2].map((z): [P, P] => [[s * 1.18, 2.75, z], [0.1, 0.4, 0.08]]))),
    tail, weak, extra)
  return group('boss', torso, leg('leg2', -1), leg('leg3', 1))
}

export const monsterModel = (look: Look, fx: Fx): THREE.Group => ({ crustjaw: bossModel, mourngale, stag, gnawdeep, tollkeeper })[look](fx)

/** A mourner: a small hooded ghost with a candle, facing +z. */
export function mournerModel(fx: Pick<RetroOptions, 'glitch' | 'flash'>): THREE.Group {
  const hood = retro(0x5a4f7c, fx)
  const dark = retro(0x120e1c, fx)
  const pale = retro(0xc8c4d8, fx)
  const flame = retro(0xffe890, { ...fx, glow: 0xffd050, glowPower: 1.2 })
  return group('mourner',
    limb([0, 0.05, 0], [0, 0.72, 0], 0.42, 0.24, hood, 6), ball([0, 0.82, 0], [0.29, 0.31, 0.3], hood, 6), limb([0, 1, -0.05], [0, 1.28, -0.22], 0.17, 0.01, hood, 5),
    ball([0, 0.79, 0.14], [0.2, 0.22, 0.18], dark, 6), ...both((s) => [ball([s * 0.08, 0.83, 0.31], [0.04, 0.055, 0.03], flame, 4)]),
    ...both((s) => [group(`claw${s}`, limb([s * 0.22, 0.6, 0.1], [s * 0.3, 0.5, 0.45], 0.09, 0.06, hood, 4), ...[-0.06, 0, 0.06].map((t) => limb([s * 0.3 + t, 0.5, 0.45], [s * 0.3 + t * 1.6, 0.42, 0.68], 0.03, 0.005, pale, 3)))]),
    limb([0.3, 0.5, 0.52], [0.3, 0.78, 0.52], 0.06, 0.055, pale, 5), ball([0.3, 0.88, 0.52], [0.055, 0.1, 0.055], flame, 5))
}

/** What a mecha Gnawdeep leaves in its tunnel. */
export function mineModel(): THREE.Group {
  return group('mine', ball([0, 0.2, 0], [0.5, 0.32, 0.5], retro(0x2a2f3a, {}), 7), ...[0, 1, 2, 3, 4].map((i) => limb([Math.sin(i * 1.26) * 0.42, 0.22, Math.cos(i * 1.26) * 0.42], [Math.sin(i * 1.26) * 0.62, 0.3, Math.cos(i * 1.26) * 0.62], 0.07, 0.01, retro(0x9aa8b8, {}), 4)), ball([0, 0.5, 0], 0.11, retro(0xe8ffff, { glow: 0x9fe8ff, glowPower: 1.6 }), 5))
}

/** What the later monsters rain on the arena. */
export function fallingModel(look: 'quill' | 'grave' | 'branch' | 'boulder' | 'missile'): THREE.Group {
  const bone = retro(BONE, {})
  if (look === 'missile') {
    const steel = retro(0x9aa8b8, {})
    const fin = retro(0x2a2f3a, {})
    return group('missile', limb([0, 0, 0], [0, 0.45, 0], 0.01, 0.17, fin, 6), limb([0, 0.45, 0], [0, 1.5, 0], 0.17, 0.17, steel, 6), box([0, 1.4, 0], [0.7, 0.32, 0.05], fin), box([0, 1.4, 0], [0.05, 0.32, 0.7], fin), ...flames([[0, 1.6, 0]], 0.9))
  }
  if (look === 'boulder') return boulderModel()
  if (look === 'branch') {
    const bark = retro(0x4c3f52, {})
    return group('branch', limb([0, 0, 0], [0.1, 1.6, 0], 0.13, 0.07, bark, 5), limb([0.05, 0.8, 0], [0.55, 1.4, 0.1], 0.07, 0.01, bark, 4), limb([0.07, 1.1, 0], [-0.4, 1.7, 0], 0.06, 0.01, bark, 4), ...flames([[0, 0, 0], [0.5, 1.3, 0.1], [-0.35, 1.6, 0]], 0.7))
  }
  if (look === 'quill') return group('quill', limb([0, 0, 0], [0, 1.7, 0], 0.02, 0.13, bone, 4), ...both((s) => [limb([0, 0.7, 0], [s * 0.35, 2.3, 0], 0.16, 0.02, retro(0x59608c, {}), 3)]))
  const stone = retro(0x8088a0, {})
  return group('grave', box([0, 0.75, 0], [1.2, 1.5, 0.35], stone), ball([0, 1.5, 0], [0.6, 0.45, 0.17], stone, 8), box([0, 0.95, 0.19], [0.14, 0.7, 0.05], retro(0x120e1c, {})), box([0, 1.1, 0.19], [0.5, 0.14, 0.05], retro(0x120e1c, {})))
}
