import { expect, type Locator, type Page } from '@playwright/test'
import {
  madeUpHeatmapReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpWeatherReply,
} from '../src/api/madeUpReplies'
import type { LongitudeLatitude, RoutesReply } from '../src/api/tripApi'
import { LEVEL_OF_DIGIT } from '../src/common/levels'
import { failing, overflowPx, planTrip, test } from './madeUpServices'
import { levelPixels, loseAndRestoreGraphics, map, tap, type Moved } from './mapPicture'

const SPACING = 0.2
const { routes, ...rest } = madeUpRoutesReply(3)
const weather = madeUpWeatherReply(routes)
const checkpoints = routes.flatMap((route) => route.checkpoints)

// Every place on the lines, close together.
const onLines = checkpoints.flatMap(({ line }) =>
  line.slice(1).flatMap(([east, north], index) => {
    const [west, south] = line[index]
    return Array.from({ length: 11 }, (_, step): LongitudeLatitude => [
      west + ((east - west) * step) / 10,
      south + ((north - south) * step) / 10,
    ])
  }),
)
const degreesToLines = ([longitude, latitude]: LongitudeLatitude) =>
  Math.min(...onLines.map(([x, y]) => Math.hypot(x - longitude, y - latitude)))

// Every point near the routes, as in a real reply. 0.4 degrees is about 25 miles.
const points: LongitudeLatitude[] = []
for (let row = 160; row <= 214; row += 1) {
  for (let column = -490; column <= -432; column += 1) {
    const point: LongitudeLatitude = [column * SPACING, row * SPACING]
    if (degreesToLines(point) <= 0.4) points.push(point)
  }
}
const reply: RoutesReply = {
  ...rest,
  routes,
  heatmap_grid: { spacing_degrees: SPACING, is_approximate: false, points },
}
const longReply = { ...reply, heatmap_grid: { ...reply.heatmap_grid, is_approximate: true } }
const heatmap = madeUpHeatmapReply({ grid_points: points, checkpoints })

const SIZES = [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 667, height: 375 },
  { width: 900, height: 600 },
  { width: 1280, height: 800 },
]
const WIDE = { width: 1280, height: 900 }
// How far the tests zoom in, so that the shapes are wider than the lines.
const ZOOMED = { scale: 4 }
const levelAt = (digits: string, hour: number) => LEVEL_OF_DIGIT[Number(digits[hour])]

// 3 squares that no line or circle touches, near the middle of the map, at 3 levels.
const squares = points
  .map((place, index) => {
    const digits = heatmap.grid.overall[index]
    return { place, digits, level: levelAt(digits, 0) }
  })
  .filter(({ place }) => degreesToLines(place) > 0.25)
  .filter(({ place: [x, y] }) => Math.abs(x + 92.2) < 1.2 && Math.abs(y - 37.5) < 1)
  .filter(({ level }, index, all) => all.findIndex((each) => each.level === level) === index)
  .slice(0, 3)
// 3 circles in the middle of route 1, a little to the north, clear of the line.
const circles = [9, 10, 11].map((index) => ({
  place: [
    checkpoints[index].longitude - 0.02,
    checkpoints[index].latitude + 0.05,
  ] as LongitudeLatitude,
  digits: heatmap.checkpoints.overall[index],
  level: levelAt(heatmap.checkpoints.overall[index], 0),
  levelOnArrival: weather.routes[0].checkpoints[index].level,
}))
const lines = [9, 10, 11].map((index) => ({
  place: [checkpoints[index].longitude, checkpoints[index].latitude] as LongitudeLatitude,
  level: weather.routes[0].checkpoints[index].level,
}))

const shapesAt = (hour: number) =>
  [...squares, ...circles].map(({ place, digits }) => ({ place, level: levelAt(digits, hour) }))

// The colour of each place is its level's.
const expectLevels = (
  page: Page,
  places: { place: LongitudeLatitude; level?: string }[],
  moved: Moved = {},
) =>
  expect
    .poll(() =>
      levelPixels(
        page,
        places.map(({ place }) => place),
        0,
        { ...ZOOMED, ...moved },
      ),
    )
    .toEqual(places.map(({ level }) => (level ? { [level]: 1 } : {})))

