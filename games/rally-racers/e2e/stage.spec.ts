import { expect, test } from 'playwright/test'
import type { Car, Input } from '../src/car'

type Rally = { car: Car; mode: string; jump(s: number): void; robot(r: (car: Car) => Input): void }
declare global { interface Window { rally: Rally } }

const GAME = '/games/rally-racers/'

test('finishes a stage and keeps the time', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('link', { name: /rally racers/i }).click()
  await page.getByRole('button', { name: /winter/i }).click()
  await page.getByRole('button', { name: 'Start the stage' }).click({ timeout: 45_000 })
  await page.waitForFunction(() => window.rally.mode === 'driving', null, { timeout: 40_000 })

  await page.evaluate(() => {
    window.rally.jump(24_985)
    window.rally.robot((car) => ({ throttle: car.speed() < 15 ? 0.7 : 0, brake: 0, steer: Math.max(-1, Math.min(1, car.d * 0.2)), handbrake: 0 }))
  })
  await expect(page.getByRole('heading', { name: 'New best time' })).toBeVisible({ timeout: 30_000 })
  const best = await page.evaluate(() => [localStorage.getItem('rally-racers-best'), localStorage.getItem('rally-racers-best-winter')])
  expect(Number(best[0])).toBeGreaterThan(1)
  expect(JSON.parse(best[1]!).time).toBe(Number(best[0]))
  await page.goto('/')
  await expect(page.getByText(/Best: time 0:\d\d/)).toBeVisible()
  expect(errors).toEqual([])
})

test('pauses, and a dead engine ends the run', async ({ page }) => {
  await page.goto(GAME)
  await page.getByRole('button', { name: 'Start the stage' }).click({ timeout: 45_000 })
  await page.waitForFunction(() => window.rally.mode === 'driving', null, { timeout: 40_000 })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible()
  await page.getByRole('button', { name: 'Keep driving' }).click()
  await page.evaluate(() => { window.rally.car.health.engine = 0 })
  await expect(page.getByText('The engine is finished.')).toBeVisible({ timeout: 25_000 })
  expect(await page.evaluate(() => localStorage.getItem('rally-racers-best'))).toBeNull()
  await page.getByRole('button', { name: 'Change season' }).click()
  await expect(page.getByRole('button', { name: 'Start the stage' })).toBeVisible({ timeout: 45_000 })
})

test('a wheel can be set up, and drives with manual gears in first person', async ({ page }) => {
  // Axis 0 is the wheel, and 1 is a gas pedal that rests at 1. Buttons 0 to 2 are the two paddles, and first gear on the lever.
  await page.addInitScript(() => {
    const pad = { id: 'Test wheel', connected: true, mapping: '', axes: [0, 0], buttons: [0, 1, 2].map(() => ({ pressed: false, value: 0 })) }
    Object.assign(window, { pad })
    navigator.getGamepads = () => [pad as unknown as Gamepad]
  })
  type Fake = { pad: { axes: number[]; buttons: { pressed: boolean; value: number }[] } }
  const axis = async (i: number, ...values: number[]) => { for (const v of values) { await page.evaluate(([i, v]) => { (window as unknown as Fake).pad.axes[i] = v }, [i, v]); await page.waitForTimeout(80) } }
  const button = (i: number, on: boolean) => page.evaluate(([i, on]) => { (window as unknown as Fake).pad.buttons[i as number] = { pressed: Boolean(on), value: Number(on) } }, [i, on])
  const gear = () => page.evaluate(() => window.rally.car.gear), step = page.locator('#rig-step'), skip = page.locator('#rig-next')

  await page.goto(GAME)
  await expect(page.getByRole('button', { name: 'Start the stage' })).toBeVisible({ timeout: 45_000 })
  await page.locator('#camera').selectOption('First person')
  await page.locator('#gears').selectOption('Manual')
  await page.getByRole('button', { name: 'Set up a wheel' }).click()
  await expect(step).toContainText('Turn it to the right')
  await axis(0, 0.2, 0.5)
  await expect(step).toContainText('gas')
  await axis(0, 0)
  await axis(1, 0.98, 0, -1, 0, 1)
  for (const what of ['brake', 'clutch', 'handbrake']) { await expect(step).toContainText(what); await skip.click() }
  for (const [i, what] of ['shifts up', 'shifts down'].entries()) { await expect(step).toContainText(what); await page.waitForTimeout(150); await button(i, true); await page.waitForTimeout(150); await button(i, false) }
  for (const what of ['first', 'second']) { await expect(step).toContainText(what); await page.waitForTimeout(150); if (what === 'second') break; await button(2, true); await page.waitForTimeout(150); await button(2, false) }
  while ((await skip.textContent()) === 'Skip') await skip.click()
  await skip.click()

  await page.getByRole('button', { name: 'Start the stage' }).click()
  await page.waitForFunction(() => window.rally.mode === 'driving', null, { timeout: 40_000 })
  await axis(0, 0.25)
  await expect.poll(() => page.evaluate(() => window.rally.car.steer)).toBeCloseTo(0.29, 1)
  await axis(0, 0)
  await axis(1, -1)
  await expect.poll(() => page.evaluate(() => window.rally.car.speed()), { timeout: 15_000 }).toBeGreaterThan(2)
  expect(await gear()).toBe(1)
  await button(0, true)
  await expect.poll(gear).toBe(2)
  await button(0, false)
  await button(2, true)
  await expect.poll(gear).toBe(1)
  // An empty lever is neutral.
  await button(2, false)
  await expect.poll(gear).toBe(0)
})
