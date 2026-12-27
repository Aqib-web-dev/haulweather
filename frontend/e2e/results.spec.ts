import { expect, type Locator, type Page } from '@playwright/test'
import { madeUpRoutesReply } from '../src/api/madeUpReplies'
import type { RoutesReply } from '../src/api/tripApi'
import { overflowPx, planTrip, test } from './madeUpServices'
import { expectView, firstView, map, ON_ROUTES, tap } from './mapPicture'

const PHONE = { width: 375, height: 812 }
const WIDE = { width: 1280, height: 800 }

const mapArea = (page: Page) => page.getByRole('region', { name: 'Map', exact: true })
const summaries = (page: Page) => page.getByRole('radiogroup', { name: 'Routes' })
const summary = (page: Page, name: string) => summaries(page).locator('label', { hasText: name })
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const listHeading = (page: Page) => page.getByRole('heading', { name: /^Checkpoints on / })
const rows = (page: Page) =>
  page.locator('section', { has: listHeading(page) }).getByRole('listitem')

async function openResults(page: Page, reply: RoutesReply = madeUpRoutesReply(3)) {
  await page.route('**/api/routes', (route) => route.fulfill({ json: reply }))
  await page.goto('/')
  await planTrip(page)
  await expect(listHeading(page)).toBeVisible()
}

const box = async (part: Locator) => (await part.boundingBox())!
const scrollTop = (page: Page) => page.evaluate(() => window.scrollY)

// Far longer than any real reply, and with a word too long for a phone.
function longTexts(count: 1 | 2 | 3): RoutesReply {
  const reply = madeUpRoutesReply(count)
  const long = (text: string) => `${text} ${'made-up words '.repeat(5)}${'x'.repeat(60)}`
  return {
    ...reply,
    needs_backups: false,
    route_count_note: count < 3 ? long('Only a few distinct routes found.') : null,
    extra_time_texts: Object.fromEntries(
      Object.entries(reply.extra_time_texts).map(([id, text]) => [id, long(text)]),
    ),
    routes: reply.routes.map((route) => ({
      ...route,
      name: long(route.name),
      distance_text: long(route.distance_text),
      time_text: long(route.time_text),
      total_text: long(route.total_text),
      checkpoints: route.checkpoints.map((checkpoint) => ({
        ...checkpoint,
        mile_text: long(checkpoint.mile_text),
        arrival_text: long(checkpoint.arrival_text),
      })),
    })),
  }
}

// The texts that stick out of their part of the page, or of the screen.
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = []
    const texts = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      // A space at the end of a line has no place of its own.
      if (!texts.currentNode.textContent!.trim()) continue
      const element = texts.currentNode.parentElement!
      if (element.closest('.maplibregl-map, fieldset, select')) continue
      const range = document.createRange()
      range.selectNodeContents(texts.currentNode)
      const text = range.getBoundingClientRect()
      const around = element.closest('label, li')?.getBoundingClientRect()
      const right = Math.min(around?.right ?? Infinity, document.documentElement.clientWidth)
      const bottom = around?.bottom ?? Infinity
      if (text.right > right + 1 || text.bottom > bottom + 1 || text.left < (around?.left ?? 0)) {
        found.push(texts.currentNode.textContent!)
      }
    }
    return found
  })

for (const width of [320, 375, 899, 900, 1280]) {
  test(`puts the map ${width < 900 ? 'above' : 'beside'} the lists at ${width} px, with nothing cut off`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 })

    for (const reply of [longTexts(1), longTexts(2), longTexts(3), madeUpRoutesReply(3)]) {
      await openResults(page, reply)
      await expect(map(page)).toBeVisible()
      await expect(page.getByRole('radio')).toHaveCount(reply.routes.length)
      // The weather's texts are the last to come.
      await expect(summaries(page).getByText(/^Average risk/)).toHaveCount(reply.routes.length)

      expect(await cutOff(page)).toEqual([])
      expect(await overflowPx(page)).toBe(0)

      const plan = await box(page.getByRole('button', { name: 'Plan', exact: true }))
      const [mapBox, routesBox] = [await box(mapArea(page)), await box(summaries(page))]
      const lastSummary = await box(page.locator('label').last())
      const listBox = await box(listHeading(page))
      expect(routesBox.y).toBeGreaterThan(plan.y + plan.height)
      expect(listBox.y).toBeGreaterThan(lastSummary.y + lastSummary.height)
      if (width < 900) {
        expect(mapBox.y).toBeGreaterThan(plan.y + plan.height)
        expect(routesBox.y).toBeGreaterThan(mapBox.y + mapBox.height)
        expect(mapBox.width).toBe(width - 32)
      } else {
        expect(mapBox.x).toBeGreaterThan(routesBox.x + routesBox.width)
        expect(mapBox.x + mapBox.width).toBe(width - 16)
        expect(mapBox.y).toBeLessThan(plan.y)
      }
      for (const label of await summaries(page).locator('label').all()) {
        expect((await box(label)).height).toBeGreaterThanOrEqual(44)
      }
      await page.unroute('**/api/routes')
    }
  })
}

