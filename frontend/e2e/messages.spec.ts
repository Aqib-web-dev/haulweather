import { expect, type Locator, type Page } from '@playwright/test'
import {
  madeUpBackupsReply,
  madeUpMissingReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
} from '../src/api/madeUpReplies'
import type { LongitudeLatitude } from '../src/api/tripApi'
import { failing, overflowPx, planTrip, takePicture, test } from './madeUpServices'
import { levelPixels, map, waitForMap } from './mapPicture'

// Every message and loading state of sections 11 and 12 of the design spec, in its words.

const mapArea = (page: Page) => page.getByRole('region', { name: 'Map', exact: true })
const from = (page: Page) => page.getByRole('combobox', { name: 'From' })
const plan = (page: Page) => page.getByRole('button', { name: 'Plan', exact: true })
const retry = (page: Page) => page.getByRole('button', { name: 'Retry' })
const slider = (page: Page) => page.getByRole('slider', { name: 'Forecast time' })
// Not the countdown that is only seen. Another one is there for screen readers.
const text = (page: Page, words: string) =>
  page.getByText(words, { exact: true }).and(page.locator(':not([aria-hidden])'))

type Reply = { status?: number; json: object }

// Answers with each of these in turn, and then with the last one again.
async function answer(page: Page, address: string, replies: Reply[]) {
  await page.route(address, (route) =>
    route.fulfill(replies.length > 1 ? replies.shift()! : replies[0]),
  )
}

// Holds every request to an address until the function it gives is called.
async function hold(page: Page, address: string, reply: Reply) {
  let send = () => {}
  const isWanted = new Promise<void>((resolve) => (send = resolve))
  await page.route(address, async (route) => {
    await isWanted
    // A dropped request can't be answered.
    await route.fulfill(reply).catch(() => {})
  })
  return send
}

const goodRoutes = { json: madeUpRoutesReply(3) }

// Gives the requests to our back end so far, and those for the background's style.
async function openPage(page: Page) {
  const requests: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/api/') || pathname.startsWith('/styles/')) requests.push(pathname)
  })
  await page.goto('/')
  return requests
}

async function openTrip(page: Page) {
  const requests = await openPage(page)
  await planTrip(page)
  return requests
}

async function expectFormKept(page: Page) {
  await expect(from(page)).toHaveValue('Dallas, TX')
  await expect(page.getByRole('combobox', { name: 'To' })).toHaveValue('Chicago, IL')
  await expect(page.getByLabel('Departure')).toHaveValue('2026-12-28T14:20')
  await expect(page.getByRole('textbox', { name: 'Load' })).toHaveValue('42000')
}

// The parts around the words that a screen reader reads out by itself. Two would read them twice.
const readOutBy = (words: Locator) =>
  words.evaluate((element) => {
    const found: string[] = []
    for (let part: Element | null = element; part; part = part.parentElement) {
      const role = part.getAttribute('role')
      if (role === 'alert' || role === 'status') found.push(role)
      else if (part.getAttribute('aria-live') === 'polite') found.push('polite')
    }
    return found
  })

// The words show in full, and are read out once. There is a Retry only if asking again can help.
async function expectMessage(
  page: Page,
  words: string,
  { role, canRetry, picture }: { role: string; canRetry: boolean; picture: string },
) {
  const message = text(page, words)
  await expect(message).toBeVisible()
  expect(await readOutBy(message)).toEqual([role])
  await expect(retry(page)).toHaveCount(canRetry ? 1 : 0)
  expect(await overflowPx(page)).toBe(0)
  await message.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  await takePicture(page, picture)
}

test('a place that is not found', async ({ page }) => {
  await openPage(page)
  await page.getByRole('textbox', { name: 'Load' }).fill('42000')
  await from(page).fill('qzxvkj wqpz')
  await expectMessage(page, "No match for 'qzxvkj wqpz'", {
    role: 'status',
    canRetry: false,
    picture: '01-place-not-found',
  })

  await from(page).fill('dall')
  await page.getByRole('option', { name: 'Dallas, TX' }).click()
  await expect(from(page)).toHaveValue('Dallas, TX')
  await expect(page.getByRole('textbox', { name: 'Load' })).toHaveValue('42000')
})

