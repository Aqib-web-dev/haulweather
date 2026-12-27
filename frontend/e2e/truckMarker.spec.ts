import { expect, type Page } from '@playwright/test'
import { madeUpRecommendedReply, madeUpRoutesReply } from '../src/api/madeUpReplies'
import type { RoutesReply } from '../src/api/tripApi'
import { failing, overflowPx, planTrip, test } from './madeUpServices'
import { loseAndRestoreGraphics, map, pixelOf } from './mapPicture'

const reply = madeUpRoutesReply(3)
const mapArea = (page: Page) => page.getByRole('region', { name: 'Map', exact: true })
const slider = (page: Page) => mapArea(page).getByRole('slider', { name: 'Forecast time' })
const truck = (page: Page) => mapArea(page).getByRole('img', { name: 'Truck' })
const tag = (page: Page) => page.locator('.maplibregl-marker', { hasText: 'Recommended' })
const checkpointCard = (page: Page) =>
  mapArea(page).getByRole('group', { name: /^Route \d, Mile / })
const retry = (page: Page) => mapArea(page).getByRole('button', { name: 'Retry' })
const longTripNote = (page: Page) =>
  mapArea(page).getByText('Arrives after the 48-hour forecast shown', { exact: true })
const chooseRoute = (page: Page, number: number) =>
  page.getByRole('radio', { name: `Route ${number}`, exact: true }).click()

async function openTrip(page: Page, routesReply: RoutesReply = reply) {
  const requests: string[] = []
  page.on('request', (request) => requests.push(request.url()))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/api/routes', (route) => route.fulfill({ json: routesReply }))
  await page.goto('/')
  await planTrip(page)
  await expect(map(page)).toBeVisible()
  return requests
}

async function openReadyTrip(page: Page, routesReply?: RoutesReply) {
  const requests = await openTrip(page, routesReply)
  await expect(slider(page)).toBeEnabled()
  return requests
}

// From the left end, an hour at a time.
async function moveTo(page: Page, hour: number) {
  await slider(page).press('Home')
  for (let step = 0; step < hour; step += 1) await slider(page).press('ArrowRight')
  await expect(mapArea(page).getByText(`${hour} h after departure`, { exact: true })).toBeVisible()
}

async function middleOfTruck(page: Page) {
  const { x, y, width, height } = (await truck(page).boundingBox())!
  return { x: x + width / 2, y: y + height / 2 }
}

// The name of what is drawn at the middle of the truck, if taps didn't pass through the markers.
async function topmostAtTruck(page: Page) {
  const { x, y } = await middleOfTruck(page)
  return page.evaluate(
    ([x, y]) => {
      const markers = [...document.querySelectorAll<HTMLElement>('.maplibregl-marker')]
      for (const marker of markers) marker.style.pointerEvents = 'auto'
      const top = document.elementFromPoint(x, y)!
      for (const marker of markers) marker.style.pointerEvents = 'none'
      return top.closest('[role=img], [role=group]')?.getAttribute('aria-label')
    },
    [x, y],
  )
}

// One truck, in the place that the back end gave for the hour.
async function expectTruck(page: Page, route: number, hour: number) {
  await expect(truck(page)).toHaveCount(1)
  await expect
    .poll(async () => {
      const mapBox = (await map(page).boundingBox())!
      const middle = await middleOfTruck(page)
      const { x, y } = await pixelOf(page, reply.routes[route - 1].truck_positions[hour])
      return Math.hypot(middle.x - mapBox.x - x, middle.y - mapBox.y - y)
    })
    .toBeLessThan(1.5)
}

test('drives along the selected route with the slider, and asks for nothing', async ({ page }) => {
  const requests = await openReadyTrip(page)
  await expectTruck(page, 1, 0)
  requests.length = 0

  // 11 and 21 are the ends of the rest, and it has arrived by 48.
  for (const hour of [6, 11, 21, 24, 48, 0]) {
    await moveTo(page, hour)
    await expectTruck(page, 1, hour)
  }
  await moveTo(page, 12)
  for (const route of [2, 3, 1]) {
    await chooseRoute(page, route)
    await expectTruck(page, route, 12)
    await expect(slider(page)).toHaveValue('12')
  }

  expect(requests).toEqual([])
})

test('follows a finger or a mouse along the slider', async ({ page }) => {
  await openReadyTrip(page)
  const rail = mapArea(page).locator('.MuiSlider-root')
  await rail.scrollIntoViewIfNeeded()
  const { x, y, width, height } = (await rail.boundingBox())!
  await page.mouse.move(x + 1, y + height / 2)
  await page.mouse.down()
  for (const hour of [4, 9, 23, 25, 12]) {
    await page.mouse.move(x + (width * hour) / 48, y + height / 2)
    await expect(slider(page)).toHaveValue(String(hour))
    await expectTruck(page, 1, hour)
  }
  await page.mouse.up()
})

