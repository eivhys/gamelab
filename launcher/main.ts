type GameInfo = {
  title: string
  tagline: string
  players: string
  /** The cabinet's color. */
  color: string
  /** Where the game keeps its best score in localStorage, and what the number counts. A clock score is in seconds. */
  best?: { key: string; label: string; format?: 'clock' }
}

const infos = import.meta.glob<GameInfo>('/games/*/game.json', { eager: true, import: 'default' })
const covers = import.meta.glob<string>('/games/*/cover.png', { eager: true, import: 'default', query: '?url' })

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...children: (Node | string)[]) {
  const el = document.createElement(tag)
  el.className = cls
  el.append(...children)
  return el
}

function bestScore({ best }: GameInfo): string {
  try {
    const score = best && Number(localStorage.getItem(best.key))
    if (!best || !score) return 'No best yet'
    const text = best.format === 'clock' ? `${Math.floor(score / 60)}:${String(Math.floor(score % 60)).padStart(2, '0')}` : score
    return `Best: ${best.label} ${text}`
  } catch {
    // Storage can be blocked. The game still runs.
    return 'No best yet'
  }
}

function cabinet(tag: 'a' | 'div', title: string, screen: Node, ...lines: Node[]) {
  const stick = h('span', 'stick')
  const buttons = h('span', 'buttons', h('i', ''), h('i', ''), h('i', ''))
  const controls = h('span', 'controls', stick, buttons)
  controls.ariaHidden = 'true'
  return h(tag, 'cabinet', h('span', 'marquee', title), h('span', 'screen', screen), controls, h('span', 'front', ...lines))
}

const games = Object.entries(infos).map(([file, info]) => {
  const folder = file.replace('/game.json', '')
  const cover = covers[`${folder}/cover.png`]
  const art = cover ? h('img', '') : h('span', 'static')
  if (art instanceof HTMLImageElement) Object.assign(art, { src: cover, alt: '' })
  const best = h('span', 'best')
  const link = cabinet('a', info.title, art, h('span', '', info.tagline), h('span', '', info.players), best) as HTMLAnchorElement
  link.querySelector('.screen')!.append(h('span', 'start', 'Press start'))
  link.href = `.${folder}/`
  link.style.setProperty('--c', info.color)
  return { link, showBest: () => (best.textContent = bestScore(info)) }
})
const links = games.map((g) => g.link)

const empty = cabinet('div', '? ? ?', h('span', 'static'), h('span', '', 'Coming soon'))
empty.classList.add('off')
document.querySelector('#games')!.append(...links, empty)

let selected = 0
function select(i: number, focus = true) {
  selected = (i + links.length) % links.length
  links.forEach((l, n) => l.classList.toggle('on', n === selected))
  if (focus) links[selected].focus()
}
links.forEach((l, i) => {
  l.addEventListener('focus', () => select(i, false))
  l.addEventListener('pointerenter', () => select(i, false))
})
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (e.code === 'ArrowRight' || e.code === 'KeyD') select(selected + 1)
  else if (e.code === 'ArrowLeft' || e.code === 'KeyA') select(selected - 1)
  else if (e.code === 'Enter' || e.code === 'Space') links[selected].click()
  else return
  e.preventDefault()
})
// Also runs when the browser's back button restores this page, so a new best shows up.
addEventListener('pageshow', () => games.forEach((g) => g.showBest()))
select(0, false)