test('a time that the clocks skip', async ({ page }) => {
  const words = "2:30 AM doesn't exist on March 14, because the clocks go forward"
  const refusal = { code: 'invalid', message: words, field: 'departure_local' }
  await answer(page, '**/api/routes', [{ status: 400, json: refusal }, goodRoutes])
  await openTrip(page)
  await expectMessage(page, words, { role: 'alert', canRetry: false, picture: '02-skipped-time' })
  await expectFormKept(page)
  await expect(page.getByLabel('Departure')).toHaveAccessibleDescription(new RegExp(words))

  await page.getByLabel('Departure').fill('2026-12-28T15:20')
  await expect(text(page, words)).toHaveCount(0)
  await plan(page).click()
  await expect(page.getByRole('radio')).toHaveCount(3)
})

test('the place search is down', async ({ page }) => {
  const words = "Can't search places right now"
  const places = [{ label: 'Dallas, TX', latitude: 32.77, longitude: -96.79, state_code: 'TX' }]
  await answer(page, '**/api/places?*', [
    { status: 502, json: { code: 'places_failed', message: words } },
    { json: { places } },
  ])
  const requests = await openPage(page)
  await page.getByRole('textbox', { name: 'Load' }).fill('42000')
  await from(page).fill('dall')
  await expectMessage(page, words, { role: 'alert', canRetry: true, picture: '03-places-down' })

  await retry(page).click()
  await expect(page.getByRole('option', { name: 'Dallas, TX' })).toBeVisible()
  await expect(text(page, words)).toHaveCount(0)
  expect(requests).toEqual(['/api/places', '/api/places'])
  await expect(page.getByRole('textbox', { name: 'Load' })).toHaveValue('42000')
})

for (const { what, status, words, picture } of [
  {
    what: 'no truck route',
    status: 422,
    words: 'No truck route between these places',
    picture: '04-no-truck-route',
  },
  {
    what: 'every route leaves the US',
    status: 422,
    words: 'No truck route that stays in the US',
    picture: '05-leaves-the-us',
  },
  {
    what: 'the daily limit',
    status: 429,
    words: "You've reached today's limit. Try again in about 3 hours.",
    picture: '06-daily-limit',
  },
]) {
  test(`${what} has no Retry`, async ({ page }) => {
    await answer(page, '**/api/routes', [{ status, json: { code: 'refused', message: words } }])
    await openTrip(page)
    await expectMessage(page, words, { role: 'alert', canRetry: false, picture })
    await expectFormKept(page)
    await expect(plan(page)).toBeEnabled()
  })
}

for (const { what, reply, words, picture } of [
  {
    // The back end gives up after 60 seconds with the same reply.
    what: 'routing is down',
    reply: { status: 502, json: { code: 'routes_failed', message: "Couldn't get routes" } },
    words: "Couldn't get routes",
    picture: '07-routing-down',
  },
  {
    what: 'something unexpected',
    reply: {
      status: 500,
      json: { code: 'server_error', message: 'Something went wrong on our side' },
    },
    words: 'Something went wrong on our side',
    picture: '16-unexpected',
  },
]) {
  test(`${what}, and Retry asks for the routes again`, async ({ page }) => {
    await answer(page, '**/api/routes', [reply, goodRoutes])
    const requests = await openTrip(page)
    await expectMessage(page, words, { role: 'alert', canRetry: true, picture })
    await expectFormKept(page)

    requests.length = 0
    await retry(page).click()
    await expect(page.getByRole('radio')).toHaveCount(3)
    await expect(text(page, words)).toHaveCount(0)
    await expect(slider(page)).toBeEnabled()
    expect(requests.filter((path) => path.startsWith('/api/'))).toEqual([
      '/api/routes',
      '/api/weather',
      '/api/heatmap',
    ])
    await expectFormKept(page)
  })
}

