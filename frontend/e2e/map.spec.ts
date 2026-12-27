import { expect, type Page, type Route } from '@playwright/test'
import { madeUpBackupsReply, madeUpRoutesReply } from '../src/api/madeUpReplies'
import {
  failing,
  madeUpStyle,
  overflowPx,
  planTrip,
  STYLE_COLOR,
  test,
} from './madeUpServices'
import {
  ALL_ROUTES,
  AWAY_FROM_ROUTES,
  expectView,
  firstView,
  map,
  ON_ROUTES,
  tap,
  type Moved,
  type Pixel,
} from './mapPicture'

const PLAIN_COLOR = '#f2f3f0'
const backgroundFailed = 'Map background failed'
const cannotDraw = "Your browser can't draw the map. The routes are still listed on this page."
const ourSide = 'Something went wrong on our side'

const mapArea = (page: Page) => page.getByRole('region', { name: 'Map', exact: true })
const retry = (page: Page) => mapArea(page).getByRole('button', { name: 'Retry' })

const answerRoutes = (page: Page, count: 1 | 2 | 3 = 3) =>
  page.route('**/api/routes', (route) => route.fulfill({ json: madeUpRoutesReply(count) }))

async function openTrip(page: Page, count?: 1 | 2 | 3) {
  await answerRoutes(page, count)
  await page.goto('/')
  await planTrip(page)
}

// The driver's own view. It waits before letting go, or the map would glide on.
const DRAGGED: Pixel = { x: 40, y: -30 }
async function dragMap(page: Page) {
  await map(page).scrollIntoViewIfNeeded()
  const { x, y, width, height } = (await map(page).boundingBox())!
  const start = { x: x + width / 2, y: y + height - 90 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + DRAGGED.x, start.y + DRAGGED.y, { steps: 5 })
  await page.waitForTimeout(300)
  await page.mouse.up()
}

// A view can look right just before a zoom ends, and turning the screen then stops the zoom there.
async function expectStill(page: Page) {
  let picture = ''
  await expect
    .poll(async () => {
      const before = picture
      picture = (await map(page).screenshot()).toString('base64')
      return picture === before
    })
    .toBe(true)
}

// The new size is on the page before the map takes it, so this waits for the map.
async function turn(page: Page, to: { width: number; height: number }) {
  const before = (await map(page).boundingBox())!
  await page.setViewportSize(to)
  await expect.poll(async () => (await map(page).boundingBox())!.width).not.toBe(before.width)
  return before
}

async function expectCredits(page: Page) {
  const line = mapArea(page).getByText('©TomTom · Weather data by Open-Meteo.com', { exact: true })
  await expect(line).toBeVisible()
  expect((await line.boundingBox())!.height).toBeLessThan(30) // one line
  // Never followed here, as it is a real address.
  const link = line.getByRole('link', { name: 'Weather data by Open-Meteo.com' })
  await expect(link).toHaveAttribute('href', 'https://open-meteo.com/')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveCSS('text-decoration-line', 'underline')
}

test('shows the form before the map code arrives', async ({ page }) => {
  const scripts: string[] = []
  page.on('response', async (response) => {
    if (response.url().endsWith('.js')) scripts.push(await response.text())
  })
  let sendMapCode = () => {}
  const isSent = new Promise<void>((resolve) => (sendMapCode = resolve))
  await page.route('**/assets/TripMap*.js', async (route) => {
    await isSent
    await route.continue()
  })

  await openTrip(page)
  await expect(mapArea(page).getByRole('status')).toHaveText('Loading the map…')
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toBeEnabled()
  expect(scripts.length).toBeGreaterThan(0)
  expect(scripts.filter((script) => script.includes('maplibregl'))).toEqual([])

  sendMapCode()
  await expectView(page, firstView)
  await expect(mapArea(page).getByRole('status')).toHaveText('')
})

