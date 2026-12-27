import { expect, type Locator, type Page } from '@playwright/test'
import {
  madeUpBackupsReply,
  madeUpRoutesReply,
  madeUpWeatherReply,
} from '../src/api/madeUpReplies'
import type { LongitudeLatitude, Weather } from '../src/api/tripApi'
import { failing, overflowPx, planTrip, test } from './madeUpServices'
import {
  AWAY_FROM_ROUTES,
  expectView,
  firstView,
  levelPixels,
  map,
  pixelOf,
  tap,
  type Moved,
} from './mapPicture'

const { routes } = madeUpRoutesReply(3)
const weather = madeUpWeatherReply(routes)
// In the middle of each route, far from the others. One of each level.
const MIDDLE = [5, 6, 7, 8, 9, 10]

const placeOf = (route: number, index: number): LongitudeLatitude => {
  const { longitude, latitude } = routes[route - 1].checkpoints[index]
  return [longitude, latitude]
}
const mapArea = (page: Page) => page.getByRole('region', { name: 'Map', exact: true })
const cards = (page: Page) => mapArea(page).getByRole('group', { name: /^Route \d, Mile / })
const card = (page: Page, route: number, index: number) =>
  mapArea(page).getByRole('group', {
    name: `Route ${route}, ${routes[route - 1].checkpoints[index].mile_text}`,
    exact: true,
  })
const close = (page: Page) => cards(page).getByRole('button', { name: 'Close' })
const legend = (page: Page) => page.getByRole('group', { name: 'Risk levels' })

async function openTrip(page: Page, count: 1 | 2 | 3 = 3) {
  // The map then zooms at once, with nothing to wait for.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/api/routes', (route) => route.fulfill({ json: madeUpRoutesReply(count) }))
  await page.goto('/')
  await planTrip(page)
}

async function openScoredTrip(page: Page) {
  await openTrip(page)
  await expectView(page, firstView)
  await expect(legend(page)).toBeVisible()
}

// The selected route's line at the middle of each of its checkpoints.
const expectLineLevels = (page: Page, route: number, levels: string[]) =>
  expect
    .poll(async () => {
      const places = MIDDLE.map((index) => placeOf(route, index))
      const found = await levelPixels(page, places, 1)
      return found.map((counts) => Object.keys(counts).join())
    })
    .toEqual(levels)

const levelsOf = (route: number) =>
  MIDDLE.map((index) => weather.routes[route - 1].checkpoints[index].level)
const NO_LEVELS = MIDDLE.map(() => 'unknown')

test('colours each piece of the line and each circle with its own level', async ({ page }) => {
  await openScoredTrip(page)
  await expectLineLevels(page, 1, levelsOf(1))

  // The circles are smaller than the line until the map is zoomed in.
  await map(page).focus()
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('+')
  const [level, place] = [weather.routes[0].checkpoints[10].level, placeOf(1, 10)]
  await expect
    .poll(async () => {
      const [counts] = await levelPixels(page, [place], 14, { scale: 8 })
      // Of 841. The line alone covers about 120.
      return counts[level]
    })
    .toBeGreaterThan(300)
})

test('colours the first routes and a backup route', async ({ page }) => {
  await page.route('**/api/routes/backups', (route) =>
    route.fulfill({ json: madeUpBackupsReply(2, 3) }),
  )
  await openTrip(page, 2)
  await expectLineLevels(page, 1, levelsOf(1))
  await page.getByRole('radio', { name: 'Route 3' }).click()
  await expectLineLevels(page, 3, levelsOf(3))
})

test('keeps the colours when a refused background is replaced', async ({ page, background }) => {
  const goodAnswer = background.style
  background.style = (route) =>
    route.fulfill({
      json: { version: 8, sources: { openmaptiles: { type: 'odd' } }, layers: [] },
    })
  await openTrip(page)
  await expect(mapArea(page).getByRole('alert')).toContainText('Map background failed')
  await expectLineLevels(page, 1, levelsOf(1))

  // Refused again, with the colours already there.
  const asked = page.waitForResponse('**/styles/positron')
  await mapArea(page).getByRole('button', { name: 'Retry' }).click()
  await asked
  await expect(mapArea(page).getByRole('alert')).toContainText('Map background failed')
  await page.waitForTimeout(300)
  await expectLineLevels(page, 1, levelsOf(1))

  background.style = goodAnswer
  await mapArea(page).getByRole('button', { name: 'Retry' }).click()
  await expectView(page, firstView)
  await expectLineLevels(page, 1, levelsOf(1))
})

