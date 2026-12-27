import { expect, type Locator, type Page } from '@playwright/test'
import {
  madeUpHeatmapReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpWeatherReply,
} from '../src/api/madeUpReplies'
import type { HeatmapButton, LongitudeLatitude, RoutesReply } from '../src/api/tripApi'
import { LEVEL_OF_DIGIT } from '../src/common/levels'
import { failing, overflowPx, planTrip, test } from './madeUpServices'
import {
  levelPixels,
  loseAndRestoreGraphics,
  map,
  pixelOf,
  tap,
  type Moved,
} from './mapPicture'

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
// With both of the lines that only long trips have.
const longReply: RoutesReply = {
  ...reply,
  routes: routes.map((route) => ({ ...route, arrives_after_slider: true })),
  heatmap_grid: { ...reply.heatmap_grid, is_approximate: true },
}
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

const BUTTONS: [HeatmapButton, string][] = [
  ['overall', 'Overall'],
  ['wind', 'Wind'],
  ['rain', 'Rain'],
  ['snow', 'Snow'],
]
// One square's or circle's digits for each button.
const digitsOf = (all: Record<HeatmapButton, string[]>, index: number) =>
  Object.fromEntries(BUTTONS.map(([button]) => [button, all[button][index]])) as Record<
    HeatmapButton,
    string
  >

// 3 squares that no line or circle touches, near the middle of the map, at 3 levels.
const squares = points
  .map((place, index) => {
    const digits = digitsOf(heatmap.grid, index)
    return { place, digits, level: levelAt(digits.overall, 0) }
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
  digits: digitsOf(heatmap.checkpoints, index),
  level: levelAt(heatmap.checkpoints.overall[index], 0),
  levelOnArrival: weather.routes[0].checkpoints[index].level,
}))
const lines = [9, 10, 11].map((index) => ({
  place: [checkpoints[index].longitude, checkpoints[index].latitude] as LongitudeLatitude,
  level: weather.routes[0].checkpoints[index].level,
}))

const shapesAt = (hour: number, button: HeatmapButton = 'overall') =>
  [...squares, ...circles].map(({ place, digits }) => ({
    place,
    level: levelAt(digits[button], hour),
  }))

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
const buttons = (page: Page) => mapArea(page).getByRole('group', { name: 'Heatmap shows' })
const heatmapButton = (page: Page, name: string) =>
  buttons(page).getByRole('button', { name, exact: true })
const alert = (page: Page) => mapArea(page).getByRole('alert')
const approximate = (page: Page) =>
  mapArea(page).getByText('The heatmap is approximate on long trips. Zoom in for more detail.')
const longTripNote = (page: Page) =>
  mapArea(page).getByText('Arrives after the 48-hour forecast shown')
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

test('shows the truck and the colours at the same hour', async ({ page }) => {
  await page.setViewportSize(WIDE)
  await openTrip(page)
  await zoomIn(page)
  await expect(slider(page)).toBeEnabled()
  // The truck is on none of the shapes at these hours.
  for (const hour of [4, 24, 25, 48]) {
    await moveTo(page, hour)
    await expectLevels(page, shapesAt(hour))
    const mapBox = (await map(page).boundingBox())!
    const truck = (await mapArea(page).getByRole('img', { name: 'Truck' }).boundingBox())!
    const { x, y } = await pixelOf(page, routes[0].truck_positions[hour], ZOOMED)
    expect(Math.abs(truck.x + truck.width / 2 - mapBox.x - x)).toBeLessThan(1.5)
    expect(Math.abs(truck.y + truck.height / 2 - mapBox.y - y)).toBeLessThan(1.5)
  }
})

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

test('each button shows its own levels at the hour, and not on the lines', async ({ page }) => {
  await page.setViewportSize(WIDE)
  const { requests, send } = await openTrip(page, ['held'])
  for (const [, name] of BUTTONS) await expect(heatmapButton(page, name)).toBeDisabled()
  send()
  await expect(slider(page)).toBeEnabled()
  await zoomIn(page)
  requests.length = 0

  for (const hour of [0, 24]) {
    await moveTo(page, hour)
    // Overall last, so that it is pressed too.
    for (const [button, name] of [...BUTTONS.slice(1), BUTTONS[0]]) {
      await heatmapButton(page, name).click()
      await expect(buttons(page).getByRole('button', { pressed: true })).toHaveText([name])
      await expectLevels(page, [...shapesAt(hour, button), ...lines])
      await expect(slider(page)).toHaveValue(String(hour))
    }
  }
  // The chosen one stays chosen.
  await heatmapButton(page, 'Overall').click()
  await expect(heatmapButton(page, 'Overall')).toHaveAttribute('aria-pressed', 'true')
  await expectLevels(page, [...shapesAt(24), ...lines])
  expect(requests).toEqual([])
})