for (const size of [PHONE, WIDE]) {
  test(`changes the list and the map when Route 2 is chosen at ${size.width} px`, async ({ page }) => {
    await page.setViewportSize(size)
    await openResults(page)
    await expectView(page, firstView)
    await expect(radio(page, 'Route 1')).toBeChecked()
    await expect(rows(page).last()).toContainText('25 h after departure')

    // In a corner, away from every text.
    const { width, height } = await box(summary(page, 'Route 2'))
    await summary(page, 'Route 2').click({ position: { x: width - 4, y: height - 4 } })

    await expect(radio(page, 'Route 2')).toBeChecked()
    await expect(listHeading(page)).toHaveText('Checkpoints on Route 2')
    await expect(rows(page).last()).toContainText('26 h after departure')
    await expectView(page, { ...firstView, widest: 'route-2' })
  })

  test(`goes from the form to the map, then the lists, with the keyboard at ${size.width} px`, async ({
    page,
  }) => {
    await page.setViewportSize(size)
    await openResults(page)
    await expectView(page, firstView)

    await page.getByRole('button', { name: 'Plan', exact: true }).focus()
    await page.keyboard.press('Tab')
    await expect(map(page)).toBeFocused()
    const credit = page.getByRole('link', { name: 'Weather data by Open-Meteo.com' })
    for (let presses = 0; presses < 6; presses += 1) {
      if (await credit.evaluate((link) => link === document.activeElement)) break
      await page.keyboard.press('Tab')
    }
    await expect(credit).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(radio(page, 'Route 1')).toBeFocused()
    await expect(summary(page, 'Route 1')).toHaveCSS('outline-style', 'solid')

    await page.keyboard.press('ArrowDown')
    await expect(radio(page, 'Route 2')).toBeFocused()
    await expect(listHeading(page)).toHaveText('Checkpoints on Route 2')
    await expectView(page, { ...firstView, widest: 'route-2' })
  })
}

test('outlines the chosen summary like its line on the map', async ({ page }) => {
  await openResults(page)
  const look = (name: string) =>
    summary(page, name).evaluate((label) => {
      const { borderColor, boxShadow } = getComputedStyle(label)
      return { borderColor, isThick: boxShadow !== 'none' }
    })
  const chosen = { borderColor: 'rgb(31, 41, 51)', isThick: true } // #1f2933
  const other = { borderColor: 'rgba(0, 0, 0, 0.12)', isThick: false }
  expect([await look('Route 1'), await look('Route 2')]).toEqual([chosen, other])
  const heights = () =>
    summaries(page)
      .locator('label')
      .evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().height))
  const before = await heights()

  await summary(page, 'Route 2').click()

  expect([await look('Route 1'), await look('Route 2')]).toEqual([other, chosen])
  expect(await heights()).toEqual(before)
})

test('keeps the map and the chosen route in view down a long list on a wide screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  await openResults(page)
  await expectView(page, firstView)

  await rows(page).nth(12).scrollIntoViewIfNeeded()
  const before = await scrollTop(page)
  expect(before).toBeGreaterThan(300)
  await expect(mapArea(page)).toBeInViewport({ ratio: 1 })
  await expect(page.getByText('©TomTom')).toBeInViewport({ ratio: 1 })
  await expect(listHeading(page)).toBeInViewport({ ratio: 1 })

  await tap(page, ON_ROUTES['route-2'])

  await expect(listHeading(page)).toHaveText('Checkpoints on Route 2')
  await expect(listHeading(page)).toBeInViewport({ ratio: 1 })
  expect(await scrollTop(page)).toBe(before)
})

test('keeps the summaries right under the recommendation when the map is taller than the lists', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1300 })
  const reply = madeUpRoutesReply(1)
  const routes = reply.routes.map((route) => ({
    ...route,
    checkpoints: route.checkpoints.slice(0, 5),
  }))
  await openResults(page, { ...reply, needs_backups: false, routes })

  const lastReason = await box(page.getByText('Try another departure time'))
  const heading = await box(page.getByRole('heading', { name: 'Routes', exact: true }))
  expect(heading.y - (lastReason.y + lastReason.height)).toBeLessThan(60)
})

test('names the route at the top of the screen down a long list on a phone', async ({ page }) => {
  await openResults(page)

  await rows(page).last().scrollIntoViewIfNeeded()

  await expect(listHeading(page)).toBeInViewport({ ratio: 1 })
  await expect(map(page)).not.toBeInViewport()
})

test('keeps the same map, and fills its new size, when the width crosses 900 px', async ({
  page,
}) => {
  await openResults(page)
  await expectView(page, firstView)
  const canvas = (await map(page).elementHandle())!
  const sizes = () =>
    canvas.evaluate((element) => {
      const { clientWidth, clientHeight } = element.closest('.maplibregl-map')!
      return {
        isOnPage: element.isConnected,
        count: document.querySelectorAll('canvas').length,
        isFilled: element.clientWidth === clientWidth && element.clientHeight === clientHeight,
        width: clientWidth,
      }
    })
  const sameMap = { isOnPage: true, count: 1, isFilled: true }
  await summary(page, 'Route 2').click()

  await page.setViewportSize({ width: 900, height: 800 })
  await expect.poll(sizes).toEqual({ ...sameMap, width: 432 })

  await page.setViewportSize({ width: 899, height: 800 })
  await expect.poll(sizes).toEqual({ ...sameMap, width: 867 })

  await page.setViewportSize(PHONE)
  await expect.poll(sizes).toEqual({ ...sameMap, width: 343 })
  await expectView(page, { ...firstView, widest: 'route-2' })
})
