import { CFG, DROPS } from './game/config'
import { addItem } from './game/loot'
import { plant } from './game/terrain'
import { addPlayer, newGame, startRun } from './game/sim'
import type { MonsterKind } from './game/types'
import { createScene } from './render/scene'

/** Shows the art without a network: ?preview=lobby, lobby2, lobby3, lobby4, fight, armor, effects, cursed, mourngale, stag, gnawdeep, or tollkeeper. A monster with `mecha-` in front shows its mecha variant. */
export function preview(canvas: HTMLCanvasElement, which: string) {
  const mecha = which.startsWith('mecha-')
  if (mecha) which = which.slice(6)
  const g = newGame()
  const params = new URLSearchParams(location.search)
  const looks = [[1, 0], [2, 1], [3, 2], [5, 3]]
  if (which === 'lobby2') looks.splice(0, 4, [0, 0], [4, 1], [5, 2], [1, 3])
  if (which === 'lobby3') looks.splice(0, 4, [6, 4], [7, 5], [8, 6], [9, 7])
  if (which === 'lobby4') looks.splice(0, 4, [10, 8], [7, 4], [9, 6], [6, 5])
  if (which === 'armor') looks.splice(0, 4, [6, 4], [8, 6], [10, 8], [7, 5])
  looks.forEach(([hat, outfit], i) => addPlayer(g, `p${i}`, { name: `P${i}`, hat, outfit, weapon: i }))
  const scene = createScene(canvas, matchMedia('(prefers-reduced-motion: reduce)').matches)
  const now = () => performance.now() / 1000
  if (!which.startsWith('lobby')) {
    startRun(g, () => 0)
    const [a, b, c, d] = Object.values(g.players)
    a.pos = { x: -3.6, z: 1.5 }
    b.pos = { x: -1.2, z: 3 }
    c.pos = { x: 1.8, z: 2.8 }
    d.pos = { x: 4, z: 0.5 }
    a.items = [addItem(g, 'whip', null), addItem(g, 'shield', null)]
    b.items = [addItem(g, 'lance', null), addItem(g, 'charm', null)]
    a.aim = 2.2
    d.aim = -1.9
    c.statue = which !== 'armor'
    c.reviveProgress = 1
    addItem(g, 'lance', { x: 5, z: 4 })
    g.boss.pos = { x: 0, z: -1.5 }
    g.boss.angle = 0.45
    g.boss.mecha = mecha
    if (which !== 'crustjaw' && Object.hasOwn(DROPS, which)) {
      const kind = which as MonsterKind
      g.boss.kind = kind
      const parts = { whip: 'tail', shield: 'shell', lance: 'horn' } as const
      for (const i of Object.values(g.items)) {
        if (i.kind !== 'whip' && i.kind !== 'shield' && i.kind !== 'lance') continue
        if (kind === 'cursed') i.cursed = true
        else i.kind = DROPS[kind][parts[i.kind]]
      }
      if (params.has('broken')) g.boss.parts = { tail: 0, shell: 0, horn: 0 }
    }
    if (which === 'stag') {
      g.trees = plant(0)
      g.fires = [0, 1, 2, 3, 4].map((id) => ({ id, pos: { x: 5 + id * 1.2, z: -3 + id }, r: CFG.fire.r, from: 0, until: Infinity, ...(id > 2 && { by: 'p1' }) }))
    }
    if (which === 'gnawdeep') {
      if (params.has('cave')) g.caveAt = -9
      if (params.has('glow')) g.glowUntil = Infinity
      g.trees = [{ pos: { x: -5, z: -2 }, growsAt: 0, rock: true }]
    }
    if (which === 'cursed') {
      g.boss.weakHp = CFG.weakHp
      g.boss.angle = 0.9
      g.boss.parts.tail = 0
    }
    if (which === 'effects') {
      c.statue = false
      c.blocking = true
      d.buffUntil = Infinity
      g.boss.target = 'p2'
      const cast = () => {
        const t = now()
        const hit = { part: 'horn', amount: 20, resisted: false, wound: null } as const
        scene.event({ e: 'swing', by: 'p0', weapon: 'whip' }, t)
        scene.event({ e: 'swing', by: 'p1', weapon: 'hammer' }, t)
        scene.event({ e: 'swing', by: 'p2', weapon: 'shield' }, t)
        scene.event({ e: 'swing', by: 'p3', weapon: 'lance' }, t)
        scene.event({ e: 'hit', by: 'p1', weapon: 'hammer', strong: true, ...hit }, t)
        scene.event({ e: 'hit', by: 'p0', weapon: 'whip', strong: false, ...hit }, t)
        scene.event({ e: 'heal', by: 'p3', weapon: 'lantern', amount: 2, ids: ['p3', 'p2'] }, t)
      }
      setInterval(cast, 700)
    }
    const show = () => {
      if (which === 'effects' || which === 'armor') return
      const start = now()
      scene.event({ e: 'attack', attack: { id: 1, kind: 'slam', windup: 4, damage: 1, zone: { shape: 'circle', at: { x: 2.8, z: 1.5 }, r: 2.5 } } }, start)
      scene.event({ e: 'attack', attack: { id: 2, kind: 'sweep', windup: 4, damage: 1, zone: { shape: 'arc', at: g.boss.pos, angle: g.boss.angle + Math.PI, half: Math.PI / 3, r: 5 } } }, start)
      scene.event({ e: 'attack', attack: { id: 3, kind: 'charge', windup: 4, damage: 1, zone: { shape: 'lane', from: g.boss.pos, to: { x: -7, z: 5 }, w: 2.4 } } }, start)
    }
    show()
    setInterval(show, 4200)
  }
  const frame = () => {
    scene.draw(g, 'p1', null, now())
    requestAnimationFrame(frame)
  }
  frame()
}
