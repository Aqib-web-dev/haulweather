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
async function drag(page: Page, fingers: number, { x, y }: Pixel) {
  await map(page).scrollIntoViewIfNeeded()
  const box = (await map(page).boundingBox())!
  const browser = await page.context().newCDPSession(page)
  const pointsAt = (share: number) =>
    Array.from({ length: fingers }, (_finger, id) => ({
      id,
      x: box.x + box.width / 2 - 30 + id * 60 + x * share,
      y: box.y + box.height / 2 + 40 + y * share,
    }))
  await browser.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pointsAt(0) })
  for (let step = 1; step <= 10; step += 1) {
    const touchPoints = pointsAt(step / 10)
    await browser.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints })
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
