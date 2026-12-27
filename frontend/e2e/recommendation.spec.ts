import { expect, type Locator, type Page } from '@playwright/test'
import {
  madeUpMissingReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpWeatherReply,
} from '../src/api/madeUpReplies'
import type { LongitudeLatitude, RoutesReply, Weather } from '../src/api/tripApi'
import { overflowPx, planTrip, test } from './madeUpServices'
import {
  expectView,
  firstView,
  loseAndRestoreGraphics,
  map,
  ON_ROUTES,
  pixelOf,
  tap,
} from './mapPicture'

const reply = madeUpRoutesReply(3)
const recommended = madeUpRecommendedReply()
const noneSafe = madeUpWeatherReply(reply.routes)
const TAGGED = recommended.recommendation.tag_checkpoint_index!

const placeOf = (route: number, index: number): LongitudeLatitude => {
  const { longitude, latitude } = reply.routes[route - 1].checkpoints[index]
  return [longitude, latitude]
}
const mapArea = (page: Page) => page.getByRole('region', { name: 'Map', exact: true })
const mapSummary = (page: Page) => mapArea(page).getByRole('group', { name: /^Summary of / })
const checkpointCard = (page: Page) =>
  mapArea(page).getByRole('group', { name: /^Route \d, Mile / })
const tag = (page: Page) =>
  page.locator('.maplibregl-marker', { hasText: 'Recommended' })
const legend = (page: Page) => page.getByRole('group', { name: 'Risk levels' })
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const routeNames = (page: Page) =>
  page.getByRole('radiogroup').getByText(/^Route \d$/).allInnerTexts()
const headline = (page: Page, { recommendation }: Weather) =>
  page.getByRole('heading', { name: recommendation.headline, exact: true })

// Gives a function that sends the weather. Until then it is being checked.
async function openTrip(page: Page, weather: Weather, routesReply: RoutesReply = reply) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  let sendWeather = () => {}
  const isWanted = new Promise<void>((resolve) => (sendWeather = resolve))
  await page.route('**/api/routes', (route) => route.fulfill({ json: routesReply }))
  await page.route('**/api/weather', async (route) => {
    await isWanted
    await route.fulfill({ json: weather })
  })
  await page.goto('/')
  await planTrip(page)
  await expect(page.getByRole('radio')).toHaveCount(3)
  return async () => {
    sendWeather()
    await expect(headline(page, weather)).toBeVisible()
  }
}

async function openScoredTrip(page: Page, weather: Weather, routesReply?: RoutesReply) {
  const sendWeather = await openTrip(page, weather, routesReply)
  await sendWeather()
  await expectView(page, { drawn: firstView.drawn })
}

type Box = { x: number; y: number; width: number; height: number }
const box = async (part: Locator): Promise<Box> => (await part.boundingBox())!
const isOver = (one: Box, other: Box) =>
  one.x < other.x + other.width &&
  one.x + one.width > other.x &&
  one.y < other.y + other.height &&
  one.y + one.height > other.y

// The longest that the back end words for a trip across the country.
const LONGEST_REASON =
  '1.5 hours longer than the fastest route, which was ruled out because weather is missing for 1,090 of its 2,790 miles and it has 112 No Travel miles'
const LONGEST_CAUSE =
  'No Travel: 50.5 mph gusts with a 42,000 lb load, 1.25 in/hr rain, 3.25 in/hr snow'
const longRoutes: RoutesReply = {
  ...reply,
  routes: reply.routes.map((route) => ({
    ...route,
    total_text: '71.4 h total',
    distance_text: '2,790 miles',
  })),
}
const longWeather: Weather = {
  ...recommended,
  runs_past_forecast_note: madeUpMissingReply().runs_past_forecast_note,
  recommendation: {
    ...recommended.recommendation,
    reasons: [LONGEST_REASON, 'Weather is missing for 1,090 miles of this route'],
  },
  routes: recommended.routes.map((route) => ({
    ...route,
    average_text:
      'Average risk 4.5 of 5, between Severe and No Travel. 1,090 unknown miles counted as Severe',
    short_average_text:
      'average risk 4.5 of 5, between Severe and No Travel. 1,090 unknown miles counted as Severe',
    checkpoints: route.checkpoints.map((checkpoint) => ({
      ...checkpoint,
      cause_text: LONGEST_CAUSE,
    })),
  })),
}

