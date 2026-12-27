import { expect, type CDPSession, type Page } from '@playwright/test'
import { BIG_TRIP_INTERVAL_MILES, bigTrip, LOS_ANGELES_NEW_YORK } from './bigTrip'
import { planTrip, takePicture, test } from './madeUpServices'
import { map, waitForMap, type Pixel } from './mapPicture'

// How smoothly the longest trip moves on a slow phone: 3 routes with a checkpoint every 10 miles.
// playwright.config.ts runs this file by itself, after the others, as they would slow it down.
// The numbers are for this computer. Only the processor is slowed, not the graphics.

const TIMES_SLOWER = 6
const MOVING_SECONDS = 5
const SLOWEST_FRAMES_A_SECOND = 50
const LONGEST_UPDATE_MS = 100

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 3,
  hasTouch: true,
  isMobile: true,
})
// One after the other, even though the other files' tests run together.
test.describe.configure({ mode: 'default' })

// `corners` is the size of what the map drew in this frame.
type Frame = { at: number; corners: number }
type Update = { hour: number; start: number; end: number }
type Watched = { watched: { frames: Frame[]; updates: Update[] } }

// Notes every frame of the page, and every update of the heatmap: from the first touch at a new
// hour to the first frame after its colours were drawn.
function watchFrames() {
  const watched: Watched['watched'] = { frames: [], updates: [] }
  Object.assign(window, { watched })
  let corners = 0
  let hasNewColors = false
  let drawn: Update[] = []
  const touchedAt: Record<number, number> = {}

  const graphics = WebGL2RenderingContext.prototype
  const { drawElements, bufferSubData } = graphics
  graphics.drawElements = function (mode, count, type, offset) {
    corners += count
    if (hasNewColors) drawn = watched.updates.filter(({ end }) => !end)
    hasNewColors = false
    drawElements.call(this, mode, count, type, offset)
  }
  graphics.bufferSubData = function (...change: unknown[]) {
    hasNewColors = true
    Reflect.apply(bufferSubData, this, change)
  }

  function nextFrame(at: number) {
    for (const update of drawn) update.end = performance.now()
    drawn = []
    watched.frames.push({ at, corners })
    corners = 0
    requestAnimationFrame(nextFrame)
  }
  requestAnimationFrame(nextFrame)

  document.addEventListener(
    'pointermove',
    ({ clientX, timeStamp }) => {
      const rail = document.querySelector('.MuiSlider-root')?.getBoundingClientRect()
      if (rail) touchedAt[Math.round((48 * (clientX - rail.x)) / rail.width)] ??= timeStamp
    },
    true,
  )
  new MutationObserver(([{ target }]) => {
    const hour = Number((target as Element).getAttribute('aria-valuenow'))
    watched.updates.push({ hour, start: touchedAt[hour], end: 0 })
  }).observe(document, { subtree: true, attributeFilter: ['aria-valuenow'] })
}

// Shows that the processor really is slowed.
function timeSomeSums() {
  const start = performance.now()
  let sum = 0
  for (let number = 0; number < 3e7; number += 1) sum += Math.sqrt(number)
  return sum && Math.round(performance.now() - start)
}

async function openBigTrip(page: Page) {
  const { routesReply, weather, heatmap } = bigTrip(LOS_ANGELES_NEW_YORK)
  await page.addInitScript(watchFrames)
  await page.route('**/api/routes', (route) => route.fulfill({ json: routesReply }))
  await page.route('**/api/weather', (route) => route.fulfill({ json: weather }))
  await page.route('**/api/heatmap', (route) => route.fulfill({ json: heatmap }))
  await page.goto('/')
  await page.getByLabel('Checkpoints every').selectOption(String(BIG_TRIP_INTERVAL_MILES))
  await planTrip(page)
  await expect(page.getByRole('slider')).toBeEnabled()
  await waitForMap(page)

  const graphics = await page.evaluate(() => {
    const context = document.createElement('canvas').getContext('webgl2')!
    const names = context.getExtension('WEBGL_debug_renderer_info')!
    return String(context.getParameter(names.UNMASKED_RENDERER_WEBGL))
  })
  const squares = routesReply.heatmap_grid.points.length
  const checkpoints = routesReply.routes.flatMap((route) => route.checkpoints).length
  console.log(`${squares} squares, ${checkpoints} checkpoints, ${graphics}`)

  const browser = await page.context().newCDPSession(page)
  const fullSpeedMs = await page.evaluate(timeSomeSums)
  await browser.send('Emulation.setCPUThrottlingRate', { rate: TIMES_SLOWER })
  const slowedMs = await page.evaluate(timeSomeSums)
  console.log(`the same sums took ${fullSpeedMs} ms, and ${slowedMs} ms slowed down`)
  return browser
}

const touch = (browser: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', at: Pixel[]) =>
  browser.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: at.map((place, id) => ({ id, ...place })),
  })

