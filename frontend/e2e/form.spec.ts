import { expect, type Page } from '@playwright/test'
import { madeUpRoutesReply } from '../src/api/madeUpReplies'
import { overflowPx, planTrip, test } from './madeUpServices'

test.beforeEach(({ page }) => page.goto('/'))

const boxes = (page: Page) => [
  page.getByRole('combobox', { name: 'From' }),
  page.getByRole('combobox', { name: 'To' }),
  page.getByLabel('Departure'),
  page.getByRole('textbox', { name: 'Load' }),
  page.getByRole('combobox', { name: 'Checkpoints every' }),
  page.getByRole('button', { name: 'Plan' }),
  page.getByText('Enter a trip to see its routes here.'),
]

for (const width of [375, 1280]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 812 } })

    test('shows every box, with and without errors, and no sideways scrolling', async ({
      page,
    }) => {
      for (const box of boxes(page)) await expect(box).toBeInViewport({ ratio: 1 })
      expect(await overflowPx(page)).toBe(0)

      await page.getByRole('button', { name: 'Plan' }).click()

      await expect(page.getByRole('alert')).toHaveCount(4)
      for (const box of boxes(page)) await expect(box).toBeVisible()
      expect(await overflowPx(page)).toBe(0)
    })
  })
}

test('asks for a pick when Enter is pressed on typed text', async ({ page }) => {
  const from = page.getByRole('combobox', { name: 'From' })
  await from.fill('dall')
  await expect(page.getByRole('option', { name: 'Dallas, TX' })).toBeVisible()

  await from.press('Enter')

  await expect(from).toHaveAccessibleDescription('Pick a starting place from the list')
})

// A date typed only in part is what the browser would stop with its own popup.
test('shows its own message, not the browser\'s, for a half-typed departure', async ({ page }) => {
  await page.getByLabel('Departure').press('1')

  await page.getByRole('button', { name: 'Plan' }).click()

  await expect(page.getByLabel('Departure')).toHaveAccessibleDescription(
    /^Enter the departure date and time/,
  )
})

test('writes buttons as typed, tall enough for a thumb', async ({ page }) => {
  await page.route('**/api/places?*', (route) => route.fulfill({ status: 502, json: {} }))
  await page.getByRole('combobox', { name: 'From' }).fill('dall')

  for (const name of ['Plan', 'Retry']) {
    const button = page.getByRole('button', { name })
    await expect(button).toHaveCSS('text-transform', 'none')
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
})

test('runs one search at a time, and Cancel stops it and keeps the text', async ({ page }) => {
  let requests = 0
  await page.route('**/api/routes', () => {
    requests += 1 // never answered
  })
  await planTrip(page)
  await expect(page.getByRole('button', { name: 'Planning…' })).toBeDisabled()
  await expect(page.getByText('Finding truck routes')).toBeVisible()
  const cancel = page.getByRole('button', { name: 'Cancel' })
  expect((await cancel.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  expect(await overflowPx(page)).toBe(0)

  await page.getByRole('textbox', { name: 'Load' }).press('Enter')
  expect(requests).toBe(1)

  const aborted = page.waitForEvent('requestfailed')
  await cancel.click()
  expect((await aborted).url()).toContain('/api/routes')
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toBeEnabled()
  await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue('Dallas, TX')
  await expect(page.getByRole('textbox', { name: 'Load' })).toHaveValue('42000')
})

test('starts no other search on Enter while it looks for another route', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') requests.push(new URL(request.url()).pathname)
  })
  await page.route('**/api/routes', (route) => route.fulfill({ json: madeUpRoutesReply(2) }))
  await page.route('**/api/routes/backups', () => {}) // never answered
  await planTrip(page)
  await expect(page.getByText('Looking for another route')).toBeVisible()

  await page.getByRole('textbox', { name: 'Load' }).press('Enter')

  await expect(page.getByText('Looking for another route')).toBeVisible()
  expect(requests).toEqual(['/api/routes', '/api/routes/backups'])
  await expect(page.getByRole('button', { name: 'Planning…' })).toBeDisabled()
})

test('keeps the first routes when the backups fail, and says so', async ({ page }) => {
  await page.route('**/api/routes', (route) => route.fulfill({ json: madeUpRoutesReply(2) }))
  await page.route('**/api/routes/backups', (route) => route.fulfill({ status: 502, json: {} }))
  await planTrip(page)

  await expect(
    page.getByText("Couldn't look for another route. Showing the 2 we found."),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toBeEnabled()
  expect(await overflowPx(page)).toBe(0)
})

test('writes the map area text in the quieter colour', async ({ page }) => {
  await expect(page.getByText('Enter a trip to see its routes here.')).toHaveCSS(
    'color',
    'rgba(0, 0, 0, 0.6)',
  )
})

test('fits a 320 px phone with text twice as large', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.addStyleTag({ content: 'html { font-size: 200% }' })
  await expect(page.getByRole('heading', { level: 1, name: 'haulweather' })).toBeVisible()
  expect(await overflowPx(page)).toBe(0)

  await page.getByRole('button', { name: 'Plan' }).click()

  await expect(page.getByRole('alert')).toHaveCount(4)
  expect(await overflowPx(page)).toBe(0)
})

test('fills the form in again after a refresh', async ({ page }) => {
  await page.route('**/api/routes', () => {}) // never answered
  await planTrip(page)
  const departure = await page.getByLabel('Departure').inputValue()
  const load = await page.getByRole('textbox', { name: 'Load' }).inputValue()
  expect(departure).not.toBe('')

  await page.reload()

  await expect(page.getByRole('combobox', { name: 'From' })).toHaveValue('Dallas, TX')
  await expect(page.getByRole('combobox', { name: 'To' })).toHaveValue('Chicago, IL')
  await expect(page.getByLabel('Departure')).toHaveValue(departure)
  await expect(page.getByRole('textbox', { name: 'Load' })).toHaveValue(load)
  await expect(page.getByRole('listbox')).toHaveCount(0)
})