for (const count of [1, 2] as const) {
  test(`only ${count} of 3 routes`, async ({ page }) => {
    await answer(page, '**/api/routes', [{ json: madeUpRoutesReply(count) }])
    await answer(page, '**/api/routes/backups', [{ json: madeUpBackupsReply(count, count) }])
    await openTrip(page)
    const found = `Only ${count} distinct route${count === 1 ? '' : 's'} found.`
    await expectMessage(
      page,
      `${found} Other truck routes were too similar, much longer or left the US.`,
      { role: 'status', canRetry: false, picture: `08-only-${count}-found` },
    )
    await expect(page.getByRole('radio')).toHaveCount(count)
    await expect(slider(page)).toBeEnabled()
  })
}

// form.spec.ts checks the rest of this one.
test('the search for another route failed', async ({ page }) => {
  await answer(page, '**/api/routes', [{ json: madeUpRoutesReply(2) }])
  await answer(page, '**/api/routes/backups', [{ status: 502, json: {} }])
  await openTrip(page)
  await expectMessage(page, "Couldn't look for another route. Showing the 2 we found.", {
    role: 'status',
    canRetry: false,
    picture: '08-backups-failed',
  })
})

test('some of the weather is missing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await answer(page, '**/api/routes', [goodRoutes])
  await answer(page, '**/api/weather', [{ json: madeUpRecommendedReply() }])
  await hold(page, '**/api/heatmap', { json: {} }) // so the circles show the arrival
  await openTrip(page)
  await expectMessage(page, 'Weather is missing for 50 miles of this route', {
    role: 'polite',
    canRetry: false,
    picture: '09-some-weather-missing',
  })
  const summary = page.getByRole('radiogroup').getByText('Weather missing for 50 of 983 miles')
  await expect(summary).toBeVisible()
  // The one checkpoint without weather.
  const { longitude, latitude } = goodRoutes.json.routes[1].checkpoints[5]
  const place: LongitudeLatitude = [longitude, latitude]
  await expect.poll(async () => (await levelPixels(page, [place], 0))[0]).toEqual({ unknown: 1 })
  await map(page).scrollIntoViewIfNeeded()
  await takePicture(page, '09-some-weather-missing-map')
  await summary.scrollIntoViewIfNeeded()
  await takePicture(page, '09-some-weather-missing-summary')
})

// recommendation.spec.ts checks the rest of this one.
test('all of the weather is missing', async ({ page }) => {
  await answer(page, '**/api/routes', [goodRoutes])
  await answer(page, '**/api/weather', [{ json: madeUpMissingReply() }])
  await openTrip(page)
  await expectMessage(page, "The forecast doesn't reach the end of this trip. Try leaving earlier.", {
    role: 'polite',
    canRetry: false,
    picture: '10-all-weather-missing',
  })
  const marks = page.getByRole('radiogroup').getByText('Not enough weather data', { exact: true })
  await expect(marks).toHaveCount(3)
  await marks.first().scrollIntoViewIfNeeded()
  await takePicture(page, '10-all-weather-missing-summaries')
})

const BUSY = 'The weather service is busy'

test('the weather is still refused after 3 waits', async ({ page }) => {
  await page.clock.install()
  const refused = { json: { status: 'waiting', wait_seconds: 60, was_refused: true } }
  await answer(page, '**/api/routes', [goodRoutes])
  await answer(page, '**/api/weather', [refused])
  const requests = await openTrip(page)
  const askedForWeather = () => requests.filter((path) => path === '/api/weather').length
  for (let waits = 1; waits <= 3; waits += 1) {
    await expect.poll(askedForWeather).toBe(waits)
    await expect(page.locator('[aria-hidden="true"]', { hasText: /in (60|59|58) sec/ })).toBeVisible()
    await page.clock.fastForward(60_000)
  }
  await expectMessage(page, BUSY, { role: 'alert', canRetry: true, picture: '11-busy-after-3-waits' })
  await expect(page.getByRole('radio')).toHaveCount(3)
  await expect(page.getByRole('heading', { name: /recommended/ })).toHaveCount(0)
  expect(askedForWeather()).toBe(4)
})