test('the chosen button is told apart by more than its colour', async ({ page }) => {
  await openTrip(page)
  await expect(heatmapButton(page, 'Overall')).toBeEnabled()
  // The bold words, and the ones with a bar inside the button.
  const marked = () =>
    buttons(page)
      .getByRole('button')
      .evaluateAll((all) => {
        const wordsWhere = (isMarked: (style: CSSStyleDeclaration) => boolean) =>
          all.filter((one) => isMarked(getComputedStyle(one))).map((one) => one.textContent)
        return {
          bold: wordsWhere(({ fontWeight }) => Number(fontWeight) >= 700),
          bar: wordsWhere(({ boxShadow }) => boxShadow.includes('inset')),
        }
      })
  for (const [, name] of BUTTONS) {
    await heatmapButton(page, name).click()
    await expect.poll(marked).toEqual({ bold: [name], bar: [name] })
  }
})

test('the keyboard chooses a button', async ({ page }) => {
  await page.setViewportSize(WIDE)
  await openTrip(page)
  await expect(slider(page)).toBeEnabled()
  await zoomIn(page)
  await heatmapButton(page, 'Overall').focus()

  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')

  await expect(heatmapButton(page, 'Wind')).toBeFocused()
  await expectLevels(page, [...shapesAt(0, 'wind'), ...lines])
  await page.keyboard.press('Tab')
  await expect(slider(page)).toBeFocused()
})

