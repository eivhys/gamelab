import { expect, test } from 'playwright/test'

test('two browsers host and join over PeerJS', async ({ browser }) => {
  const hostCtx = await browser.newContext()
  const guestCtx = await browser.newContext()
  const host = await hostCtx.newPage()
  const guest = await guestCtx.newPage()
  const errors: string[] = []
  for (const page of [host, guest]) {
    page.on('pageerror', (e) => errors.push(String(e)))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  }
  await host.goto('/games/monster-mash/')
  await expect(host.getByRole('heading', { name: 'Your hunter' })).toBeVisible({ timeout: 20_000 })
  const link = await host.getByLabel('Invite link').inputValue()
  expect(link).toMatch(/#[a-z2-9]{10}$/)
  await guest.goto(link)
  await expect(guest.getByText('2 of 4 hunters here')).toBeVisible({ timeout: 30_000 })
  await expect(host.getByText('2 of 4 hunters here')).toBeVisible()
  await host.getByRole('button', { name: 'Start hunt' }).click()
  await expect(guest.locator('.slots')).toBeVisible({ timeout: 10_000 })
  expect(errors).toEqual([])
  await hostCtx.close()
  await guestCtx.close()
})