for (const size of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 375, height: 812 },
  { width: 667, height: 375 },
  { width: 900, height: 600 },
  { width: 1280, height: 800 },
]) {
  test(`nothing on the map covers anything at ${size.width} x ${size.height} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size)
    await openScoredTrip(page, longWeather, longRoutes)
    const credits = page.locator('.maplibregl-ctrl-attrib')
    await expect(credits).toContainText('OpenStreetMap')
    await expect(mapSummary(page)).toHaveText(
      `71.4 h total, 2,790 miles, ${longWeather.routes[1].short_average_text}`,
    )
    const mapBox = await box(map(page))
    const isInMap = (part: Box) =>
      part.x >= mapBox.x &&
      part.y >= mapBox.y &&
      part.x + part.width <= mapBox.x + mapBox.width &&
      part.y + part.height <= mapBox.y + mapBox.height
    const circleAt = async (place: LongitudeLatitude) => {
      const { x, y } = await pixelOf(page, place)
      return { x: mapBox.x + x - 5, y: mapBox.y + y - 5, width: 10, height: 10 }
    }
    const always = {
      summary: mapSummary(page),
      legend: legend(page),
      mapCredits: credits,
      credits: mapArea(page).getByText('©TomTom'),
    }
    async function expectApart(parts: Record<string, Box>) {
      const covered: string[] = []
      const all = Object.entries(parts)
      all.forEach(([name, part], index) => {
        for (const [otherName, other] of all.slice(index + 1)) {
          if (isOver(part, other)) covered.push(`${name} and ${otherName}`)
        }
      })
      expect(covered).toEqual([])
    }
    const boxes = Object.fromEntries(
      await Promise.all(
        Object.entries(always).map(async ([name, part]) => [name, await box(part)] as const),
      ),
    )
    const tagBox = await box(tag(page))
    await expectApart({ ...boxes, tag: tagBox, circle: await circleAt(placeOf(2, TAGGED)) })
    expect(isInMap(tagBox)).toBe(true)

    for (const index of [4, TAGGED, 12, 17]) {
      await tap(page, placeOf(2, index))
      await expect(checkpointCard(page)).toContainText(LONGEST_CAUSE)
      const cardBox = await box(checkpointCard(page))
      await expectApart({ ...boxes, card: cardBox, circle: await circleAt(placeOf(2, index)) })
      expect(isInMap(cardBox)).toBe(true)
      await checkpointCard(page).getByRole('button', { name: 'Close' }).click()
    }
    expect(await overflowPx(page)).toBe(0)
  })
}

test('says the same on the map as in the summaries, whichever route is selected', async ({
  page,
}) => {
  const sendWeather = await openTrip(page, recommended)
  await expect(mapSummary(page)).toHaveText('25 h total, 968 miles, Checking weather')
  await expect(page.getByRole('radiogroup').getByText('Checking weather')).toHaveCount(3)
  await expect(page.getByText(/recommended/i)).toHaveCount(0)

  await sendWeather()

  for (const name of ['Route 2', 'Route 1', 'Route 3']) {
    await radio(page, name).click()
    await expect(mapArea(page).getByRole('group', { name: `Summary of ${name}` })).toBeVisible()
    const [time, miles, ...risk] = (await mapSummary(page).innerText()).split(/, (?=\d|average)/)
    const full = page.locator('label', { has: radio(page, name) })
    for (const text of [time, miles]) await expect(full.getByText(text, { exact: true })).toBeVisible()
    await expect(full).toContainText(risk.join(', ').replace(/^average/, 'Average'))
  }
})

test('selects the recommended route and puts it first', async ({ page }) => {
  const sendWeather = await openTrip(page, recommended)
  await expect(radio(page, 'Route 1')).toBeChecked()

  await sendWeather()

  await expect(radio(page, 'Route 2')).toBeChecked()
  expect(await routeNames(page)).toEqual(['Route 2', 'Route 1', 'Route 3'])
  await expect(tag(page)).toHaveText('Recommended')
  await expectView(page, { ...firstView, widest: 'route-2' })
})

// The first is selected already, so tapping it changes nothing the driver can see.
for (const name of ['Route 1', 'Route 3']) {
  test(`keeps ${name}, and the keyboard's place, when chosen before the weather`, async ({
    page,
  }) => {
    const sendWeather = await openTrip(page, recommended)
    await radio(page, name).click()
    await expect(radio(page, name)).toBeFocused()

    await sendWeather()

    expect(await routeNames(page)).toEqual(['Route 2', 'Route 1', 'Route 3'])
    await expect(radio(page, name)).toBeChecked()
    await expect(radio(page, name)).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(radio(page, name === 'Route 1' ? 'Route 2' : 'Route 1')).toBeChecked()
  })
}

const tagCorner = async (page: Page) => {
  const { x, y } = await box(tag(page))
  const mapBox = await box(map(page))
  return { x: x - mapBox.x, y: y - mapBox.y }
}

