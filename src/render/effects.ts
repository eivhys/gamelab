import * as THREE from 'three'
import type { Vec } from '../game/types'

type Effect = { object: THREE.Object3D; born: number; life: number; update(t: number, dt: number): void }

const glow = (color: number, opacity: number) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })
const solid = (color: number, opacity = 1) => new THREE.MeshLambertMaterial({ color, flatShading: true, transparent: true, opacity, depthWrite: opacity === 1 })
const chip = new THREE.BoxGeometry(1, 1, 1)
const puff = new THREE.IcosahedronGeometry(1, 0)
const thorn = new THREE.ConeGeometry(1, 1, 5).translate(0, 0.5, 0)
const shared = new Set<THREE.BufferGeometry>([chip, puff, thorn])
const fadeOut = (t: number) => (1 - t) ** 1.5

/** Short-lived flashes, trails, and sparks. None of them affect the rules. */
export function createEffects(scene: THREE.Scene, reducedMotion: boolean) {
  let live: Effect[] = []
  let clock = 0
  const add = (object: THREE.Object3D, life: number, update: Effect['update'], delay = 0) => {
    object.visible = false
    scene.add(object)
    live.push({ object, born: clock + delay, life, update })
  }
  const remove = (o: THREE.Object3D) => {
    o.removeFromParent()
    o.traverse((c) => {
      if (!(c instanceof THREE.Mesh)) return
      if (!shared.has(c.geometry)) c.geometry.dispose()
      c.material.dispose()
    })
  }

  return {
    update(now: number, dt: number) {
      clock = now
      live = live.filter((e) => {
        const t = (now - e.born) / e.life
        if (t >= 1) {
          remove(e.object)
          return false
        }
        e.object.visible = t >= 0
        if (t >= 0) e.update(t, dt)
        return true
      })
    },

    /** A crescent that sweeps through the swing. */
    slash(at: Vec, aim: number, color: number, reach: number, half: number, life = 0.2, backhand = false) {
      const pivot = new THREE.Group()
      const material = glow(color, 0.9)
      const parts = [0, 1, 2].map((i) => {
        const wide = 0.55 - i * 0.16
        const m = new THREE.Mesh(new THREE.RingGeometry(reach - wide, reach, 14, 1, -Math.PI / 2 - half * (0.7 - i * 0.2), half * (0.7 - i * 0.1)).rotateX(-Math.PI / 2), material)
        m.position.y = i * 0.06
        return m
      })
      pivot.add(...parts)
      pivot.position.set(at.x, 0.75, at.z)
      if (backhand) pivot.scale.x = -1
      add(pivot, life, (t) => {
        pivot.rotation.y = aim + (reducedMotion ? 0 : (0.5 - Math.min(1, t * 1.6)) * half * (backhand ? -1.4 : 1.4))
        material.opacity = 0.9 * fadeOut(t)
      })
    },

    /** An expanding ring on the ground. */
    ring(at: Vec, color: number, from: number, to: number, life = 0.45, y = 0.09, delay = 0) {
      const material = glow(color, 0.9)
      const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 32).rotateX(-Math.PI / 2), material)
      m.position.set(at.x, y, at.z)
      add(m, life, (t) => {
        m.scale.setScalar(reducedMotion ? to : from + (to - from) * (1 - (1 - t) ** 3))
        material.opacity = 0.9 * fadeOut(t)
      }, delay)
    },

    /** Clouds kicked up from the ground. */
    dust(at: Vec, count: number, spread: number, delay = 0) {
      const group = new THREE.Group()
      const material = solid(0x8c92ac, 0.55)
      const puffs = Array.from({ length: reducedMotion ? Math.ceil(count / 2) : count }, (_, i) => {
        const m = new THREE.Mesh(puff, material)
        const a = (i / count) * Math.PI * 2 + Math.random()
        const r = spread * (0.35 + Math.random() * 0.65)
        m.position.set(Math.sin(a) * r * 0.5, 0.15, Math.cos(a) * r * 0.5)
        group.add(m)
        return { m, x: Math.sin(a) * r, z: Math.cos(a) * r, size: 0.22 + Math.random() * 0.3 }
      })
      group.position.set(at.x, 0, at.z)
      add(group, 0.75, (t, dt) => {
        for (const { m, x, z, size } of puffs) {
          m.position.x += x * dt * (1 - t)
          m.position.z += z * dt * (1 - t)
          m.position.y += dt * 0.7
          m.scale.setScalar(size * (0.5 + Math.sqrt(t) * 1.2))
          m.rotation.y += dt * 2
        }
        material.opacity = 0.55 * fadeOut(t)
      }, delay)
    },

    /** Heavy chunks thrown into the air. */
    rocks(at: Vec, count: number, color: number, delay = 0) {
      const group = new THREE.Group()
      const material = solid(color)
      const chunks = Array.from({ length: reducedMotion ? Math.ceil(count / 3) : count }, () => {
        const m = new THREE.Mesh(puff, material)
        m.scale.setScalar(0.1 + Math.random() * 0.2)
        const a = Math.random() * Math.PI * 2
        const out = 1.5 + Math.random() * 3.5
        group.add(m)
        return { m, v: new THREE.Vector3(Math.sin(a) * out, 5 + Math.random() * 5, Math.cos(a) * out) }
      })
      group.position.set(at.x, 0.1, at.z)
      add(group, 1, (t, dt) => {
        for (const { m, v } of chunks) {
          v.y -= 18 * dt
          m.position.addScaledVector(v, dt)
          if (m.position.y < 0) {
            m.position.y = 0
            v.set(v.x * 0.4, Math.abs(v.y) * 0.3, v.z * 0.4)
          }
          m.rotation.x += dt * 7
        }
        material.opacity = Math.min(1, (1 - t) * 3)
      }, delay)
    },

    /** Dark fractures that stay on the ground for a moment. */
    crack(at: Vec, r: number) {
      const group = new THREE.Group()
      const material = new THREE.MeshBasicMaterial({ color: 0x120e22, transparent: true, opacity: 0.85, depthWrite: false })
      const arms = 8
      for (let i = 0; i < arms; i++) {
        let a = (i / arms) * Math.PI * 2 + Math.random() * 0.5
        let p = { x: 0, z: 0 }
        for (let j = 0; j < 3; j++) {
          const length = (r / 3) * (0.7 + Math.random() * 0.4)
          const m = new THREE.Mesh(chip, material)
          m.scale.set(0.2 - j * 0.055, 0.01, length)
          m.position.set(p.x + (Math.sin(a) * length) / 2, 0.03, p.z + (Math.cos(a) * length) / 2)
          m.rotation.y = a
          group.add(m)
          p = { x: p.x + Math.sin(a) * length, z: p.z + Math.cos(a) * length }
          a += (Math.random() - 0.5) * 1.1
        }
      }
      group.position.set(at.x, 0, at.z)
      add(group, 2.4, (t) => {
        material.opacity = 0.85 * Math.min(1, (1 - t) * 2)
      })
    },

    /** Stone thorns that burst up through the ground and sink back. */
    spikes(at: Vec, r: number, color: number) {
      const group = new THREE.Group()
      const material = solid(color)
      const thorns = Array.from({ length: 11 }, (_, i) => {
        const m = new THREE.Mesh(thorn, material)
        const a = i * 2.4
        const d = r * 0.85 * Math.sqrt(i / 11)
        m.position.set(Math.sin(a) * d, 0, Math.cos(a) * d)
        // Lean outward, away from the center.
        m.rotation.set(Math.cos(a) * 0.4 * (d / r), 0, -Math.sin(a) * 0.4 * (d / r))
        group.add(m)
        return { m, height: 1.9 - d * 0.4 + Math.random() * 0.4, late: (d / r) * 0.12 }
      })
      group.position.set(at.x, -0.05, at.z)
      add(group, 0.7, (t) => {
        for (const { m, height, late } of thorns) {
          const u = Math.max(0, t - late)
          const up = u < 0.12 ? u / 0.12 : u < 0.45 ? 1 : Math.max(0, 1 - (u - 0.45) / 0.4)
          m.scale.set(0.27 * Math.min(1, up * 2) + 0.001, height * up + 0.001, 0.27 * Math.min(1, up * 2) + 0.001)
        }
      })
    },

    /** Angry breath. */
    steam(at: THREE.Vector3) {
      const group = new THREE.Group()
      const material = solid(0xe8ecff, 0.5)
      for (const side of [-1, 1]) {
        const m = new THREE.Mesh(puff, material)
        m.position.x = side * 0.25
        group.add(m)
      }
      group.position.copy(at)
      add(group, 0.6, (t, dt) => {
        group.position.y += dt * 1.6
        for (const m of group.children) m.scale.setScalar(0.1 + t * 0.32)
        material.opacity = 0.5 * fadeOut(t)
      })
    },

    /** Chips that burst out and fall. */
    sparks(at: THREE.Vector3, color: number, count: number, speed = 5, size = 0.13) {
      const group = new THREE.Group()
      const material = glow(color, 1)
      const chips = Array.from({ length: reducedMotion ? Math.ceil(count / 3) : count }, () => {
        const m = new THREE.Mesh(chip, material)
        m.scale.setScalar(size * (0.6 + Math.random() * 0.8))
        const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.1, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.5 + Math.random() * 0.7))
        group.add(m)
        return { m, v }
      })
      group.position.copy(at)
      add(group, 0.45, (t, dt) => {
        for (const { m, v } of chips) {
          v.y -= 14 * dt
          m.position.addScaledVector(v, dt * (reducedMotion ? 0.3 : 1))
          m.rotation.x += dt * 9
        }
        material.opacity = fadeOut(t)
      })
    },

    /** Motes that rise from someone being healed. */
    rise(at: Vec, color: number, count = 7) {
      const group = new THREE.Group()
      const material = glow(color, 0.95)
      for (let i = 0; i < count; i++) {
        const m = new THREE.Mesh(chip, material)
        const a = (i / count) * Math.PI * 2
        m.position.set(Math.sin(a) * 0.55, (i % 3) * 0.25, Math.cos(a) * 0.55)
        m.scale.set(0.09, 0.26, 0.09)
        group.add(m)
      }
      group.position.set(at.x, 0.2, at.z)
      add(group, 0.7, (t, dt) => {
        if (!reducedMotion) group.position.y += dt * 2
        material.opacity = fadeOut(t)
      })
    },

    /** The tail whip: a chain whose tip lags, then cracks. */
    whip(at: Vec, aim: number, color: number, reach: number) {
      const group = new THREE.Group()
      const material = glow(color, 1)
      const count = 13
      const links = Array.from({ length: count }, (_, i) => {
        const m = new THREE.Mesh(chip, material)
        const thick = 0.26 - i * 0.015
        m.scale.set(thick, thick, reach / count + 0.12)
        group.add(m)
        return m
      })
      group.position.set(at.x, 0.8, at.z)
      add(group, 0.32, (t) => {
        links.forEach((m, i) => {
          const f = (i + 1) / count
          const progress = reducedMotion ? 0.5 : Math.min(1, Math.max(0, t * 1.9 - f * 0.55))
          const a = aim + 1.7 - 3.4 * progress
          const r = f * reach
          m.position.set(Math.sin(a) * r, Math.sin(f * Math.PI) * 0.4, Math.cos(a) * r)
          m.rotation.y = a + (progress > 0 && progress < 1 ? 0.7 * f : 0)
        })
        material.opacity = t < 0.7 ? 1 : (1 - t) / 0.3
      })
    },

    /** The lance dash: long streaks along the path. */
    streak(at: Vec, aim: number, color: number, length: number) {
      const pivot = new THREE.Group()
      const material = glow(color, 0.9)
      for (const [x, y, w, part] of [[0, 0.8, 0.34, 1], [0.35, 0.5, 0.12, 0.8], [-0.35, 1.05, 0.12, 0.7]]) {
        const m = new THREE.Mesh(chip, material)
        m.scale.set(w, w * 0.6, length * part)
        m.position.set(x, y, (length * part) / 2)
        pivot.add(m)
      }
      pivot.position.set(at.x, 0, at.z)
      pivot.rotation.y = aim
      add(pivot, 0.45, (t) => {
        if (!reducedMotion) pivot.scale.set(1 - t * 0.8, 1, Math.min(1, t * 4))
        material.opacity = 0.9 * fadeOut(t)
      })
    },
  }
}
export type Effects = ReturnType<typeof createEffects>