// Moves fingers for some seconds, and gives what the page noted while they moved. Each touch waits
// until the page has taken it, so there is about one a frame.
async function move(
  page: Page,
  browser: CDPSession,
  seconds: number,
  fingersAt: (seconds: number) => Pixel[],
) {
  await touch(browser, 'touchStart', fingersAt(0))
  await page.evaluate(() => {
    const { watched } = window as unknown as Watched
    watched.frames.length = 0
    watched.updates.length = 0
  })
  const start = performance.now()
  for (let now = 0; now < seconds; now = (performance.now() - start) / 1000) {
    await touch(browser, 'touchMove', fingersAt(now))
  }
  await touch(browser, 'touchMove', fingersAt(seconds))
  const frames = await page.evaluate(() => (window as unknown as Watched).watched.frames)
  await page.waitForTimeout(500) // for the last update, and so the map doesn't glide on
  const updates = await page.evaluate(() => (window as unknown as Watched).watched.updates)
  await takePicture(page, 'after-moving')
  await touch(browser, 'touchEnd', [])

  const gaps = frames.slice(1).map(({ at }, index) => at - frames[index].at)
  const slowestFirst = gaps.toSorted((one, other) => other - one)
  const total = gaps.reduce((sum, gap) => sum + gap, 0)
  const speed = {
    framesASecond: (1000 * gaps.length) / total,
    slowest5PercentMs: slowestFirst[Math.floor(gaps.length / 20)],
    longestGapMs: slowestFirst[0],
  }
  // The map draws nothing in a frame where nothing has moved.
  const drawn = frames.map(({ corners }) => corners).filter(Boolean)
  return { speed, drawnShare: drawn.length / frames.length, drawn, updates }
}

const rounded = (numbers: Record<string, number>) =>
  Object.entries(numbers).map(([name, number]) => `${name} ${number.toFixed(2)}`)

async function middleOfMap(page: Page) {
  await map(page).evaluate((canvas) => canvas.scrollIntoView({ block: 'center' }))
  const { x, y, width, height } = (await map(page).boundingBox())!
  return { x: x + width / 2, y: y + height / 2 }
}

for (const { what, fingersFrom } of [
  {
    what: 'panning',
    // Both fingers draw a small figure of eight, every 2 seconds.
    fingersFrom: ({ x, y }: Pixel) => (seconds: number) => {
      const turn = Math.PI * seconds
      const moved = { x: x + 40 * Math.sin(turn), y: y + 40 * Math.sin(2 * turn) }
      return [
        { x: moved.x - 40, y: moved.y },
        { x: moved.x + 40, y: moved.y },
      ]
    },
  },
  {
    what: 'pinch zooming',
    // In to 1.6 times as large and back, every 2 seconds.
    fingersFrom: ({ x, y }: Pixel) => (seconds: number) => {
      const apart = 65 - 15 * Math.cos(Math.PI * seconds)
      return [
        { x: x - apart, y },
        { x: x + apart, y },
      ]
    },
  },
]) {
  test(`${what} is smooth`, async ({ page }) => {
    const browser = await openBigTrip(page)
    const fingersAt = fingersFrom(await middleOfMap(page))
    const { speed, drawnShare, drawn } = await move(page, browser, MOVING_SECONDS, fingersAt)
    const fewest = Math.min(...drawn)
    const most = Math.max(...drawn)
    console.log(what, rounded({ ...speed, drawnShare, fewest, most }).join(', '))

    // The map moved in nearly every frame, with the routes still on it.
    expect(drawnShare).toBeGreaterThan(0.9)
    expect(fewest).toBeGreaterThan(most / 2)
    expect(speed.framesASecond).toBeGreaterThanOrEqual(SLOWEST_FRAMES_A_SECOND)
  })
}

test('the heatmap keeps up with the slider', async ({ page }) => {
  const browser = await openBigTrip(page)
  const rail = page.locator('.MuiSlider-root')
  await rail.evaluate((element) => element.scrollIntoView({ block: 'center' }))
  const { x, y, width, height } = (await rail.boundingBox())!
  const fingersAt = (seconds: number) => [{ x: x + (width * seconds) / 4, y: y + height / 2 }]
  const { speed, updates } = await move(page, browser, 4, fingersAt)
  const times = updates.map(({ start, end }) => end - start).toSorted((one, other) => one - other)
  const middleMs = times[Math.floor(times.length / 2)]
  const slowestMs = times[times.length - 1]
  console.log(
    'slider',
    rounded({ ...speed, updates: times.length, middleMs, slowestMs }).join(', '),
  )

  expect(updates.length).toBeGreaterThanOrEqual(40)
  expect(updates[updates.length - 1].hour).toBe(48)
  expect(times[0]).toBeGreaterThan(0)
  expect(slowestMs).toBeLessThanOrEqual(LONGEST_UPDATE_MS)
  expect(speed.framesASecond).toBeGreaterThanOrEqual(SLOWEST_FRAMES_A_SECOND)
})