test('keeps the colours when the graphics are lost and come back', async ({ page }) => {
  await openScoredTrip(page)
  await expectLineLevels(page, 1, levelsOf(1))

  await map(page).evaluate(async (canvas: HTMLCanvasElement) => {
    const graphics = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    const isLost = new Promise((resolve) => canvas.addEventListener('webglcontextlost', resolve))
    graphics.loseContext()
    await isLost
    await new Promise((resolve) => setTimeout(resolve))
    graphics.restoreContext()
  })

  await expectView(page, firstView)
  await expectLineLevels(page, 1, levelsOf(1))
})

test('colours a map that loads after the weather', async ({ page }) => {
  let sendMapCode = () => {}
  const isWanted = new Promise<void>((resolve) => (sendMapCode = resolve))
  await page.route('**/assets/TripMap*.js', async (route) => {
    await isWanted
    await route.continue()
  })
  await openTrip(page)
  await expect(page.getByText(weather.routes[0].checkpoints[3].cause_text).first()).toBeVisible()

  sendMapCode()

  await expectLineLevels(page, 1, levelsOf(1))
})

test('starts a new search in grey', async ({ page }) => {
  await openScoredTrip(page)
  await expectLineLevels(page, 1, levelsOf(1))
  await tap(page, placeOf(1, 8))
  await expect(cards(page)).toHaveCount(1)
  let sendWeather = () => {}
  await page.route('**/api/weather', (route) => {
    sendWeather = () => void route.fulfill({ json: weather })
  })

  await page.getByRole('button', { name: 'Plan', exact: true }).click()

  await expect(page.getByText('Checking the weather')).toBeVisible()
  await expectView(page, firstView)
  await expectLineLevels(page, 1, NO_LEVELS)
  await expect(cards(page)).toHaveCount(0)
  await expect(legend(page)).toBeHidden()

  await tap(page, placeOf(1, 8))
  await expect(card(page, 1, 8)).toContainText('Checking weather')
  // An open card gets its weather too.
  sendWeather()
  await expect(card(page, 1, 8)).toContainText(weather.routes[0].checkpoints[8].cause_text)
  await expectLineLevels(page, 1, levelsOf(1))
})

// The whole pixels just inside and just outside a thumb's reach of the checkpoints.
async function edgeOfReach(page: Page, moved?: Moved) {
  const mapBox = (await map(page).boundingBox())!
  const centres = await Promise.all(
    routes.flatMap(({ checkpoints }) =>
      checkpoints.map(({ longitude, latitude }) => pixelOf(page, [longitude, latitude], moved)),
    ),
  )
  const { x, y } = await pixelOf(page, placeOf(1, 10), moved)
  const spots: { x: number; y: number; distance: number }[] = []
  for (let across = -24; across <= 24; across += 1) {
    for (let down = -24; down <= 24; down += 1) {
      const [pageX, pageY] = [Math.round(mapBox.x + x) + across, Math.round(mapBox.y + y) + down]
      const from = (centre: { x: number; y: number }) =>
        Math.hypot(pageX - mapBox.x - centre.x, pageY - mapBox.y - centre.y)
      spots.push({ x: pageX, y: pageY, distance: Math.min(...centres.map(from)) })
    }
  }
  const inside = spots.filter(({ distance }) => distance <= 21.95)
  const outside = spots.filter(({ distance }) => distance >= 22.05)
  return {
    inside: inside.sort((a, b) => b.distance - a.distance)[0],
    outside: outside.sort((a, b) => a.distance - b.distance)[0],
  }
}

for (const { zoom, presses } of [
  { zoom: 'the first view', presses: 0 },
  { zoom: 'a closer view', presses: 2 },
]) {
  test(`reaches 22 px and no further in ${zoom}`, async ({ page }) => {
    await openScoredTrip(page)
    await map(page).scrollIntoViewIfNeeded()
    await map(page).focus()
    for (let press = 0; press < presses; press += 1) await page.keyboard.press('+')
    const { inside, outside } = await edgeOfReach(page, { scale: 2 ** presses })
    expect(inside.distance).toBeGreaterThan(21.5)
    expect(outside.distance).toBeLessThan(22.5)

    await page.mouse.click(inside.x, inside.y)
    await expect(cards(page)).toHaveCount(1)
    await page.mouse.click(outside.x, outside.y)
    await expect(cards(page)).toHaveCount(0)
  })
}

