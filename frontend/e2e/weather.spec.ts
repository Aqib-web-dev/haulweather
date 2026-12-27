import { expect, type Page } from '@playwright/test'
import { madeUpRoutesReply, madeUpWeatherReply } from '../src/api/madeUpReplies'
import { overflowPx, planTrip, test } from './madeUpServices'

const planned = (wait_seconds: number) => ({ status: 'waiting', wait_seconds, was_refused: false })

// Answers with each of these in turn, then with the finished weather. Gives the requests so far.
async function openTrip(page: Page, replies: object[]) {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST') requests.push(new URL(request.url()).pathname)
  })
  await page.route('**/api/routes', (route) => route.fulfill({ json: madeUpRoutesReply(3) }))
  await page.route('**/api/weather', (route) => {
    const { routes } = route.request().postDataJSON()
    return route.fulfill({ json: replies.shift() ?? madeUpWeatherReply(routes) })
  })
  await page.goto('/')
  await planTrip(page)
  return requests
}

// The one that is seen, not the one for screen readers.
const countdown = (page: Page) =>
  page.locator('[aria-hidden="true"]', { hasText: 'Getting the rest of the weather in' })
const plan = (page: Page) => page.getByRole('button', { name: 'Plan', exact: true })

test('counts down to the rest of the weather, then carries on by itself', async ({ page }) => {
  const requests = await openTrip(page, [planned(6)])
  await expect(page.getByText('Checking the weather')).toBeVisible()
  await expect(countdown(page)).toHaveText(/^Getting the rest of the weather in [56] seconds$/)
  await expect(page.getByRole('radio')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Planning…' })).toBeDisabled()
  expect(await overflowPx(page)).toBe(0)

  await expect(countdown(page)).toHaveText('Getting the rest of the weather in 3 seconds')
  expect(requests).toEqual(['/api/routes', '/api/weather'])

  await expect(plan(page)).toBeEnabled({ timeout: 10_000 })
  await expect(countdown(page)).toHaveCount(0)
  await expect
    .poll(() => requests)
    .toEqual(['/api/routes', '/api/weather', '/api/weather', '/api/heatmap'])
})

test('fits the countdown on a 320 px phone with text twice as large', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openTrip(page, [planned(60)])
  await expect(countdown(page)).toBeVisible()

  await page.addStyleTag({ content: 'html { font-size: 200% }' })

  expect(await overflowPx(page)).toBe(0)
})

// As when a phone stops the page while the driver uses another app.
test('is right again after the page was stopped for a while', async ({ page }) => {
  await page.clock.install()
  const requests = await openTrip(page, [planned(60), planned(60)])
  await expect(countdown(page)).toHaveText(/ in (60|59|58) seconds$/)

  await page.clock.fastForward(30_000)
  await expect(countdown(page)).toHaveText(/ in 2\d seconds$/)
  expect(requests).toEqual(['/api/routes', '/api/weather'])

  // The wait ended meanwhile, so it asks at once.
  await page.clock.fastForward(300_000)
  await expect(countdown(page)).toHaveText(/ in (60|59|58) seconds$/)
  expect(requests).toEqual(['/api/routes', '/api/weather', '/api/weather'])
})

test('keeps the routes when the weather is busy, and Retry asks only for the weather', async ({
  page,
}) => {
  const requests = await openTrip(page, [
    {
      status: 'busy',
      message: 'The weather service is busy',
      retry_text: 'Try again in about 40 minutes',
    },
  ])
  await expect(page.getByRole('alert')).toContainText(
    'The weather service is busy. Try again in about 40 minutes',
  )
  await expect(page.getByRole('radio')).toHaveCount(3)
  expect(await overflowPx(page)).toBe(0)

  await page.getByRole('button', { name: 'Retry' }).click()

  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(plan(page)).toBeEnabled()
  await expect
    .poll(() => requests)
    .toEqual(['/api/routes', '/api/weather', '/api/weather', '/api/heatmap'])
})

for (const width of [375, 1280]) {
  for (const retry_text of [null, 'Try again in about 40 minutes']) {
    const name = `a second tap where Retry was keeps the routes at ${width} px`
    test(`${name}, ${retry_text ? 'long' : 'short'} message`, async ({ page }) => {
      await page.setViewportSize({ width, height: 812 })
      const busy = { status: 'busy', message: 'The weather service is busy', retry_text }
      const requests = await openTrip(page, [busy, planned(60)])
      const retry = page.getByRole('button', { name: 'Retry' })
      await retry.scrollIntoViewIfNeeded()
      const retryBox = (await retry.boundingBox())!
      const spot = [retryBox.x + retryBox.width / 2, retryBox.y + retryBox.height / 2] as const

      await page.mouse.click(...spot)
      await page.waitForTimeout(100)
      await page.mouse.click(...spot)

      await expect(countdown(page)).toBeVisible()
      await expect(page.getByRole('radio')).toHaveCount(3)
      expect(requests).toEqual(['/api/routes', '/api/weather', '/api/weather'])
      const cancelBox = (await page.getByRole('button', { name: 'Cancel' }).boundingBox())!
      expect(cancelBox.x + cancelBox.width).toBeLessThan(retryBox.x)
    })
  }
}

test('Cancel stops the wait for the weather', async ({ page }) => {
  const requests = await openTrip(page, [planned(5)])
  await expect(countdown(page)).toBeVisible()

  await page.getByRole('button', { name: 'Cancel' }).click()

  await expect(countdown(page)).toHaveCount(0)
  await expect(plan(page)).toBeEnabled()
  await page.waitForTimeout(6_000)
  expect(requests).toEqual(['/api/routes', '/api/weather'])
})
