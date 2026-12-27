import { expect, test, type Page } from '@playwright/test'

// Made-up replies: nothing here reaches a real service.
const places = {
  dall: { label: 'Dallas, TX', latitude: 32.77, longitude: -96.79, state_code: 'TX' },
  chic: { label: 'Chicago, IL', latitude: 41.88, longitude: -87.63, state_code: 'IL' },
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/places?*', (route) => {
    const text = new URL(route.request().url()).searchParams.get('text') as keyof typeof places
    return route.fulfill({ json: { places: places[text] ? [places[text]] : [] } })
  })
  await page.goto('/')
})

const boxes = (page: Page) => [
  page.getByRole('combobox', { name: 'From' }),
  page.getByRole('combobox', { name: 'To' }),
  page.getByLabel('Departure'),
  page.getByRole('textbox', { name: 'Load' }),
  page.getByRole('combobox', { name: 'Checkpoints every' }),
  page.getByRole('button', { name: 'Plan' }),
  page.getByText('Enter a trip to see its routes here.'),
]

const overflowPx = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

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

  await expect(from).toHaveAccessibleDescription('Type a place and pick it from the list')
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
