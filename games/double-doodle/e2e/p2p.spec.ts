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
  await host.goto('/games/double-doodle/')
  await expect(host.getByText(/of 16 players/)).toBeVisible({ timeout: 20_000 })
  const link = await host.getByLabel('Invite link').inputValue()
  expect(link).toMatch(/#[a-z2-9]{10}$/)
  await guest.goto(link)
  await expect(guest.getByText('2 of 16 players')).toBeVisible({ timeout: 30_000 })
  await expect(host.getByText('2 of 16 players')).toBeVisible()
  expect(errors).toEqual([])
  await hostCtx.close()
  await guestCtx.close()
})