const mapArea = (page: Page) => page.getByRole('region', { name: 'Map', exact: true })
const loading = (page: Page) => mapArea(page).getByText('Loading the heatmap…')
const slider = (page: Page) => mapArea(page).getByRole('slider', { name: 'Forecast time' })
const alert = (page: Page) => mapArea(page).getByRole('alert')
const approximate = (page: Page) =>
  mapArea(page).getByText('The heatmap is approximate on long trips. Zoom in for more detail.')
const retry = (page: Page) => mapArea(page).getByRole('button', { name: 'Retry' })

type Answer = { json: object; status?: number }
const BUSY = { status: 'busy', message: 'The weather service is busy', retry_text: null }

// Answers the heatmap with each of these in turn, then with the finished one. A held answer waits
// for `send`.
async function openTrip(page: Page, answers: (Answer | 'held')[] = [], routesReply = reply) {
  const requests: string[] = []
  let send = () => {}
  page.on('request', (request) => {
    if (request.method() === 'POST') requests.push(new URL(request.url()).pathname)
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/api/routes', (route) => route.fulfill({ json: routesReply }))
  await page.route('**/api/heatmap', async (route) => {
    const next = answers.shift()
    if (next === 'held') await new Promise<void>((resolve) => (send = resolve))
    const answer = !next || next === 'held' ? { json: heatmap } : next
    // A dropped request can't be answered.
    await route.fulfill(answer).catch(() => {})
  })
  await page.goto('/')
  await planTrip(page)
  await expect(map(page)).toBeVisible()
  return { requests, send: () => send() }
}

async function zoomIn(page: Page) {
  await map(page).focus()
  for (let press = 0; press < 2; press += 1) await page.keyboard.press('+')
}

test('colours squares, and circles over them, as the reply says', async ({ page }) => {
  expect(new Set(squares.map(({ level }) => level)).size).toBe(3)
  await page.setViewportSize(WIDE)
  let sent: Record<string, unknown> = {}
  page.on('request', (request) => {
    if (request.url().endsWith('/api/heatmap')) sent = request.postDataJSON()
  })
  const { requests, send } = await openTrip(page, ['held'])
  await zoomIn(page)
  await expect(loading(page)).toBeVisible()
  // The search is over, and the results can be used.
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toBeEnabled()
  await expectLevels(page, [
    ...squares.map(({ place }) => ({ place })),
    ...circles.map(({ place, levelOnArrival }) => ({ place, level: levelOnArrival })),
    ...lines,
  ])
  const before = {
    map: await map(page).boundingBox(),
    results: await page.getByRole('radiogroup').innerText(),
  }

  send()

  await expect(loading(page)).toHaveCount(0)
  await expectLevels(page, [...squares, ...circles, ...lines])
  expect({
    map: await map(page).boundingBox(),
    results: await page.getByRole('radiogroup').innerText(),
  }).toEqual(before)
  expect(requests).toEqual(['/api/routes', '/api/weather', '/api/heatmap'])
  expect(sent).toEqual({
    search_hour: reply.search_hour,
    depart_at: reply.depart_at,
    load_lb: 42_000,
    grid_points: points,
    checkpoints: checkpoints.map(({ longitude, latitude }) => [longitude, latitude]),
  })
})

// From the left end, an hour at a time.
async function moveTo(page: Page, hour: number) {
  await slider(page).press('Home')
  for (let step = 0; step < hour; step += 1) await slider(page).press('ArrowRight')
}

test('the slider changes the squares and circles, and not the lines', async ({ page }) => {
  await page.setViewportSize(WIDE)
  const { requests, send } = await openTrip(page, ['held'])
  await expect(slider(page)).toBeDisabled()
  send()
  await expect(slider(page)).toBeEnabled()
  await zoomIn(page)
  requests.length = 0

  for (const [hour, dayTime] of [
    [24, 'Tue, Dec 29, 2:20 PM CST'],
    [48, 'Wed, Dec 30, 2:20 PM CST'],
    [0, 'Mon, Dec 28, 2:20 PM CST'],
  ] as const) {
    await moveTo(page, hour)
    await expect(mapArea(page).getByText(dayTime)).toBeVisible()
    await expect(mapArea(page).getByText(`${hour} h after departure`)).toBeVisible()
    await expect(slider(page)).toHaveAttribute(
      'aria-valuetext',
      `${dayTime}, ${hour} h after departure`,
    )
    await expectLevels(page, [...shapesAt(hour), ...lines])
  }
  expect(requests).toEqual([])
})

test('the slider leaves the tag, the open card and the results alone', async ({ page }) => {
  await page.setViewportSize(WIDE)
  await page.route('**/api/weather', (route) => route.fulfill({ json: madeUpRecommendedReply() }))
  await openTrip(page)
  await expect(slider(page)).toBeEnabled()
  const { longitude, latitude } = routes[1].checkpoints[9]
  await tap(page, [longitude, latitude])
  const card = mapArea(page).getByRole('group', { name: 'Route 2, Mile 450' })
  await expect(card).toBeVisible()
  const tag = page.locator('.maplibregl-marker', { hasText: 'Recommended' })
  const place = await tag.boundingBox()
  // Lists the parts of the page that change outside the slider's own.
  await slider(page).evaluate((input) => {
    const sliderArea = input.closest('.MuiSlider-root')!.parentElement!
    const changed: string[] = []
    const watcher = new MutationObserver((changes) => {
      for (const { target } of changes) {
        if (!sliderArea.contains(target)) changed.push((target as Element).outerHTML)
      }
    })
    const everything = { attributes: true, characterData: true, childList: true, subtree: true }
    watcher.observe(document.body, everything)
    Object.assign(window, { changed })
  })

  await slider(page).press('End')
  await expect(mapArea(page).getByText('48 h after departure')).toBeVisible()
  await page.waitForTimeout(300)

  expect(await page.evaluate(() => (window as unknown as { changed: string[] }).changed)).toEqual([])
  expect(await tag.boundingBox()).toEqual(place)
  await expect(card).toBeVisible()
})

test('draws the heatmap when the background is blocked', async ({ page, background }) => {
  background.style = failing
  await page.setViewportSize(WIDE)
  await openTrip(page)
  await expect(alert(page)).toContainText('Map background failed')
  await zoomIn(page)
  await expectLevels(page, [...squares, ...circles, ...lines])
})

test('keeps the colours when a refused background is replaced', async ({ page, background }) => {
  const goodAnswer = background.style
  background.style = (route) =>
    route.fulfill({
      json: { version: 8, sources: { openmaptiles: { type: 'odd' } }, layers: [] },
    })
  await page.setViewportSize(WIDE)
  await openTrip(page)
  await expect(alert(page)).toContainText('Map background failed')
  const fittedAt = (await map(page).boundingBox())!
  await zoomIn(page)
  await expectLevels(page, [...squares, ...circles, ...lines])

  // Refused again, with the colours already there.
  const asked = page.waitForResponse('**/styles/positron')
  await retry(page).click()
  await asked
  await expect(alert(page)).toContainText('Map background failed')
  await page.waitForTimeout(300)
  await expectLevels(page, [...squares, ...circles, ...lines])

  background.style = goodAnswer
  await retry(page).click()
  await expect(alert(page)).toHaveCount(0)
  // The map has grown by the message's height.
  await expectLevels(page, [...squares, ...circles, ...lines], { fittedAt })
})

test('keeps the colours when the graphics are lost and come back', async ({ page }) => {
  await page.setViewportSize(WIDE)
  await openTrip(page)
  await zoomIn(page)
  await expectLevels(page, [...squares, ...circles, ...lines])

  await loseAndRestoreGraphics(page)

  await expectLevels(page, [...squares, ...circles, ...lines])
})

test('drops the heatmap with a new search, and asks for one more', async ({ page }) => {
  await page.setViewportSize(WIDE)
  const { requests } = await openTrip(page, [{ json: heatmap }, 'held'])
  await zoomIn(page)
  await expectLevels(page, squares)

  await page.getByRole('button', { name: 'Plan', exact: true }).click()

  await expect(loading(page)).toBeVisible()
  await expect(map(page)).toBeVisible()
  await zoomIn(page)
  await expectLevels(page, [...squares.map(({ place }) => ({ place })), ...lines])
  const oneSearch = ['/api/routes', '/api/weather', '/api/heatmap']
  expect(requests).toEqual([...oneSearch, ...oneSearch])
})

test('keeps the results when it fails, and Retry asks only for the heatmap', async ({ page }) => {
  const { requests } = await openTrip(page, [{ status: 500, json: {} }])
  await expect(alert(page)).toContainText("Couldn't load the heatmap")
  await expect(loading(page)).toHaveCount(0)
  await expect(page.getByRole('radio')).toHaveCount(3)
  await expect(
    page.getByRole('heading', { name: weather.recommendation.headline }),
  ).toBeVisible()
  expect(await overflowPx(page)).toBe(0)

  await retry(page).click()

  await expect(alert(page)).toHaveCount(0)
  await expect(loading(page)).toHaveCount(0)
  expect(requests).toEqual(['/api/routes', '/api/weather', '/api/heatmap', '/api/heatmap'])
})

for (const width of [320, 375, 900, 1280]) {
  for (const retry_text of [null, 'Try again in about 40 minutes']) {
    for (const isBackgroundBlocked of [false, true]) {
      const name = `a second tap where Retry was does nothing at ${width} px`
      const message = `${retry_text ? 'long' : 'short'} message`
      test(`${name}, ${message}${isBackgroundBlocked ? ', no background' : ''}`, async ({
        page,
        context,
        background,
      }) => {
        if (isBackgroundBlocked) background.style = failing
        await page.setViewportSize({ width, height: 812 })
        const busy = { json: { ...BUSY, retry_text } }
        const { requests } = await openTrip(page, [busy, 'held'])
        await expect(alert(page)).toHaveCount(isBackgroundBlocked ? 2 : 1)
        const button = alert(page).filter({ hasText: BUSY.message }).getByRole('button')
        await button.scrollIntoViewIfNeeded()
        const { x, y, width: across, height } = (await button.boundingBox())!
        const spot = [x + across / 2, y + height / 2] as const
        const backgroundsAsked: string[] = []
        page.on('request', (request) => {
          if (request.url().includes('/styles/')) backgroundsAsked.push(request.url())
        })

        await page.mouse.click(...spot)
        await page.waitForTimeout(100)
        await page.mouse.click(...spot)

        await expect(loading(page)).toBeVisible()
        await expect(page.getByRole('radio', { name: 'Route 1' })).toBeChecked()
        expect(requests).toEqual(['/api/routes', '/api/weather', '/api/heatmap', '/api/heatmap'])
        expect(backgroundsAsked).toEqual([])
        expect(context.pages()).toHaveLength(1)
      })
    }
  }
}

for (const size of SIZES) {
  test(`says it is approximate, and moves nothing, at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size)
    const { send } = await openTrip(page, ['held'], longReply)
    await expect(loading(page)).toBeVisible()
    await expect(approximate(page)).toHaveCount(0)
    const parts = [map(page), page.getByRole('radiogroup')]
    const boxes = () => Promise.all(parts.map((part) => part.boundingBox()))
    const before = await boxes()

    send()

    await expect(approximate(page)).toBeVisible()
    expect(await boxes()).toEqual(before)
    expect(await overflowPx(page)).toBe(0)
  })
}

for (const size of SIZES) {
  test(`the slider fits, and moves nothing, at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size)
    await openTrip(page, [], longReply)
    await expect(slider(page)).toBeEnabled()
    await expect(approximate(page)).toBeVisible()
    const rail = mapArea(page).locator('.MuiSlider-root')
    const thumb = mapArea(page).locator('.MuiSlider-thumb')
    const boxOf = async (part: Locator) => (await part.boundingBox())!
    let before: unknown

    for (const [key, hour] of [
      ['Home', 0],
      ['ArrowRight', 1],
      ['End', 48],
    ] as const) {
      await slider(page).press(key)
      const texts = [
        mapArea(page).getByText('2:20 PM CST').or(mapArea(page).getByText('3:20 PM CST')),
        mapArea(page).getByText(`${hour} h after departure`, { exact: true }),
      ]
      const labels = [
        mapArea(page).getByText(`Weather at ${hour === 1 ? 3 : 2}:20 PM`),
        mapArea(page).getByText('Risk when you arrive'),
      ]
      // From the top down.
      const rows = [
        [map(page)],
        texts,
        [rail],
        labels,
        [page.getByRole('group', { name: 'Risk levels' })],
        [approximate(page)],
        [page.getByText('Weather data by Open-Meteo.com')],
      ]
      const boxes = await Promise.all(rows.map((row) => Promise.all(row.map(boxOf))))
      for (const [index, row] of boxes.slice(1).entries()) {
        const bottom = Math.max(...boxes[index].map(({ y, height }) => y + height))
        // The credits' line is a little taller than its text.
        expect(Math.min(...row.map(({ y }) => y))).toBeGreaterThanOrEqual(bottom - 1)
      }
      for (const { x, width } of boxes.flat()) {
        expect(x).toBeGreaterThanOrEqual(0)
        expect(x + width).toBeLessThanOrEqual(size.width)
      }
      // Room for a finger, and for the ring around the thumb while it is held.
      expect((await boxOf(rail)).height).toBeGreaterThanOrEqual(44)
      const { x, width } = await boxOf(thumb)
      expect(x).toBeGreaterThanOrEqual(14)
      expect(x + width).toBeLessThanOrEqual(size.width - 14)
      expect(await overflowPx(page)).toBe(0)

      const places = await Promise.all([map(page), rail, page.getByRole('radiogroup')].map(boxOf))
      before ??= places
      expect(places).toEqual(before)
    }
  })
}