// weather.spec.ts and heatmap.spec.ts check the rest of these two.
for (const { what, address, reply, words, picture } of [
  {
    what: 'the weather is used up',
    address: '**/api/weather',
    reply: { json: { status: 'busy', message: BUSY, retry_text: 'Try again in about 3 hours' } },
    words: `${BUSY}. Try again in about 3 hours`,
    picture: '11-busy-until-later',
  },
  {
    what: 'the heatmap failed',
    address: '**/api/heatmap',
    reply: { status: 502, json: {} },
    words: "Couldn't load the heatmap",
    picture: '12-heatmap-failed',
  },
]) {
  test(what, async ({ page }) => {
    await answer(page, '**/api/routes', [goodRoutes])
    await answer(page, address, [reply])
    await openTrip(page)
    await waitForMap(page)
    await expectMessage(page, words, { role: 'alert', canRetry: true, picture })
  })
}

test('a search too old for its weather has no Retry', async ({ page }) => {
  const words = 'Plan the trip again to see the weather'
  await answer(page, '**/api/routes', [goodRoutes])
  await answer(page, '**/api/weather', [{ status: 400, json: { code: 'invalid', message: words } }])
  await openTrip(page)
  await expectMessage(page, words, { role: 'alert', canRetry: false, picture: '11-search-too-old' })
  await expect(page.getByRole('radio')).toHaveCount(3)
})

// map.spec.ts checks the rest of the next two.
test('the map background failed', async ({ page, background }) => {
  const goodStyle = background.style
  background.style = failing
  await answer(page, '**/api/routes', [goodRoutes])
  const requests = await openTrip(page)
  await expect(slider(page)).toBeEnabled()
  await waitForMap(page)
  await expectMessage(page, 'Map background failed', {
    role: 'alert',
    canRetry: true,
    picture: '13-background-failed',
  })
  requests.length = 0
  background.style = goodStyle
  await retry(page).click()
  await expect(text(page, 'Map background failed')).toHaveCount(0)
  expect(requests).toEqual(['/styles/positron'])
})

test('the browser cannot draw the map', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null
  })
  await answer(page, '**/api/routes', [goodRoutes])
  await openTrip(page)
  await expectMessage(
    page,
    "Your browser can't draw the map. The routes are still listed on this page.",
    { role: 'alert', canRetry: false, picture: '14-no-webgl2' },
  )
})

test('no internet, and Retry works once it is back', async ({ page, context }) => {
  let isOffline = true
  await page.route('**/api/routes', (route) =>
    isOffline ? route.abort('internetdisconnected') : route.fulfill(goodRoutes),
  )
  await openPage(page)
  await context.setOffline(true)
  // The place lookups are still answered here, as Playwright answers before the network.
  await planTrip(page)
  await expectMessage(page, "You're offline", {
    role: 'alert',
    canRetry: true,
    picture: '15-offline',
  })
  await expectFormKept(page)

  isOffline = false
  await context.setOffline(false)
  await retry(page).click()
  await expect(page.getByRole('radio')).toHaveCount(3)
  await expect(text(page, "You're offline")).toHaveCount(0)
})

