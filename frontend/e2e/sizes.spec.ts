import { expect, type Page } from '@playwright/test'
import { madeUpRecommendedReply, madeUpRoutesReply } from '../src/api/madeUpReplies'
import type { RoutesReply, Weather } from '../src/api/tripApi'
import {
  BIG_TRIP_INTERVAL_MILES,
  bigTrip,
  DENVER_SALT_LAKE_CITY,
  LOS_ANGELES_NEW_YORK,
} from './bigTrip'
import { cutOff } from './cutOff'
import { overflowPx, planTrip, takePicture, test } from './madeUpServices'
import { tap, waitForMap } from './mapPicture'

const LONG_PLACE = '12345 Old Settlers and Fort Worth Interstate Frontage Road North, Dallas, TX 75201'
const SIZES = [
  { width: 375, height: 667 },
  { width: 1280, height: 800 },
]

const from = (page: Page) => page.getByRole('combobox', { name: 'From' })
const to = (page: Page) => page.getByRole('combobox', { name: 'To' })
const load = (page: Page) => page.getByRole('textbox', { name: 'Load' })
const interval = (page: Page) => page.getByLabel('Checkpoints every')
const plan = (page: Page) => page.getByRole('button', { name: 'Plan', exact: true })
const cancel = (page: Page) => page.getByRole('button', { name: 'Cancel' })
const slider = (page: Page) => page.getByRole('slider', { name: 'Forecast time' })

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/api/places?text=dall', (route) =>
    route.fulfill({
      json: {
        places: [{ label: LONG_PLACE, latitude: 32.77, longitude: -96.79, state_code: 'TX' }],
      },
    }),
  )
})

// The controls under 44 px tall, and those whose middle is under something else.
const badControls = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = []
    const { scrollX, scrollY } = window
    const controls = document.querySelectorAll('button, input, select, a')
    for (const control of controls) {
      if (!control.checkVisibility({ visibilityProperty: true })) continue
      // The part a thumb can use, which is larger than a radio button or the slider's thumb.
      const part = control.closest('label, .MuiSlider-root, .MuiInputBase-root') ?? control
      const name = control.getAttribute('aria-label') ?? (part.textContent || control.id)
      part.scrollIntoView({ block: 'center' })
      const { x, y, width, height } = part.getBoundingClientRect()
      // Links within a line of text keep the line's height.
      if (control.tagName !== 'A' && height < 44) found.push(`${name} is ${height} px tall`)
      const top = document.elementFromPoint(x + width / 2, y + height / 2)
      if (!control.matches(':disabled') && !part.contains(top)) found.push(`${name} is covered`)
    }
    window.scrollTo(scrollX, scrollY)
    return found
  })

async function expectFits(page: Page, picture: string) {
  expect(await overflowPx(page)).toBe(0)
  expect(await cutOff(page)).toEqual([])
  expect(await badControls(page)).toEqual([])
  const { width } = page.viewportSize()!
  await page.screenshot({
    path: test.info().outputPath(`${width}-${picture}.png`),
    fullPage: true,
  })
}

for (const size of SIZES) {
  test.describe(`at ${size.width} x ${size.height} px`, () => {
    test.use({ viewport: size })

    test('everything fits from an empty form to an open card', async ({ page }) => {
      const { routes } = madeUpRoutesReply(3)
      let sendWeather = () => {}
      const isWanted = new Promise<void>((resolve) => (sendWeather = resolve))
      await page.route('**/api/routes', (route) => route.fulfill({ json: madeUpRoutesReply(3) }))
      await page.route('**/api/weather', async (route) => {
        await isWanted
        await route.fulfill({ json: madeUpRecommendedReply() })
      })
      await page.goto('/')
      await expectFits(page, '1-before-a-search')

      await planTrip(page)
      await expect(page.getByText('Checking the weather')).toBeVisible()
      await waitForMap(page)
      await expectFits(page, '2-loading')

      sendWeather()
      await expect(slider(page)).toBeEnabled()
      await waitForMap(page)
      await expectFits(page, '3-results')

      const { longitude, latitude } = routes[1].checkpoints[8]
      await tap(page, [longitude, latitude])
      await expect(page.getByRole('group', { name: 'Route 2, Mile 400' })).toBeVisible()
      await expectFits(page, '4-card-open')
    })

    // The usual made-up weather, which has No Travel miles on every route.
    test('everything fits with nothing recommended', async ({ page }) => {
      await page.route('**/api/routes', (route) => route.fulfill({ json: madeUpRoutesReply(3) }))
      await page.goto('/')
      await planTrip(page)
      await expect(slider(page)).toBeEnabled()
      await expect(page.getByText('No safe route for this departure time')).toBeVisible()
      await waitForMap(page)
      await expectFits(page, '5-nothing-recommended')
    })

    test('Clear is large enough for a thumb, and beside the text', async ({ page }) => {
      await page.goto('/')
      await from(page).fill('dall')
      await page.getByRole('option', { name: LONG_PLACE }).click()
      const clear = page.getByRole('button', { name: 'Clear' })
      const clearBox = (await clear.boundingBox())!
      expect(clearBox.width).toBeGreaterThanOrEqual(44)
      expect(clearBox.height).toBeGreaterThanOrEqual(44)
      const textBox = (await from(page).boundingBox())!
      expect(textBox.x + textBox.width).toBeLessThanOrEqual(clearBox.x)
      expect(await badControls(page)).toEqual([])
      await takePicture(page, `${size.width}-6-clear`)

      await clear.click()
      await expect(from(page)).toHaveValue('')
      await expect(from(page)).toBeFocused()
    })
  })
}

