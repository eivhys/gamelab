import { expect, test } from 'playwright/test'

test('Monster Mash starts from the arcade and comes back', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/')
  const game = page.getByRole('link', { name: 'Monster Mash' })
  await expect(game).toContainText('No best yet')
  await page.evaluate(() => localStorage.setItem('monster-mash-best', '7'))
  // Cabinets are in alphabetical order, and Double Doodle comes first.
  await page.keyboard.press('ArrowRight')
  await expect(game).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('link', { name: 'Rally Racers' })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(game).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/games\/monster-mash\/$/)
  await page.goto('/games/monster-mash/?local')
  await expect(page.getByRole('button', { name: 'Start hunt' })).toBeVisible()
  await page.getByRole('link', { name: 'Arcade' }).click()
  await expect(game).toContainText('Best: fight 7')
  // The back button opens a working room, not the one that closed.
  await page.goBack()
  await page.getByRole('button', { name: 'Start hunt' }).click()
  await expect(page.locator('.slots')).toBeVisible()
  expect(errors).toEqual([])
})