test('draws every route in view on the background, with all the credits', async ({ page }) => {
  await openTrip(page)

  await expectView(page, firstView)
  await expect(page.getByRole('region', { name: 'Map of the routes' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expectCredits(page)
  expect(await overflowPx(page)).toBe(0)
  // Leaves room for a thumb to scroll the page past the map.
  expect((await map(page).boundingBox())!.height).toBeLessThan(812 * 0.55)
})

// MapLibre's usual small-screen credit closes when the map is moved.
test("keeps the background's own credits readable after the map is moved", async ({ page }) => {
  await openTrip(page)
  await expectView(page, firstView)

  await dragMap(page)

  await expectView(page, { drawn: ALL_ROUTES }, DRAGGED)
  for (const name of ['OpenFreeMap', '© OpenMapTiles', 'OpenStreetMap']) {
    await expect(page.getByRole('link', { name })).toBeInViewport({ ratio: 1 })
  }
})

const blocked = (route: Route) => route.abort()
// The right shape for us, but with a mistake.
const faulty = (mistake: object) => (route: Route) =>
  route.fulfill({ json: { ...madeUpStyle, ...mistake } })
const { sources } = madeUpStyle
const badColor = {
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': 'no colour' } }],
}
const failures = [
  { what: 'the style fails', part: 'style', answer: failing, color: PLAIN_COLOR },
  { what: 'the style is blocked', part: 'style', answer: blocked, color: PLAIN_COLOR },
  { what: 'MapLibre refuses the style', part: 'style', answer: faulty(badColor), color: PLAIN_COLOR },
  // MapLibre finds these only halfway through adding them, and says nothing.
  {
    what: 'the style has a source of an unknown type',
    part: 'style',
    answer: faulty({ sources: { ...sources, odd: { type: 'odd' } } }),
    color: PLAIN_COLOR,
  },
  {
    what: 'the style has an empty source',
    part: 'style',
    answer: faulty({ sources: { ...sources, odd: null } }),
    color: PLAIN_COLOR,
  },
  {
    what: "the style's terrain has no source",
    part: 'style',
    answer: faulty({ terrain: { source: 'missing' } }),
    color: PLAIN_COLOR,
  },
  { what: 'the list of tiles fails', part: 'tileList', answer: failing, color: STYLE_COLOR },
  { what: 'the tiles are blocked', part: 'tile', answer: blocked, color: STYLE_COLOR },
] as const

for (const { what, part, answer, color } of failures) {
  test(`keeps the routes when ${what}, and Retry brings the background back`, async ({
    page,
    background,
  }) => {
    const goodAnswer = background[part]
    background[part] = answer
    await openTrip(page)

    const message = mapArea(page).getByRole('alert')
    await expect(message).toContainText(backgroundFailed)
    await expectView(page, { ...firstView, color })
    await expectCredits(page)
    expect((await retry(page).boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await expect(retry(page)).toHaveCSS('text-transform', 'none')
    expect(await overflowPx(page)).toBe(0)

    // The driver's view and route must outlast Retry.
    await tap(page, ON_ROUTES['route-2'])
    await dragMap(page)
    let asked = 0
    background[part] = (route) => {
      asked += 1
      return answer(route)
    }
    await retry(page).click()
    await expect.poll(() => asked).toBeGreaterThan(0)
    await expect(message).toContainText(backgroundFailed)
    await expectView(page, { color, drawn: ALL_ROUTES, widest: 'route-2' }, DRAGGED)

    background[part] = goodAnswer
    await retry(page).click()
    await expectView(page, { ...firstView, widest: 'route-2' }, DRAGGED)
    await expect(message).toHaveCount(0)
    await expect(mapArea(page).getByRole('status')).toHaveText('')
  })
}

test('says so when one tile of many fails, and keeps the others', async ({ page, background }) => {
  const goodAnswer = background.tile
  let hasFailed = false
  background.tile = (route) => {
    if (hasFailed) return goodAnswer(route)
    hasFailed = true
    return failing(route)
  }
  await openTrip(page)

  await expect(mapArea(page).getByRole('alert')).toContainText(backgroundFailed)
  await expectView(page, { drawn: ALL_ROUTES })

  await retry(page).click()
  await expectView(page, firstView)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('draws the routes at once while the style takes over 10 seconds', async ({
  page,
  background,
}) => {
  await page.clock.install()
  const goodAnswer = background.style
  background.style = () => {} // never answered
  await openTrip(page)
  await expectView(page, { ...firstView, color: PLAIN_COLOR })
  await expect(mapArea(page).getByRole('status')).toHaveText('Loading the map…')
  await expect(page.getByRole('alert')).toHaveCount(0)

  await page.clock.fastForward(10_000)
  await expect(mapArea(page).getByRole('alert')).toContainText(backgroundFailed)
  await expectView(page, { ...firstView, color: PLAIN_COLOR })

  background.style = goodAnswer
  await retry(page).click()
  await expectView(page, firstView)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('selects the route nearest a tap, without moving the map', async ({ page }) => {
  await openTrip(page)
  await expectView(page, firstView)

  await tap(page, ON_ROUTES['route-2'], { x: 15 })
  await expectView(page, { ...firstView, widest: 'route-2' })

  await tap(page, AWAY_FROM_ROUTES)
  await dragMap(page)
  await expectView(page, { ...firstView, widest: 'route-2' }, DRAGGED)

  const { x, y } = DRAGGED
  await tap(page, ON_ROUTES['route-3'], { x, y })
  await expectView(page, { ...firstView, widest: 'route-3' }, DRAGGED)
})

const TABLET = { width: 1024, height: 768 }
const TABLET_UPRIGHT = { width: 768, height: 1024 }
const PHONE = { width: 375, height: 812 }
const PHONE_ON_ITS_SIDE = { width: 812, height: 375 }
const driversMoves: { what: string; move: (page: Page) => Promise<void>; moved: Moved }[] = [
  { what: 'dragged to', move: dragMap, moved: DRAGGED },
  {
    what: 'zoomed to with a key',
    move: async (page) => {
      await map(page).focus()
      await page.keyboard.press('-')
    },
    moved: { scale: 0.5 },
  },
  {
    what: 'zoomed to with one turn of the wheel',
    move: async (page) => {
      await map(page).hover()
      await page.mouse.wheel(0, 200)
    },
    // MapLibre's own sum for a wheel.
    moved: { scale: (1 + Math.exp(-200 / 450)) / 2 },
  },
]
for (const { device, from, to } of [
  { device: 'tablet', from: TABLET, to: TABLET_UPRIGHT },
  { device: 'phone', from: PHONE, to: PHONE_ON_ITS_SIDE },
]) {
  test(`fits the routes again when a ${device} is turned`, async ({ page }) => {
    await page.setViewportSize(from)
    await openTrip(page)
    await expectView(page, firstView)
    // Choosing a route is not moving the map.
    await tap(page, ON_ROUTES['route-2'])

    await turn(page, to)
    await expectView(page, { ...firstView, widest: 'route-2' })

    await turn(page, from)
    await expectView(page, { ...firstView, widest: 'route-2' })
  })

  for (const { what, move, moved } of driversMoves) {
    test(`keeps the view the driver ${what} when a ${device} is turned`, async ({ page }) => {
      // Zoomed out on a small map, the heatmap's squares would hide which line is widest.
      await page.route('**/api/heatmap', () => {})
      await page.setViewportSize(from)
      await openTrip(page)
      await expectView(page, firstView)
      await move(page)
      const view = { drawn: ALL_ROUTES, widest: 'route-1' }
      await expectView(page, view, moved)
      await expectStill(page)

      const fittedAt = await turn(page, to)

      await expectView(page, view, { ...moved, fittedAt })

      await turn(page, from)
      await expectView(page, view, moved)
    })
  }
}

test("keeps the driver's view when backups arrive in the middle of a drag", async ({ page }) => {
  let sendBackups = () => {}
  await page.route('**/api/routes/backups', (route) => {
    sendBackups = () => void route.fulfill({ json: madeUpBackupsReply(2, 3) })
  })
  // The map is beside the summaries here, so a new one doesn't push it down under the pointer.
  await page.setViewportSize(TABLET)
  await openTrip(page, 2)
  await expectView(page, { drawn: ['route-1', 'route-2'] })
  const { x, y, width, height } = (await map(page).boundingBox())!
  const start = { x: x + width / 2, y: y + height - 90 }
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 20, start.y, { steps: 5 })
  sendBackups()
  await expect(page.getByRole('radio')).toHaveCount(3)
  await expectView(page, firstView)

  await page.mouse.move(start.x + 20 + DRAGGED.x, start.y + DRAGGED.y, { steps: 5 })
  await page.waitForTimeout(300)
  await page.mouse.up()
  const view = { drawn: ALL_ROUTES, widest: 'route-1' }
  await expectView(page, view, DRAGGED)

  const fittedAt = await turn(page, TABLET_UPRIGHT)
  await expectView(page, view, { ...DRAGGED, fittedAt })
})

test('fits a new trip, and selects its first route', async ({ page }) => {
  await openTrip(page)
  await expectView(page, firstView)
  await tap(page, ON_ROUTES['route-2'])
  await dragMap(page)
  await expectView(page, { widest: 'route-2' }, DRAGGED)

  await page.getByRole('button', { name: 'Plan', exact: true }).click()

  await expectView(page, firstView)
  // The old trip's drag no longer counts.
  await turn(page, PHONE_ON_ITS_SIDE)
  await expectView(page, firstView)
})

for (const { what, added } of [
  { what: 'fits the routes again when backups arrive', added: true },
  { what: "keeps the driver's view when no backup is found", added: false },
]) {
  test(what, async ({ page }) => {
    let sendBackups = () => {}
    await page.route('**/api/routes/backups', (route) => {
      sendBackups = () => void route.fulfill({ json: madeUpBackupsReply(2, added ? 3 : 2) })
    })
    await openTrip(page, 2)
    await expectView(page, { drawn: ['route-1', 'route-2'] })
    await tap(page, ON_ROUTES['route-2'])
    await dragMap(page)
    await expectView(page, { widest: 'route-2' }, DRAGGED)

    sendBackups()

    await expect(page.getByText('Looking for another route')).toHaveCount(0)
    if (added) {
      await expectView(page, { ...firstView, widest: 'route-2' })
      // The drag before them no longer counts.
      await turn(page, PHONE_ON_ITS_SIDE)
      await expectView(page, { ...firstView, widest: 'route-2' })
    } else await expectView(page, { drawn: ['route-1', 'route-2'], widest: 'route-2' }, DRAGGED)
  })
}

test('says so without WebGL2, and the rest of the page still works', async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as (...given: unknown[]) => unknown
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...given: unknown[]) {
      return given[0] === 'webgl2' ? null : getContext.apply(this, given)
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  await openTrip(page)

  await expect(page.getByRole('alert')).toHaveText(cannotDraw)
  await expect(retry(page)).toHaveCount(0)
  await expect(mapArea(page).getByRole('status')).toHaveText('')
  await expectCredits(page)
  await page.getByRole('radio', { name: 'Route 2' }).click()
  await expect(page.getByRole('heading', { name: 'Checkpoints on Route 2' })).toBeVisible()

  const searched = page.waitForRequest('**/api/routes')
  await page.getByRole('textbox', { name: 'Load' }).fill('30000')
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  expect((await searched).postDataJSON()).toMatchObject({ load_lb: 30000 })
  await expect(page.getByRole('alert')).toHaveText(cannotDraw)
})

test('says so when the browser stops being able to draw the map', async ({ page }) => {
  await openTrip(page)
  await expectView(page, firstView)

  await map(page).evaluate(async (canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    const isLost = new Promise((resolve) => canvas.addEventListener('webglcontextlost', resolve))
    context.loseContext()
    await isLost
    // It can only be restored once every listener has heard that it is lost.
    await new Promise((resolve) => setTimeout(resolve))
    canvas.getContext = () => null
    context.restoreContext()
  })

  await expect(page.getByRole('alert')).toHaveText(cannotDraw)
  await expect(page.getByRole('button', { name: 'Plan', exact: true })).toBeEnabled()
})

// As a phone does when memory is short.
const loseContext = (page: Page) =>
  map(page).evaluateHandle(async (canvas: HTMLCanvasElement) => {
    const graphics = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    const isLost = new Promise((resolve) => canvas.addEventListener('webglcontextlost', resolve))
    graphics.loseContext()
    await isLost
    return graphics
  })

test('says so when the graphics are lost for good, and Retry draws the map again', async ({ page }) => {
  await openTrip(page)
  await expectView(page, firstView)
  await tap(page, ON_ROUTES['route-2'])
  await loseContext(page)

  await expect(mapArea(page).getByRole('alert')).toContainText(ourSide, { timeout: 10_000 })
  await expectCredits(page)

  await retry(page).click()
  await expectView(page, { ...firstView, widest: 'route-2' })
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('draws the map again when the graphics come back, and says nothing', async ({ page }) => {
  await openTrip(page)
  await expectView(page, firstView)
  const graphics = await loseContext(page)
  await graphics.evaluate((given) => given.restoreContext())

  await expectView(page, firstView)
  await page.waitForTimeout(6_000) // longer than we wait for the graphics
  await expectView(page, firstView)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

for (const { what, files } of [
  { what: 'map code', files: '**/assets/TripMap*' },
  { what: "map's worker", files: '**/assets/*worker*' },
]) {
  test(`says so when the ${what} fails to load, and Retry loads it`, async ({ page }) => {
    await page.route(files, (route) => route.abort())
    await openTrip(page)
    await expect(mapArea(page).getByRole('alert')).toContainText(ourSide)
    await expect(page.getByRole('button', { name: 'Plan', exact: true })).toBeEnabled()
    await expectCredits(page)

    await retry(page).click()
    await expect(mapArea(page).getByRole('alert')).toContainText(ourSide)

    await page.unroute(files)
    await retry(page).click()
    await expectView(page, firstView)
    await expect(page.getByRole('alert')).toHaveCount(0)
    // MapLibre's own styles came too.
    await expect(page.locator('.maplibregl-ctrl-bottom-right')).toHaveCSS('position', 'absolute')
  })
}

test('fits the map on a 320 px phone with text twice as large', async ({ page, background }) => {
  background.style = failing
  await page.setViewportSize({ width: 320, height: 640 })
  await openTrip(page)
  await page.addStyleTag({ content: 'html { font-size: 200% }' })

  await expect(mapArea(page).getByRole('alert')).toContainText(backgroundFailed)
  expect(await overflowPx(page)).toBe(0)
})