test('the whole form works with only the keyboard, and Cancel leads back to Plan', async ({
  page,
}) => {
  let trip: Record<string, unknown> = {}
  await page.route('**/api/routes', (route) => {
    trip = route.request().postDataJSON() // never answered
  })
  await page.goto('/')
  const { keyboard } = page
  await keyboard.press('Tab')
  await expect(from(page)).toBeFocused()
  await keyboard.type('dall')
  await expect(page.getByRole('option', { name: LONG_PLACE })).toBeVisible()
  await keyboard.press('ArrowDown')
  await keyboard.press('Enter')
  await expect(from(page)).toHaveValue(LONG_PLACE)

  await keyboard.press('Tab')
  await expect(to(page)).toBeFocused()
  await keyboard.type('chic')
  await expect(page.getByRole('option', { name: 'Chicago, IL' })).toBeVisible()
  await keyboard.press('ArrowDown')
  await keyboard.press('Enter')

  await keyboard.press('Tab')
  await expect(page.getByLabel('Departure')).toBeFocused()
  // Month, day, year, hour, minute, and AM or PM. After a 4-digit year it needs a push.
  await keyboard.type('12282026')
  await keyboard.press('ArrowRight')
  await keyboard.type('0220PM')
  await expect(page.getByLabel('Departure')).toHaveValue('2026-12-28T14:20')

  // Chrome stops at each part of the date and at its calendar button.
  for (let press = 0; press < 8; press += 1) {
    if (await load(page).evaluate((box) => box === document.activeElement)) break
    await keyboard.press('Tab')
  }
  await expect(load(page)).toBeFocused()
  await keyboard.type('42000')
  await keyboard.press('Tab')
  await expect(interval(page)).toBeFocused()
  await keyboard.type('10')
  await keyboard.press('Tab')
  await expect(plan(page)).toBeFocused()
  await keyboard.press('Enter')

  await expect(cancel(page)).toBeVisible()
  expect(trip).toMatchObject({
    origin: { label: LONG_PLACE },
    destination: { label: 'Chicago, IL' },
    departure_local: '2026-12-28T14:20',
    load_lb: 42_000,
    interval_miles: 10,
  })

  await keyboard.press('Tab')
  await expect(cancel(page)).toBeFocused()
  await keyboard.press('Enter')
  await expect(cancel(page)).toHaveCount(0)
  await expect(plan(page)).toBeFocused()
})

// For a person to look at: the width and outline of the lines, and whether every level can be told
// from the others. Chrome changes the colours of its own picture.
const COLOR_VISIONS = {
  normal: 'none',
  'no-red': 'protanopia',
  'no-green': 'deuteranopia',
  'no-blue': 'tritanopia',
} as const

test.describe('at 390 px, as sharp as a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 })

  for (const { name, shape } of [
    { name: 'los-angeles-new-york', shape: LOS_ANGELES_NEW_YORK },
    { name: 'denver-salt-lake-city', shape: DENVER_SALT_LAKE_CITY },
  ]) {
    test(`pictures of ${name} in each kind of colour vision`, async ({ page, context }) => {
      const { routesReply, weather, heatmap } = bigTrip(shape)
      await answerWith(page, routesReply, weather)
      await page.route('**/api/heatmap', (route) => route.fulfill({ json: heatmap }))
      await page.goto('/')
      await interval(page).selectOption(String(BIG_TRIP_INTERVAL_MILES))
      await planTrip(page)
      await expect(slider(page)).toBeEnabled()
      await waitForMap(page)
      // Every level is somewhere, and so is Unknown.
      expect(new Set(heatmap.grid.overall.map(([digit]) => digit)).size).toBe(6)
      await page.getByRole('region', { name: 'Map', exact: true }).evaluate((area) => {
        area.scrollIntoView({ block: 'start' })
      })

      const browser = await context.newCDPSession(page)
      for (const [vision, type] of Object.entries(COLOR_VISIONS)) {
        await browser.send('Emulation.setEmulatedVisionDeficiency', { type })
        await takePicture(page, `390-${name}-${vision}`)
      }
    })
  }
})

async function answerWith(page: Page, routesReply: RoutesReply, weather: Weather) {
  await page.route('**/api/routes', (route) => route.fulfill({ json: routesReply }))
  await page.route('**/api/weather', (route) => route.fulfill({ json: weather }))
}