test('waits at the start while the heatmap loads, and when it fails', async ({ page }) => {
  let fail = () => {}
  await page.route('**/api/heatmap', async (route) => {
    await new Promise<void>((resolve) => (fail = resolve))
    await failing(route)
  })
  await openTrip(page)
  await expect(slider(page)).toBeDisabled()
  await expectTruck(page, 1, 0)
  await expect(mapArea(page).getByText('Loading the heatmap…')).toBeVisible()
  fail()
  await expect(mapArea(page).getByRole('alert')).toContainText("Couldn't load the heatmap")
  await expectTruck(page, 1, 0)
})

test('lets taps and drags through to the map', async ({ page }) => {
  await openReadyTrip(page)
  // The rest is close enough to a checkpoint for a thumb.
  await moveTo(page, 12)
  await map(page).scrollIntoViewIfNeeded()
  const { x, y } = await middleOfTruck(page)
  const touched = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.tagName, [x, y])
  expect(touched).toBe('CANVAS')
  await page.mouse.click(x, y)
  await expect(checkpointCard(page)).toHaveAttribute('aria-label', /^Route 1, /)
  await checkpointCard(page).getByRole('button', { name: 'Close' }).click()

  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 30, y + 20, { steps: 5 })
  await page.mouse.up()
  // It moves with the map.
  await expect
    .poll(async () => {
      const moved = await middleOfTruck(page)
      return [Math.round(moved.x - x), Math.round(moved.y - y)]
    })
    .toEqual([30, 20])
})