test('keeps one tag in its place, whatever becomes of the map', async ({ page, background }) => {
  await openScoredTrip(page, recommended)
  const before = await tagCorner(page)
  const { x, y } = await pixelOf(page, placeOf(2, TAGGED))
  expect(Math.hypot(before.x - x, before.y - y)).toBeLessThan(120)
  const expectSameTag = async () => {
    await expect(tag(page)).toHaveCount(1)
    expect(await tagCorner(page)).toEqual(before)
  }

  await tap(page, ON_ROUTES['route-1'])
  await expect(radio(page, 'Route 1')).toBeChecked()
  await expectSameTag()

  await loseAndRestoreGraphics(page)
  await expectView(page, firstView)
  await expectSameTag()

  // The next search has its own map. Its background is refused, and then replaced.
  const goodAnswer = background.style
  background.style = (route) =>
    route.fulfill({
      json: { version: 8, sources: { openmaptiles: { type: 'odd' } }, layers: [] },
    })
  await page.reload()
  await planTrip(page)
  await expect(mapArea(page).getByRole('alert')).toContainText('Map background failed')
  await expect(tag(page)).toHaveCount(1)
  background.style = goodAnswer
  await mapArea(page).getByRole('button', { name: 'Retry' }).click()
  await expectView(page, { ...firstView, widest: 'route-2' })
  await expectSameTag()
})

test('lets taps and drags on the tag through to the map', async ({ page }) => {
  await openScoredTrip(page, recommended)
  await map(page).scrollIntoViewIfNeeded()
  const { x, y } = await pixelOf(page, placeOf(2, TAGGED))
  const mapBox = await box(map(page))
  const tagBox = await box(tag(page))
  // The spot of the tag that is nearest its checkpoint, so within a thumb's reach of the route's.
  const within = (value: number, start: number, length: number) =>
    Math.min(Math.max(value, start + 2), start + length - 2)
  const spot = [
    within(mapBox.x + x, tagBox.x, tagBox.width),
    within(mapBox.y + y, tagBox.y, tagBox.height),
  ] as const
  await page.mouse.click(...spot)
  await expect(checkpointCard(page)).toHaveAttribute('aria-label', /^Route 2, /)
  await checkpointCard(page).getByRole('button', { name: 'Close' }).click()

  await page.mouse.move(...spot)
  await page.mouse.down()
  await page.mouse.move(spot[0] + 30, spot[1] + 20, { steps: 5 })
  await page.mouse.up()
  // It moves with the map.
  await expect
    .poll(async () => {
      const moved = await box(tag(page))
      return [Math.round(moved.x - tagBox.x), Math.round(moved.y - tagBox.y)]
    })
    .toEqual([30, 20])
})

test('takes the tag and the recommendation away with a new search', async ({ page }) => {
  await openScoredTrip(page, recommended)
  await page.route('**/api/weather', () => {})
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await expect(mapSummary(page)).toContainText('Checking weather')
  await expect(tag(page)).toHaveCount(0)
  await expect(headline(page, recommended)).toHaveCount(0)
})

for (const { when, weather } of [
  { when: 'no route is safe', weather: noneSafe },
  { when: 'the weather is missing', weather: madeUpMissingReply() },
]) {
  test(`says why, with no tag and no Retry, when ${when}`, async ({ page }) => {
    await openScoredTrip(page, weather)
    for (const reason of weather.recommendation.reasons) {
      await expect(page.getByText(reason, { exact: true })).toBeVisible()
    }
    await expect(page.getByText(/leaving earlier/)).toHaveCount(weather.runs_past_forecast_note ? 1 : 0)
    await expect(tag(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0)
    await expect(mapSummary(page)).toContainText(weather.routes[0].short_average_text)
  })
}

test('is read out once, when it arrives', async ({ page }) => {
  const sendWeather = await openTrip(page, recommended)
  await page.evaluate(() => {
    const region = document.querySelector('main [aria-live="polite"][aria-atomic="true"]')!
    const texts: string[] = []
    Object.assign(window, { texts })
    new MutationObserver(() => texts.push(region.textContent!)).observe(region, {
      childList: true,
      subtree: true,
      characterData: true,
    })
  })
  await sendWeather()
  await radio(page, 'Route 3').click()
  await tap(page, placeOf(1, 8))
  await expect(checkpointCard(page)).toBeVisible()

  const texts = await page.evaluate(() => (window as unknown as { texts: string[] }).texts)
  const { headline: text, reasons } = recommended.recommendation
  expect(texts).toEqual([[text, ...reasons].join('')])
})

// On a wide screen, a map that shrinks in the middle of a drag jumps.
for (const width of [900, 1280]) {
  test(`keeps the map's size when the weather arrives at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    const sendWeather = await openTrip(page, longWeather, longRoutes)
    const before = await box(map(page))
    await sendWeather()
    await expect(mapSummary(page)).toContainText('1,090 unknown miles')
    expect(await box(map(page))).toEqual(before)
  })
}
