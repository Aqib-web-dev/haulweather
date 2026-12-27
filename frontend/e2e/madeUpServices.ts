import { expect, test as base, type Page, type Route } from '@playwright/test'
import { madeUpHeatmapReply, madeUpWeatherReply } from '../src/api/madeUpReplies'

// Made-up replies for the browser tests: nothing here reaches a real service.
const places = {
  dall: { label: 'Dallas, TX', latitude: 32.77, longitude: -96.79, state_code: 'TX' },
  chic: { label: 'Chicago, IL', latitude: 41.88, longitude: -87.63, state_code: 'IL' },
}

// The style's own colour shows wherever a tile is missing.
export const STYLE_COLOR = '#e8e0d0'
// The colour of tile.png.
export const TILE_COLOR = '#c8e1f0'

// Like OpenFreeMap's, it has its own view, which must not move ours.
export const madeUpStyle = {
  version: 8,
  center: [0, 0],
  zoom: 1,
  sources: { openmaptiles: { type: 'raster', url: 'https://tiles.openfreemap.org/planet' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': STYLE_COLOR } },
    { id: 'tiles', type: 'raster', source: 'openmaptiles' },
  ],
}

const tileList = {
  tilejson: '3.0.0',
  tiles: ['https://tiles.openfreemap.org/planet/{z}/{x}/{y}.png'],
  attribution:
    '<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}

type Answer = (route: Route) => unknown
type Background = { style: Answer; tileList: Answer; tile: Answer }

export const failing: Answer = (route) => route.fulfill({ status: 500 })

// `background` is what OpenFreeMap answers. A test can change it at any time.
export const test = base.extend<{ background: Background }>({
  background: [
    async ({ page }, use) => {
      const unexpected: string[] = []
      const background: Background = {
        style: (route) => route.fulfill({ json: madeUpStyle }),
        tileList: (route) => route.fulfill({ json: tileList }),
        tile: (route) => route.fulfill({ path: 'e2e/tile.png' }),
      }
      // Playwright asks the last matching one first, so this gets only what nothing else answers.
      await page.route('**/*', (route) => {
        const { hostname, pathname } = new URL(route.request().url())
        if (hostname === 'localhost' && !pathname.startsWith('/api/')) return route.continue()
        unexpected.push(route.request().url())
        return route.abort()
      })
      await page.route('**/api/places?*', (route) => {
        const text = new URL(route.request().url()).searchParams.get('text') as keyof typeof places
        return route.fulfill({ json: { places: places[text] ? [places[text]] : [] } })
      })
      await page.route('**/api/weather', (route) =>
        route.fulfill({ json: madeUpWeatherReply(route.request().postDataJSON().routes) }),
      )
      await page.route('**/api/heatmap', (route) =>
        route.fulfill({ json: madeUpHeatmapReply(route.request().postDataJSON()) }),
      )
      await page.route('https://tiles.openfreemap.org/**', (route) => {
        const { pathname } = new URL(route.request().url())
        if (pathname === '/styles/positron') return background.style(route)
        return pathname === '/planet' ? background.tileList(route) : background.tile(route)
      })
      await use(background)
      expect(unexpected).toEqual([])
    },
    { auto: true },
  ],
})

export async function planTrip(page: Page) {
  // Emptied first, because the form is filled in again when a test loads the page a second time.
  await page.getByRole('combobox', { name: 'From' }).fill('')
  await page.getByRole('combobox', { name: 'To' }).fill('')
  await page.getByRole('combobox', { name: 'From' }).fill('dall')
  await page.getByRole('option', { name: 'Dallas, TX' }).click()
  await page.getByRole('combobox', { name: 'To' }).fill('chic')
  await page.getByRole('option', { name: 'Chicago, IL' }).click()
  await page.getByLabel('Departure').fill('2026-12-28T14:20')
  await page.getByRole('textbox', { name: 'Load' }).fill('42000')
  await page.getByRole('textbox', { name: 'Load' }).press('Enter')
}

export const overflowPx = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

// For a person to look at, in the test's own folder under test-results. Playwright empties it on
// the next run.
export const takePicture = (page: Page, name: string) =>
  page.screenshot({ path: base.info().outputPath(`${name}.png`) })