for (const control of ['the slider', 'a button']) {
  test(`${control} leaves the tag, the open card and the results alone`, async ({ page }) => {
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
    // Lists the parts of the page that change outside the control's own. The truck follows the
    // slider, and not the buttons.
    const area =
      control === 'a button'
        ? buttons(page)
        : mapArea(page).locator('div:has(> .MuiSlider-root)')
    await area.evaluate((controlArea, isTruckMoving) => {
      const changed: string[] = []
      const watcher = new MutationObserver((changes) => {
        for (const { target } of changes) {
          const isTruck = (target as Element).ariaLabel === 'Truck'
          if (controlArea.contains(target) || (isTruck && isTruckMoving)) continue
          changed.push((target as Element).outerHTML)
        }
      })
      const everything = { attributes: true, characterData: true, childList: true, subtree: true }
      watcher.observe(document.body, everything)
      Object.assign(window, { changed })
    }, control === 'the slider')

    if (control === 'a button') {
      await heatmapButton(page, 'Snow').click()
      await expect(heatmapButton(page, 'Snow')).toHaveAttribute('aria-pressed', 'true')
    } else {
      await slider(page).press('End')
      await expect(mapArea(page).getByText('48 h after departure')).toBeVisible()
    }
    await page.waitForTimeout(300)

    const changed = await page.evaluate(() => (window as unknown as { changed: string[] }).changed)
    expect(changed).toEqual([])
    expect(await tag.boundingBox()).toEqual(place)
    await expect(card).toBeVisible()
  })
}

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
  const { requests, send } = await openTrip(page, [{ json: heatmap }, 'held'])
  await zoomIn(page)
  await expectLevels(page, squares)
  await heatmapButton(page, 'Rain').click()
  await expectLevels(page, shapesAt(0, 'rain'))

  await page.getByRole('button', { name: 'Plan', exact: true }).click()

  await expect(loading(page)).toBeVisible()
  await expect(map(page)).toBeVisible()
  await zoomIn(page)
  await expectLevels(page, [...squares.map(({ place }) => ({ place })), ...lines])
  await expect(buttons(page).getByRole('button', { pressed: true })).toHaveText(['Overall'])
  await expect(heatmapButton(page, 'Rain')).toBeDisabled()
  send()
  await expectLevels(page, [...shapesAt(0), ...lines])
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
  test(`the buttons and slider fit, and move nothing, at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size)
    await openTrip(page, [], longReply)
    await expect(slider(page)).toBeEnabled()
    await expect(approximate(page)).toBeVisible()
    const rail = mapArea(page).locator('.MuiSlider-root')
    const thumb = mapArea(page).locator('.MuiSlider-thumb')
    const boxOf = async (part: Locator) => (await part.boundingBox())!
    let before: unknown

    for (const [key, hour, name] of [
      ['Home', 0, 'Overall'],
      ['ArrowRight', 1, 'Wind'],
      ['End', 48, 'Snow'],
    ] as const) {
      await slider(page).press(key)
      await heatmapButton(page, name).click()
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
        BUTTONS.map(([, word]) => heatmapButton(page, word)),
        texts,
        [rail],
        labels,
        [page.getByRole('group', { name: 'Risk levels' })],
        [longTripNote(page)],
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
      // One row of buttons, with room for a finger on each.
      expect(new Set(boxes[1].map(({ y }) => y)).size).toBe(1)
      for (const { width, height } of boxes[1]) {
        expect(width).toBeGreaterThanOrEqual(44)
        expect(height).toBeGreaterThanOrEqual(44)
      }
      // Room for a finger, and for the ring around the thumb while it is held.
      expect((await boxOf(rail)).height).toBeGreaterThanOrEqual(44)
      const { x, width } = await boxOf(thumb)
      expect(x).toBeGreaterThanOrEqual(14)
      expect(x + width).toBeLessThanOrEqual(size.width - 14)
      expect(await overflowPx(page)).toBe(0)

      const parts = [map(page), ...rows[1], rail, page.getByRole('radiogroup')]
      const places = await Promise.all(parts.map(boxOf))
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
    const credit = page.getByText('Weather data by Open-Meteo.com')
    for (const part of [buttons(page), mapArea(page).locator('.MuiSlider-root'), credit]) {
      await expect(part).toBeInViewport({ ratio: 1 })
    }
  })
}

// A little below and just above the heights where the map starts to stay in view, which are 20 px more
// with the line for a trip longer than the slider.
for (const { width, height, isTooLong } of [
  { width: 900, height: 630, isTooLong: false },
  { width: 900, height: 641, isTooLong: false },
  { width: 1200, height: 585, isTooLong: false },
  { width: 1200, height: 591, isTooLong: false },
  { width: 900, height: 650, isTooLong: true },
  { width: 900, height: 661, isTooLong: true },
  { width: 1200, height: 605, isTooLong: true },
  { width: 1200, height: 611, isTooLong: true },
]) {
  test(`a message leaves the map room for a card at ${width} x ${height} px${isTooLong ? ', on a trip longer than the slider' : ''}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    const busy = { json: { ...BUSY, retry_text: 'Try again in about 40 minutes' } }
    await openTrip(page, [busy], isTooLong ? longReply : { ...longReply, routes })
    await expect(retry(page)).toHaveCount(1)
    await expect(longTripNote(page)).toHaveCount(isTooLong ? 1 : 0)
    // Less than this, and the longest card covers its own circle.
    expect((await map(page).boundingBox())!.height).toBeGreaterThanOrEqual(242)
  })
}

// Above those heights the map column stays in view, so anything past the screen's bottom could never
// be reached.
for (const size of [
  ...SIZES,
  { width: 900, height: 660 },
  { width: 900, height: 661 },
  { width: 1200, height: 610 },
  { width: 1200, height: 611 },
]) {
  test(`everything under the map can be reached with both failures at ${size.width} x ${size.height} px`, async ({
    page,
    background,
  }) => {
    background.style = failing
    await page.setViewportSize(size)
    const busy = { json: { ...BUSY, retry_text: 'Try again in about 40 minutes' } }
    await openTrip(page, [busy], longReply)
    await expect(retry(page)).toHaveCount(2)
    for (const part of [
      buttons(page),
      mapArea(page).locator('.MuiSlider-root'),
      page.getByRole('group', { name: 'Risk levels' }),
      longTripNote(page),
      retry(page).first(),
      retry(page).last(),
      page.getByText('Weather data by Open-Meteo.com'),
    ]) {
      await part.scrollIntoViewIfNeeded()
      // All of it, but for a rounding.
      await expect(part).toBeInViewport({ ratio: 0.99 })
    }
  })
}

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
