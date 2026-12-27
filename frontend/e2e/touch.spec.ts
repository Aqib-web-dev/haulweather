import { expect, type Page } from '@playwright/test'
import { madeUpRoutesReply } from '../src/api/madeUpReplies'
import { planTrip, test } from './madeUpServices'
import { ALL_ROUTES, expectView, firstView, map, ON_ROUTES, touch, type Pixel } from './mapPicture'

// A phone: the finger is its main pointer. map.spec.ts has the laptop's mouse and wheel.
test.use({ hasTouch: true, isMobile: true })

// MapLibre's own message is always there, and fades in.
const hint = (page: Page) => page.getByText('Use two fingers to move the map').locator('..')
const scrollPx = (page: Page) => page.evaluate(() => Math.round(window.scrollY))

async function openTrip(page: Page) {
  await page.route('**/api/routes', (route) => route.fulfill({ json: madeUpRoutesReply(3) }))
  await page.goto('/')
  await planTrip(page)
  await expectView(page, firstView)
}

// Real touches, so the browser scrolls the page as a phone does.
async function drag(page: Page, fingers: number, moved: Pixel) {
  await map(page).scrollIntoViewIfNeeded()
  const { x, y, width, height } = (await map(page).boundingBox())!
  await dragFrom(page, { x: x + width / 2 - 30, y: y + height / 2 + 40 }, [moved], fingers)
}

// Along each move in turn, without lifting.
async function dragFrom(page: Page, start: Pixel, moves: Pixel[], fingers = 1) {
  const browser = await page.context().newCDPSession(page)
  let from = start
  const pointsAt = (share: number, { x, y }: Pixel = { x: 0, y: 0 }) =>
    Array.from({ length: fingers }, (_finger, id) => ({
      id,
      x: from.x + id * 60 + x * share,
      y: from.y + y * share,
    }))
  await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pointsAt(0) })
  for (const move of moves) {
    for (let step = 1; step <= 10; step += 1) {
      const touchPoints = pointsAt(step / 10, move)
      await browser.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints })
    }
    from = { x: from.x + move.x, y: from.y + move.y }
  }
  await page.waitForTimeout(300) // or the map would glide on
  await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

test('one finger on the map scrolls the page and leaves the map alone', async ({ page }) => {
  await openTrip(page)
  await map(page).scrollIntoViewIfNeeded()
  const before = await scrollPx(page)

  await drag(page, 1, { x: 0, y: -120 })

  await expect.poll(() => scrollPx(page)).toBeGreaterThan(before + 60)
  await expectView(page, firstView)
})

test('one finger moved sideways is told to use two', async ({ page }) => {
  await openTrip(page)
  await expect(hint(page)).toHaveCSS('opacity', '0')

  await drag(page, 1, { x: 80, y: 0 })

  await expect(hint(page)).not.toHaveCSS('opacity', '0')
  await expectView(page, firstView)
})

test('two fingers move the map and leave the page alone', async ({ page }) => {
  await openTrip(page)
  await map(page).scrollIntoViewIfNeeded()
  const before = await scrollPx(page)
  const moved = { x: 40, y: -30 }

  await drag(page, 2, moved)

  expect(await scrollPx(page)).toBe(before)
  await expectView(page, { drawn: ALL_ROUTES }, moved)
})

test('a tap with one finger selects a route', async ({ page }) => {
  await openTrip(page)

  await touch(page, ON_ROUTES['route-2'])

  await expect(page.getByRole('radio', { name: 'Route 2' })).toBeChecked()
  await expectView(page, { ...firstView, widest: 'route-2' })
})

test.describe('the slider', () => {
  const slider = (page: Page) => page.getByRole('slider', { name: 'Forecast time' })
  const thumb = (page: Page) => page.locator('.MuiSlider-thumb')

  // Gives where an hour is on the slider, now in the middle of the screen.
  async function openSlider(page: Page) {
    await openTrip(page)
    await expect(slider(page)).toBeEnabled()
    const rail = page.locator('.MuiSlider-root')
    await rail.evaluate((element) => element.scrollIntoView({ block: 'center' }))
    const { x, y, width, height } = (await rail.boundingBox())!
    return (hour: number): Pixel => ({ x: x + (width * hour) / 48, y: y + height / 2 })
  }

  // The furthest the thumb is from its hour's place, on every frame until it reaches the last hour.
  const furthestBehindPx = (page: Page, lastHour: number) =>
    page.locator('.MuiSlider-root').evaluate(async (rail, lastHour) => {
      const thumb = rail.querySelector('.MuiSlider-thumb')!
      const input = rail.querySelector('input')!
      let furthest = 0
      let hour = 0
      while (hour !== lastHour) {
        await new Promise(requestAnimationFrame)
        hour = Number(input.value)
        const { left, width } = rail.getBoundingClientRect()
        const { x, width: thumbWidth } = thumb.getBoundingClientRect()
        const behind = Math.abs(x + thumbWidth / 2 - (left + (width * hour) / 48))
        furthest = Math.max(furthest, behind)
      }
      return furthest
    }, lastHour)

  test('follows a finger, and leaves the page and the map alone', async ({ page }) => {
    const at = await openSlider(page)
    const before = await scrollPx(page)
    const across = at(30).x - at(0).x
    const behindPx = furthestBehindPx(page, 30)

    // Sideways, then up and down over the map, as a thumb drifts.
    await dragFrom(page, at(0), [
      { x: across, y: 0 },
      { x: 0, y: -150 },
      { x: 0, y: 200 },
    ])

    await expect(slider(page)).toHaveValue('30')
    expect(await behindPx).toBeLessThan(1)
    expect(await scrollPx(page)).toBe(before)
    await expectView(page, { drawn: ALL_ROUTES })
    await expect(hint(page)).toHaveCSS('opacity', '0')
  })

  test('lets a finger scroll the page past it, and keeps its hour', async ({ page }) => {
    const at = await openSlider(page)
    await slider(page).press('ArrowRight')
    const before = await scrollPx(page)

    await dragFrom(page, at(20), [{ x: 8, y: -150 }])

    await expect.poll(() => scrollPx(page)).toBeGreaterThan(before + 60)
    await expect(slider(page)).toHaveValue('1')
    await expect(thumb(page)).not.toHaveClass(/Mui-active/)
  })

  test('goes where a finger taps, above or below the line too', async ({ page }) => {
    const at = await openSlider(page)
    for (const [hour, up] of [
      [12, 0],
      [36, 20],
      [47.8, -20],
      [0.2, 0],
    ]) {
      await page.touchscreen.tap(at(hour).x, at(hour).y - up)
      await expect(slider(page)).toHaveValue(String(Math.round(hour)))
    }
  })
})