// A large phone held sideways gets the wide layout, with little height to share.
for (const size of [
  { width: 900, height: 375 },
  { width: 932, height: 430 },
]) {
  test(`leaves the map room, and scrolls to the rest, at ${size.width} x ${size.height} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size)
    await openTrip(page)
    await expect(slider(page)).toBeEnabled()
    expect((await map(page).boundingBox())!.height).toBeGreaterThanOrEqual(270)

    await page.evaluate(() => window.scrollTo(0, 200))
    await expect(mapArea(page).locator('.MuiSlider-root')).toBeInViewport({ ratio: 1 })
    await expect(page.getByText('Weather data by Open-Meteo.com')).toBeInViewport({ ratio: 1 })
  })
}

// The map column stays in view here, so anything past the screen's bottom could never be reached.
test('everything under the map can be reached with both failures at 900 x 600 px', async ({
  page,
  background,
}) => {
  background.style = failing
  await page.setViewportSize({ width: 900, height: 600 })
  await openTrip(page, [{ json: { ...BUSY, retry_text: 'Try again in about 40 minutes' } }])
  await expect(retry(page)).toHaveCount(2)
  const credit = page.getByText('Weather data by Open-Meteo.com')
  for (const part of [retry(page).first(), retry(page).last(), credit]) {
    await part.scrollIntoViewIfNeeded()
    await expect(part).toBeInViewport({ ratio: 1 })
  }
})

// Here the longest texts just don't fit side by side, and the others do.
test('the slider keeps its height at every hour', async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 740 })
  await openTrip(page)
  await expect(slider(page)).toBeEnabled()
  const topOfResults = async () => (await page.getByRole('radiogroup').boundingBox())!.y
  // This also scrolls to it.
  await slider(page).press('Home')
  const before = await topOfResults()
  for (let hour = 1; hour <= 48; hour += 1) {
    await slider(page).press('ArrowRight')
    await expect(slider(page)).toHaveValue(String(hour))
    expect(await topOfResults()).toBe(before)
  }
})

test('fits the countdown on a 320 px phone with text twice as large', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const wait = { status: 'waiting', wait_seconds: 60, was_refused: false }
  await openTrip(page, [{ json: wait }])
  await expect(
    mapArea(page).locator('[aria-hidden="true"]', { hasText: 'Getting the rest of the heatmap' }),
  ).toBeVisible()

  await page.addStyleTag({ content: 'html { font-size: 200% }' })

  expect(await overflowPx(page)).toBe(0)
})
