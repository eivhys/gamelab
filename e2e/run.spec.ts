import { type BrowserContext, type Page, expect, test } from 'playwright/test'

const HATS = ['Knight helm', 'Samurai helm', 'Crustjaw helm', 'Ranger hood']

async function openRoom(context: BrowserContext, players: number, query: string) {
  const errors: string[] = []
  const open = async (url: string) => {
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(String(e)))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await page.goto(url)
    await expect(page.getByRole('heading', { name: 'Your hunter' })).toBeVisible()
    return page
  }
  const pages = [await open(`/?${query}`)]
  const link = await pages[0].getByLabel('Invite link').inputValue()
  for (let i = 1; i < players; i++) pages.push(await open(link))
  return { pages, link, errors }
}

/** Plays with real key and mouse events: walk to the boss, aim at it, and keep swinging. */
const autoplay = (page: Page) =>
  page.evaluate(() => {
    const { session, scene, me } = (window as any).cursed
    const key = (type: string, code: string) => dispatchEvent(new KeyboardEvent(type, { code }))
    setInterval(() => {
      const g = session.game()
      if (g.phase !== 'fight' && g.phase !== 'rematch') return
      const at = scene.toScreen(g.boss.pos)
      dispatchEvent(new PointerEvent('pointermove', { clientX: at.x, clientY: at.y }))
      const dx = g.boss.pos.x - me.pos.x
      const dz = g.boss.pos.z - me.pos.z
      const near = Math.hypot(dx, dz) < 3
      for (const [code, on] of [['KeyA', dx < -0.5], ['KeyD', dx > 0.5], ['KeyW', dz < -0.5], ['KeyS', dz > 0.5]] as const)
        key(on && !near ? 'keydown' : 'keyup', code)
      document.querySelector('canvas')!.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }))
    }, 50)
  })

test('four tabs finish a run', async ({ context }) => {
  const { pages, link, errors } = await openRoom(context, 4, 'local&lag=150&fast')
  for (const [i, page] of pages.entries()) {
    await page.getByLabel('Name', { exact: true }).fill(`Hunter ${i}`)
    while ((await page.locator('output').first().textContent()) !== HATS[i]) await page.getByLabel('Next head').click()
  }
  for (const page of pages) for (let i = 0; i < 4; i++) await expect(page.locator('.tags')).toContainText(`Hunter ${i}`)
  await expect(pages[0].getByText('4 of 4 hunters here')).toBeVisible()

  const fifth = await context.newPage()
  await fifth.goto(link)
  await expect(fifth.getByText('This room is full.')).toBeVisible()
  await fifth.close()

  await pages[0].getByRole('button', { name: 'Start hunt' }).click()
  for (const page of pages) await autoplay(page)
  for (const page of pages) await expect(page.getByRole('heading', { name: 'Split the loot' })).toBeVisible({ timeout: 25_000 })

  await pages[1].getByRole('button', { name: 'Claim Healing charm' }).click()
  await expect(pages[3].getByText('Claimed by Hunter 1')).toBeVisible()
  for (const page of pages) await page.getByRole('button', { name: 'Ready', exact: true }).click()
  await expect(pages[1].locator('.slots')).toContainText('Healing charm')
  await expect(pages[2].locator('.resist')).toContainText('Resist')

  for (const page of pages) await expect(page.getByText(/Cartridge beaten|The cartridge keeps you/)).toBeVisible({ timeout: 25_000 })
  await pages[0].getByRole('button', { name: 'Play again' }).click()
  await expect(pages[3].getByText('Waiting for the host to start.')).toBeVisible()
  expect(errors).toEqual([])
})

test('closing the host shows the host-left message', async ({ context }) => {
  const { pages } = await openRoom(context, 2, 'local')
  await pages[0].close({ runBeforeUnload: false })
  await expect(pages[1].getByText('The host left. This run is over.')).toBeVisible({ timeout: 10_000 })
  await pages[1].getByRole('button', { name: 'Start a new room' }).click()
  await expect(pages[1].getByRole('button', { name: 'Start hunt' })).toBeVisible()
})

test('a wrong code and a started run explain themselves', async ({ context, page }) => {
  await page.goto('/?local#nope')
  await expect(page.getByText('Room not found. Check the link.')).toBeVisible()
  const { pages, link } = await openRoom(context, 1, 'local')
  await pages[0].getByRole('button', { name: 'Start hunt' }).click()
  const late = await context.newPage()
  await late.goto(link)
  await expect(late.getByText('This run has already started.')).toBeVisible()
})
