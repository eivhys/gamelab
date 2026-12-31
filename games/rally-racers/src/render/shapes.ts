import * as THREE from 'three'

export const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d, Math.ceil(w / 0.12), Math.ceil(h / 0.12), Math.ceil(d / 0.12)).translate(x, y, z)
/** A box with rounded edges, fine enough to bend. */
export function slab(w: number, h: number, d: number, x: number, y: number, z: number, r = 0.02) {
  const cuts = (l: number) => { const e = Math.min(r, l * 0.499), n = Math.max(1, Math.round((l - 2 * e) / 0.07)); return [-l / 2, -l / 2 + e * 0.3, ...Array.from({ length: n + 1 }, (_, i) => -l / 2 + e + ((l - 2 * e) * i) / n), l / 2 - e * 0.3, l / 2] }
  const size = [w, h, d], C = size.map(cuts), pos: number[] = [], inner = new THREE.Vector3(), p = new THREE.Vector3(), e = Math.min(r, Math.min(w, h, d) * 0.499)
  for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const A = (axis + 1) % 3, B = (axis + 2) % 3, at = (i: number, j: number) => {
      const v = [0, 0, 0]; v[axis] = (s * size[axis]) / 2; v[A] = C[A][i]; v[B] = C[B][j]
      p.set(v[0], v[1], v[2]); inner.set(...(v.map((q, k) => Math.max(-size[k] / 2 + e, Math.min(size[k] / 2 - e, q))) as [number, number, number]))
      return p.sub(inner).normalize().multiplyScalar(e).add(inner).toArray()
    }
    for (let i = 0; i < C[A].length - 1; i++) for (let j = 0; j < C[B].length - 1; j++) {
      const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]
      for (const k of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) pos.push(q[k][0] + x, q[k][1] + y, q[k][2] + z)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3))
  return g
}
export const rod = (a: number[], b: number[], r: number) => {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), 8)
  return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)
}
export const pipe = (points: number[][], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 20, r, 8)
