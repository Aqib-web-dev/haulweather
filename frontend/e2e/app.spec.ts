import { expect, test } from '@playwright/test'

test('shows the heading on a phone without sideways scrolling', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { level: 1, name: 'haulweather' })).toBeVisible()
  const overflowPx = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflowPx).toBe(0)
})
