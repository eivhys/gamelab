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
