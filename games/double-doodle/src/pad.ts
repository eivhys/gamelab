import { ERASER, INKS, INK_NAMES, MAX_CHUNK, type Op, SHEET, SIZES, type Stroke } from './drawing'

export function paint(ctx: CanvasRenderingContext2D, strokes: Stroke[]) {
  ctx.fillStyle = INKS[ERASER]
  ctx.fillRect(0, 0, SHEET.w, SHEET.h)
  ctx.lineCap = ctx.lineJoin = 'round'
  for (const { c, s, p } of strokes.slice(strokes.findLastIndex((x) => x.c < 0) + 1)) {
    ctx.strokeStyle = INKS[c]
    ctx.lineWidth = SIZES[s]
    ctx.beginPath()
    ctx.moveTo(p[0], p[1])
    // Curves through the midpoints hide the corners between points.
    for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2)
    ctx.lineTo(p[p.length - 2], p[p.length - 1])
    ctx.stroke()
  }
}

/** The marker in your hand, shared by every sheet you draw on. */
const tool = { c: 0, s: 1 }

/** A sheet of paper. With `draw`, it can be drawn on. */
export function createPad(strokes: () => Stroke[], draw?: (op: Op) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = SHEET.w
  canvas.height = SHEET.h
  const ctx = canvas.getContext('2d')!
  let queued = false
  // ponytail: repaints the whole drawing each frame it changes. Paint only new points if long drawings get slow.
  function refresh() {
    if (queued) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      paint(ctx, strokes())
    })
  }
  refresh()

  let pen: number | null = null
  let first = true
  let points: number[] = []
  let last = { x: 0, y: 0 }
  let timer = 0
  function flush() {
    clearTimeout(timer)
    timer = 0
    for (let i = 0; i < points.length; i += MAX_CHUNK) {
      draw!({ k: 'ink', first, ...tool, p: points.slice(i, i + MAX_CHUNK) })
      first = false
    }
    points = []
    refresh()
  }
  if (draw) {
    canvas.classList.add('mine')
    const add = (e: PointerEvent, always = false) => {
      const box = canvas.getBoundingClientRect()
      const on = (v: number, max: number) => Math.round(Math.min(1, Math.max(0, v)) * max)
      const x = on((e.clientX - box.left) / box.width, SHEET.w)
      const y = on((e.clientY - box.top) / box.height, SHEET.h)
      if (!always && Math.hypot(x - last.x, y - last.y) < 4) return
      last = { x, y }
      points.push(x, y)
    }
    canvas.addEventListener('pointerdown', (e) => {
      if (pen !== null || e.button !== 0) return
      e.preventDefault()
      pen = e.pointerId
      canvas.setPointerCapture(pen)
      first = true
      add(e, true)
      flush()
    })
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pen) return
      const all = e.getCoalescedEvents?.() ?? []
      for (const c of all.length ? all : [e]) add(c)
      if (points.length) timer ||= window.setTimeout(flush, 40)
    })
    const lift = (e: PointerEvent) => {
      if (e.pointerId !== pen) return
      flush()
      pen = null
    }
    canvas.addEventListener('pointerup', lift)
    canvas.addEventListener('pointercancel', lift)
  }
  return { canvas, refresh, busy: () => pen !== null }
}
export type Pad = ReturnType<typeof createPad>

/** Markers, sizes, undo, and clear. */
export function createTools(draw: (op: Op) => void): HTMLElement {
  const el = document.createElement('div')
  el.className = 'tools'
  const button = (cls: string, label: string, click: () => void) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = cls
    b.title = b.ariaLabel = label
    b.onclick = () => {
      click()
      show()
    }
    return b
  }
  const inks = INKS.map((color, c) => {
    const b = button(c === ERASER ? 'ink eraser' : 'ink', INK_NAMES[c], () => (tool.c = c))
    b.style.setProperty('--ink', color)
    return b
  })
  const sizes = SIZES.map((_, s) => button(`size s${s}`, ['Thin', 'Medium', 'Thick'][s], () => (tool.s = s)))
  const undo = button('text', 'Undo', () => draw({ k: 'undo' }))
  const clear = button('text', 'Clear', () => draw({ k: 'clear' }))
  undo.textContent = 'Undo'
  clear.textContent = 'Clear'
  const group = (label: string, ...children: HTMLElement[]) => {
    const g = document.createElement('div')
    g.role = 'group'
    g.ariaLabel = label
    g.append(...children)
    return g
  }
  el.append(group('Colors', ...inks), group('Brush sizes', ...sizes), group('Fix it', undo, clear))
  function show() {
    inks.forEach((b, c) => (b.ariaPressed = String(c === tool.c)))
    sizes.forEach((b, s) => (b.ariaPressed = String(s === tool.s)))
  }
  show()
  return el
}