test('opens a card with the words of the list, asks for nothing, and closes', async ({ page }) => {
  await openScoredTrip(page)
  const asked: string[] = []
  page.on('request', (request) => asked.push(request.url()))

  await tap(page, placeOf(1, 8))
  const words = await card(page, 1, 8).locator('[aria-live]').innerText()
  const [cause, arrival] = words.split('\n')
  const { cause_text } = weather.routes[0].checkpoints[8]
  expect([cause, arrival]).toEqual([cause_text, routes[0].checkpoints[8].arrival_text])
  const row = page.getByRole('main').getByRole('list').getByRole('listitem').nth(8)
  expect((await row.innerText()).split('\n')).toEqual(expect.arrayContaining([cause, arrival]))
  // The keyboard goes on from the map.
  await expect(map(page)).toBeFocused()

  await close(page).click()
  await expect(cards(page)).toHaveCount(0)
  await expect(map(page)).toBeFocused()

  await tap(page, placeOf(2, 8))
  await expect(card(page, 2, 8)).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Route 2' })).toBeChecked()
  await tap(page, AWAY_FROM_ROUTES)
  await expect(cards(page)).toHaveCount(0)
  await expect(page.getByRole('radio', { name: 'Route 2' })).toBeChecked()

  await tap(page, placeOf(2, 8))
  await page.getByRole('radio', { name: 'Route 1' }).click()
  await expect(cards(page)).toHaveCount(0)
  expect(asked.filter((address) => address.includes('/api/'))).toEqual([])
})

test('shows only the arrival when the weather failed', async ({ page }) => {
  await page.route('**/api/weather', failing)
  await openTrip(page)
  await expect(mapArea(page)).toBeVisible()
  await expectView(page, firstView)
  await expect(page.getByText('Something went wrong on our side')).toBeVisible()
  await tap(page, placeOf(1, 8))
  await expect(card(page, 1, 8).locator('[aria-live]')).toHaveText(
    routes[0].checkpoints[8].arrival_text,
  )
  await expect(page.getByText('Checking weather')).toHaveCount(0)
})

// The longest cause the back end words: every condition at the worst level, and each number with
// the extra decimals it gets beside a level's edge.
const LONGEST =
  'No Travel: 54.96 mph gusts with a 42,000 lb load, 1.001 in/hr rain, 3.001 in/hr snow'
// Without those decimals. On the smallest phone the longest one can cover its circle.
const LONG = 'No Travel: 50.5 mph gusts with a 42,000 lb load, 1.25 in/hr rain, 3.25 in/hr snow'
const longestAt = (size: { width: number }) => (size.width === 320 ? LONG : LONGEST)

async function openTripWithCause(page: Page, cause_text: string) {
  const json: Weather = {
    ...weather,
    routes: weather.routes.map((route) => ({
      ...route,
      checkpoints: route.checkpoints.map((checkpoint) => ({
        ...checkpoint,
        level: 'no_travel',
        cause_text,
      })),
    })),
  }
  await page.route('**/api/weather', (route) => route.fulfill({ json }))
  await openScoredTrip(page)
}

type Box = { x: number; y: number; width: number; height: number }
const box = async (part: Locator): Promise<Box> => (await part.boundingBox())!
const isOver = (one: Box, other: Box) =>
  one.x < other.x + other.width &&
  one.x + one.width > other.x &&
  one.y < other.y + other.height &&
  one.y + one.height > other.y