test('is one truck, at the start, after a new search and after a cancelled one', async ({
  page,
}) => {
  await openReadyTrip(page)
  await moveTo(page, 24)

  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await expect(slider(page)).toHaveValue('0')
  await expectTruck(page, 1, 0)

  await expect(slider(page)).toBeEnabled()
  await moveTo(page, 24)
  await page.route('**/api/routes', () => {})
  await page.getByRole('button', { name: 'Plan', exact: true }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(truck(page)).toHaveCount(0)
})

test('is one truck, in its place, after lost graphics and a new background', async ({
  page,
  background,
}) => {
  const goodAnswer = background.style
  background.style = (route) =>
    route.fulfill({
      json: { version: 8, sources: { openmaptiles: { type: 'odd' } }, layers: [] },
    })
  await openReadyTrip(page)
  await expect(mapArea(page).getByRole('alert')).toContainText('Map background failed')
  await moveTo(page, 12)

  background.style = goodAnswer
  await retry(page).click()
  await expect(mapArea(page).getByRole('alert')).toHaveCount(0)
  await expectTruck(page, 1, 12)

  await loseAndRestoreGraphics(page)
  await expectTruck(page, 1, 12)
  await moveTo(page, 24)
  await expectTruck(page, 1, 24)
})

test('is one truck when the map itself is retried', async ({ page }) => {
  // The map's own file fails once.
  let isBroken = true
  await page.route('**/assets/TripMap*.js', (route) =>
    isBroken ? route.abort() : route.fallback(),
  )
  await page.route('**/api/routes', (route) => route.fulfill({ json: reply }))
  await page.goto('/')
  await planTrip(page)
  await expect(retry(page)).toBeVisible()
  await expect(truck(page)).toHaveCount(0)
  isBroken = false
  await retry(page).click()
  await expect(map(page)).toBeVisible()
  await expectTruck(page, 1, 0)
})

test('is drawn over the tag, and under the open card', async ({ page }) => {
  // The tag comes after the truck, so it would be over it if the order they came in decided.
  let sendWeather = () => {}
  await page.route('**/api/weather', async (route) => {
    await new Promise<void>((resolve) => (sendWeather = resolve))
    await route.fulfill({ json: madeUpRecommendedReply() })
  })
  await openTrip(page)
  await expect(truck(page)).toBeVisible()
  sendWeather()
  await expect(tag(page)).toBeVisible()
  await map(page).scrollIntoViewIfNeeded()
  // Puts the tag right on the truck.
  await tag(page).evaluate((element) => {
    const { left, top } = document.querySelector('[aria-label=Truck]')!.getBoundingClientRect()
    const own = element.getBoundingClientRect()
    element.style.translate = `${left - own.left}px ${top - own.top}px`
  })
  expect(await topmostAtTruck(page)).toBe('Truck')

  const { x, y } = await middleOfTruck(page)
  await page.mouse.click(x, y)
  await expect(checkpointCard(page)).toBeVisible()
  await checkpointCard(page).evaluate((card) => {
    const { left, top } = document.querySelector('[aria-label=Truck]')!.getBoundingClientRect()
    const own = card.getBoundingClientRect()
    card.style.translate = `${left - own.left - 20}px ${top - own.top - 20}px`
  })
  expect(await topmostAtTruck(page)).toMatch(/^Route 2, Mile /)
})

// Where the map's credits take two lines. The made-up trip starts at the bottom of the map.
for (const width of [320, 360]) {
  test(`is clear of the map's credits at the start, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 568 })
    await openReadyTrip(page)
    const credits = page.locator('.maplibregl-ctrl-attrib')
    await expect(credits).toContainText('OpenStreetMap')
    await map(page).scrollIntoViewIfNeeded()
    const truckBox = (await truck(page).boundingBox())!
    const creditsBox = (await credits.boundingBox())!
    expect(creditsBox.height).toBe(40)
    expect.soft(truckBox.y + truckBox.height).toBeLessThan(creditsBox.y)

    const { x, y } = await middleOfTruck(page)
    await page.mouse.click(x, y)
    await expect.soft(checkpointCard(page)).toHaveAttribute('aria-label', 'Route 1, Mile 0')
  })
}

test("is drawn over the map's credits when the driver moves it there", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await openReadyTrip(page)
  const credits = page.locator('.maplibregl-ctrl-attrib')
  await expect(credits).toContainText('OpenStreetMap')
  await map(page).scrollIntoViewIfNeeded()
  const { x, y, width } = (await map(page).boundingBox())!
  const down = (await credits.boundingBox())!.y + 15 - (await middleOfTruck(page)).y
  await page.mouse.move(x + width / 2, y + 60)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y + 60 + down, { steps: 5 })
  await page.mouse.up()
  await expect
    .poll(async () => (await middleOfTruck(page)).y - (await credits.boundingBox())!.y)
    .toBeCloseTo(15, 0)
  expect(await topmostAtTruck(page)).toBe('Truck')
})

test('is drawn under the message that the map is loading', async ({ page, background }) => {
  background.style = () => {} // never answered
  await openTrip(page)
  const message = mapArea(page).getByText('Loading the map…')
  await expect(message).toBeVisible()
  await expect(truck(page)).toBeVisible()
  await map(page).scrollIntoViewIfNeeded()
  const isOnTop = await message.evaluate((element) => {
    const truck = document.querySelector<HTMLElement>('[aria-label=Truck]')!
    truck.style.pointerEvents = 'auto'
    // Puts the message right on the truck.
    const { left, top, width, height } = truck.getBoundingClientRect()
    const own = element.getBoundingClientRect()
    const box = element.parentElement!
    box.style.translate = `${left - own.left}px ${top - own.top}px`
    return element.contains(document.elementFromPoint(left + width / 2, top + height / 2))
  })
  expect(isOnTop).toBe(true)
})

test('leaves the tag readable at the end of a trip with 2 checkpoints', async ({ page }) => {
  const ends = <Item>(items: Item[]) => [items[0], items.at(-1)!]
  const weather = madeUpRecommendedReply()
  const endsOnly = {
    ...weather,
    recommendation: { ...weather.recommendation, tag_checkpoint_index: 1 },
    routes: weather.routes.map((route) => ({ ...route, checkpoints: ends(route.checkpoints) })),
  }
  await page.route('**/api/weather', (route) => route.fulfill({ json: endsOnly }))
  await openReadyTrip(page, {
    ...reply,
    routes: reply.routes.map((route) => ({ ...route, checkpoints: ends(route.checkpoints) })),
  })
  await slider(page).press('End')
  await expect(tag(page)).toHaveCount(1)
  // At the destination, on the tag's own checkpoint.
  await expect
    .poll(async () => {
      const [truckBox, tagBox] = [await truck(page).boundingBox(), await tag(page).boundingBox()]
      const isBeside = Math.abs(tagBox!.x + tagBox!.width - (truckBox!.x + truckBox!.width / 2)) < 2
      const gap = Math.max(
        truckBox!.y - (tagBox!.y + tagBox!.height),
        tagBox!.y - (truckBox!.y + truckBox!.height),
      )
      return isBeside && gap >= 0
    })
    .toBe(true)
})

for (const size of [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 667, height: 375 },
  { width: 900, height: 700 },
  { width: 1280, height: 800 },
]) {
  test(`says when a route arrives too late, and moves nothing, at ${size.width} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size)
    const routes = reply.routes.map((route, index) => ({
      ...route,
      arrives_after_slider: index === 1,
    }))
    await openReadyTrip(page, { ...reply, routes })
    await expect(longTripNote(page)).toHaveCount(0)
    // From the top of the map's area, which can stay in view while the page scrolls.
    const parts = [mapArea(page), map(page), mapArea(page).getByText('Weather data by')]
    async function heights() {
      const [area, ...boxes] = await Promise.all(parts.map(async (part) => (await part.boundingBox())!))
      return [area.height, ...boxes.flatMap(({ y, height }) => [y - area.y, height])]
    }
    await chooseRoute(page, 3)
    const before = await heights()

    await chooseRoute(page, 2)
    await expect(longTripNote(page)).toBeVisible()
    expect(await heights()).toEqual(before)
    expect(await overflowPx(page)).toBe(0)

    await chooseRoute(page, 1)
    await expect(longTripNote(page)).toHaveCount(0)
  })
}
