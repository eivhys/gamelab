import { type BrowserContext, type Page, expect, test } from 'playwright/test'

async function openRoom(context: BrowserContext, players: number) {
  const errors: string[] = []
  const open = async (url: string) => {
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(String(e)))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    await page.goto(url)
    await expect(page.getByText(/of 16 players/)).toBeVisible()
    return page
  }
  const pages = [await open('/games/double-doodle/?local')]
  const link = await pages[0].getByLabel('Invite link').inputValue()
  while (pages.length < players) pages.push(await open(link))
  for (const [i, page] of pages.entries()) {
    await page.getByLabel('Your name').fill(`Artist ${i}`)
    await page.getByLabel('Your name').press('Enter')
  }
  await expect(pages[0].locator('.lobby .players li')).toHaveCount(players)
  return { pages, errors, link }
}
const choices = '.choices button'
/** The page that picks the word this turn. */
async function pickWord(pages: Page[]) {
  const shown = () => Promise.all(pages.map((p) => p.locator(choices).first().isVisible()))
  await expect.poll(async () => (await shown()).includes(true), { timeout: 15_000 }).toBe(true)
  const picker = pages[(await shown()).indexOf(true)]
  const word = (await picker.locator(choices).first().textContent())!
  await picker.locator(choices).first().click()
  await expect(picker.locator('.tools:visible')).toBeVisible()
  return word
}
async function scrawl(page: Page) {
  const box = (await page.locator('.game canvas.mine').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.7, { steps: 8 })
  await page.mouse.up()
}
/** How many pixels of a sheet aren't white. */
const inked = (page: Page, i = 0) =>
  page.locator('.sheets canvas').nth(i).evaluate((c: HTMLCanvasElement) => {
    const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
    let n = 0
    for (let k = 0; k < data.length; k += 4) if (data[k] < 128) n++
    return n
  })
/** Splits the pages by role, once every tab has heard that the drawing started. */
async function drawing(pages: Page[], artists: number) {
  const roles = () => Promise.all(pages.map((p) => p.locator('.game canvas.mine').isVisible()))
  await expect.poll(async () => (await roles()).filter(Boolean).length).toBe(artists)
  const mine = await roles()
  return { artists: pages.filter((_, i) => mine[i]), guessers: pages.filter((_, i) => !mine[i]) }
}

test('three tabs play a classic game', async ({ context }) => {
  test.setTimeout(150_000)
  const { pages, errors } = await openRoom(context, 3)
  await pages[0].getByRole('button', { name: 'Norsk' }).click()
  await expect(pages[1].getByText('Words are in Norwegian')).toBeVisible()
  await pages[0].getByRole('button', { name: 'English' }).click()
  await pages[0].getByRole('button', { name: 'Start drawing' }).click()
  for (let turn = 0; turn < 9; turn++) {
    const word = await pickWord(pages)
    const { artists, guessers } = await drawing(pages, 1)
    if (turn === 0) {
      await artists[0].bringToFront()
      await scrawl(artists[0])
      for (const g of guessers) {
        await g.bringToFront()
        await expect.poll(() => inked(g)).toBeGreaterThan(3000)
      }
      await artists[0].getByRole('button', { name: 'Undo' }).last().click()
      await guessers[0].bringToFront()
      await expect.poll(() => inked(guessers[0])).toBe(0)
      await guessers[0].getByLabel('Your guess').fill('nonsense')
      await guessers[0].getByLabel('Your guess').press('Enter')
      await expect(guessers[1].locator('.feed')).toContainText('nonsense')
    }
    for (const g of guessers) {
      await g.getByLabel('Your guess').fill(word)
      await g.getByLabel('Your guess').press('Enter')
    }
    for (const p of pages) await expect(p.getByRole('img', { name: `It was ${word}` })).toBeVisible()
  }
  for (const p of pages) await expect(p.getByRole('heading', { name: /win/ })).toBeVisible({ timeout: 15_000 })
  await expect(pages[1].getByText(/New personal best|can start another/).first()).toBeVisible()
  expect(await pages[0].evaluate(() => Number(localStorage.getItem('double-doodle-best')))).toBeGreaterThan(0)
  await pages[0].getByRole('button', { name: 'Play again' }).click()
  await expect(pages[2].getByText('Round 1 of 3')).toBeVisible()
  expect(errors).toEqual([])
})

test('eight tabs duel, and the host leaving ends the game', async ({ context }) => {
  test.setTimeout(120_000)
  const { pages, errors } = await openRoom(context, 8)
  await pages[0].getByRole('button', { name: 'Start drawing' }).click()
  const word = await pickWord(pages)
  const { artists, guessers } = await drawing(pages, 2)
  await artists[0].bringToFront()
  await scrawl(artists[0])
  await artists[1].bringToFront()
  await expect(artists[1].getByText('You against Artist')).toBeVisible()
  await expect(artists[1].locator('.sheets canvas')).toHaveCount(1)
  expect(await inked(artists[1])).toBe(0)
  for (const g of guessers) {
    await g.getByLabel('Your guess').fill(word)
    await g.getByLabel('Your guess').press('Enter')
    await g.getByRole('button', { name: /’s drawing/ }).first().click()
  }
  await expect(artists[1].getByRole('img', { name: `It was ${word}` })).toBeVisible()
  await artists[1].bringToFront()
  await expect.poll(async () => (await inked(artists[1], 0)) + (await inked(artists[1], 1))).toBeGreaterThan(3000)
  await pages[0].close()
  await expect(pages[1].getByRole('heading', { name: 'The connection to the host is gone' })).toBeVisible({ timeout: 20_000 })
  expect(errors).toEqual([])
})

test('the address bar works as an invite, and survives a reload', async ({ context }) => {
  const { pages: [host], link } = await openRoom(context, 1)
  expect(host.url()).toBe(link)
  await host.reload()
  await expect(host.getByLabel('Invite link')).toHaveValue(link)
  const guest = await context.newPage()
  await guest.goto(host.url())
  await expect(guest.getByText('2 of 16 players')).toBeVisible()
  await expect(host.getByText('2 of 16 players')).toBeVisible()
})