for (const size of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 375, height: 812 },
  { width: 667, height: 375 },
  { width: 812, height: 375 },
  { width: 1280, height: 800 },
]) {
  test(`covers nothing at ${size.width} x ${size.height} px`, async ({ page }) => {
    await page.setViewportSize(size)
    await openTripWithCause(page, longestAt(size))
    const attribution = page.locator('.maplibregl-ctrl-attrib')
    await expect(attribution).toContainText('OpenStreetMap')
    const others = [
      attribution,
      mapArea(page).getByText('©TomTom'),
      legend(page),
      page.getByRole('button', { name: 'Plan', exact: true }),
    ]

    const places = routes.flatMap(({ checkpoints }) =>
      checkpoints.map(({ longitude, latitude }): LongitudeLatitude => [longitude, latitude]),
    )
    let openedCount = 0
    for (const [index, place] of places.entries()) {
      const tapAt = await pixelOf(page, place)
      const credits = await box(attribution)
      const canvas = await box(map(page))
      // Off the circle's middle, as a thumb is.
      const off = index % 2 ? 9 : -9
      const [tapX, tapY] = [canvas.x + tapAt.x, canvas.y + tapAt.y + off]
      // On the smallest phone, the map's own credits take two lines and lie over the start.
      if (tapX > credits.x && tapY > credits.y) continue
      openedCount += 1
      await tap(page, place, { y: off })
      const open = cards(page)
      await expect(open).toContainText(longestAt(size))
      // The nearest can be a neighbour, or another route's, so this reads which one opened.
      const name = (await open.getAttribute('aria-label'))!
      const route = Number(name.match(/^Route (\d), /)![1])
      const opened = routes[route - 1].checkpoints.findIndex(
        ({ mile_text }) => name === `Route ${route}, ${mile_text}`,
      )
      const mapBox = await box(map(page))
      const { x, y } = await pixelOf(page, placeOf(route, opened))
      const circle = { x: mapBox.x + x - 5, y: mapBox.y + y - 5, width: 10, height: 10 }
      const cardBox = await box(open)
      const parts = [circle, ...(await Promise.all(others.map(box)))]
      const covered = parts.filter((part) => isOver(part, cardBox))
      expect(covered, name).toEqual([])
      expect(cardBox.x).toBeGreaterThanOrEqual(mapBox.x)
      expect(cardBox.y).toBeGreaterThanOrEqual(mapBox.y)
      expect(cardBox.x + cardBox.width).toBeLessThanOrEqual(mapBox.x + mapBox.width)
      expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(mapBox.y + mapBox.height)
      const button = await box(close(page))
      expect(button.height).toBeGreaterThanOrEqual(44)
      expect(button.width).toBeGreaterThanOrEqual(44)
      await close(page).click()
    }
    expect(openedCount).toBeGreaterThanOrEqual(places.length - routes.length)
    expect(await overflowPx(page)).toBe(0)
  })
}

// Where the card has the least room, whichever side of the circle it takes.
for (const size of [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 600, height: 375 },
  { width: 667, height: 375 },
  { width: 812, height: 375 },
  { width: 932, height: 430 },
]) {
  test(`leaves a circle halfway down clear at ${size.width} x ${size.height} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size)
    await openTripWithCause(page, longestAt(size))
    await map(page).scrollIntoViewIfNeeded()
    const mapBox = await box(map(page))
    let from = await pixelOf(page, placeOf(1, 8))
    for (const across of [0.25, 0.5]) {
      // Halfway between the card's highest place and its lowest.
      const to = { x: mapBox.width * across, y: (24 + mapBox.height - 46) / 2 }
      await page.mouse.move(mapBox.x + from.x, mapBox.y + from.y)
      await page.mouse.down()
      await page.mouse.move(mapBox.x + to.x, mapBox.y + to.y, { steps: 5 })
      await page.mouse.up()
      from = to

      await page.mouse.click(mapBox.x + to.x, mapBox.y + to.y)
      await expect(card(page, 1, 8)).toContainText(longestAt(size))
      const circle = { x: mapBox.x + to.x - 5, y: mapBox.y + to.y - 5, width: 10, height: 10 }
      expect(isOver(circle, await box(card(page, 1, 8)))).toBe(false)
      await close(page).click()
    }
  })
}

test.describe('with a finger', () => {
  test.use({ hasTouch: true, isMobile: true })

  test('opens and closes a card', async ({ page }) => {
    await openScoredTrip(page)
    await map(page).tap({ position: await pixelOf(page, placeOf(2, 8)) })
    await expect(card(page, 2, 8)).toBeVisible()
    await close(page).tap()
    await expect(cards(page)).toHaveCount(0)
  })
})