test('each step of a search says so', async ({ page }) => {
  await page.clock.install()
  const sendPlaces = await hold(page, '**/api/places?text=dallas', { json: { places: [] } })
  await openPage(page)
  await expect(text(page, 'Enter a trip to see its routes here.')).toBeVisible()
  await takePicture(page, '20-before-a-search')

  await from(page).fill('dallas')
  await expectMessage(page, 'Searching…', {
    role: 'status',
    canRetry: false,
    picture: '21-searching',
  })
  sendPlaces()
  await expect(text(page, "No match for 'dallas'")).toBeVisible()

  const sendRoutes = await hold(page, '**/api/routes', { json: madeUpRoutesReply(2) })
  const sendBackups = await hold(page, '**/api/routes/backups', { json: madeUpBackupsReply(2, 3) })
  const sendWeather = await hold(page, '**/api/weather', { json: madeUpRecommendedReply() })
  const wait = { status: 'waiting', wait_seconds: 40, was_refused: false }
  await answer(page, '**/api/heatmap', [{ json: { ...wait, wait_seconds: 1 } }, { json: wait }])
  await planTrip(page)

  const step = { role: 'status', canRetry: false }
  await expectMessage(page, 'Finding truck routes', { ...step, picture: '22-finding-routes' })
  await expect(page.getByRole('button', { name: 'Planning…' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
  const long = 'Long trips can take 30 seconds or more'
  await expect(text(page, long)).toHaveCount(0)
  await page.clock.fastForward(10_000)
  await expectMessage(page, long, { ...step, picture: '23-long-trip' })

  sendRoutes()
  await expectMessage(page, 'Looking for another route', {
    ...step,
    picture: '24-looking-for-another',
  })
  await expect(page.getByRole('radiogroup').getByText('Checking weather')).toHaveCount(2)

  sendBackups()
  await expectMessage(page, 'Checking the weather', { ...step, picture: '25-checking-weather' })
  const checking = page.getByRole('radiogroup').getByText('Checking weather')
  await expect(checking).toHaveCount(3)
  await expect(page.getByRole('heading', { name: /recommended/ })).toHaveCount(0)
  await expect(slider(page)).toBeDisabled()
  await map(page).scrollIntoViewIfNeeded()
  await takePicture(page, '25-checking-weather-grey-map')
  await checking.first().scrollIntoViewIfNeeded()
  await takePicture(page, '25-checking-weather-summaries')

  sendWeather()
  await expectMessage(page, 'Loading the heatmap…', {
    role: 'polite',
    canRetry: false,
    picture: '27-loading-heatmap',
  })
  await expect(slider(page)).toBeDisabled()
  await expect(plan(page)).toBeEnabled()
  await page.clock.fastForward(1_000)
  await expectMessage(page, 'Getting the rest of the heatmap in 40 seconds', {
    role: 'polite',
    canRetry: false,
    picture: '28-waiting-for-heatmap',
  })
})

// weather.spec.ts checks the rest of this one.
test('the countdown to the rest of the weather', async ({ page }) => {
  await answer(page, '**/api/routes', [goodRoutes])
  await answer(page, '**/api/weather', [
    { json: { status: 'waiting', wait_seconds: 40, was_refused: false } },
  ])
  await openTrip(page)
  // The one that is read out. The one that is seen counts down.
  await expectMessage(page, 'Getting the rest of the weather in 40 seconds', {
    role: 'status',
    canRetry: false,
    picture: '26-waiting-for-weather',
  })
})

// map.spec.ts checks the rest of this one.
test('the map is loading', async ({ page }) => {
  await hold(page, '**/assets/TripMap*.js', { json: {} })
  await answer(page, '**/api/routes', [goodRoutes])
  await openTrip(page)
  await expectMessage(page, 'Loading the map…', {
    role: 'status',
    canRetry: false,
    picture: '29-loading-map',
  })
})

test('a new search clears the old results', async ({ page }) => {
  await answer(page, '**/api/routes', [goodRoutes])
  await openTrip(page)
  await expect(slider(page)).toBeEnabled()

  await hold(page, '**/api/routes', goodRoutes)
  await plan(page).click()

  await expect(text(page, 'Finding truck routes')).toBeVisible()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /route/ })).toHaveCount(0)
  await expect(map(page)).toHaveCount(0)
  await expect(mapArea(page)).toHaveText('')
})
