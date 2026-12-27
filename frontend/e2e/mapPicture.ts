import { expect, type Page } from '@playwright/test'
import { madeUpRoutesReply } from '../src/api/madeUpReplies'
import type { LongitudeLatitude } from '../src/api/tripApi'
import { TILE_COLOR } from './madeUpServices'

// What the map shows, read from its picture. For the 3 made-up routes.

const MAP_PADDING_PX = 32

const { routes } = madeUpRoutesReply(3)
// A place on each route, far from the others and from its checkpoints' circles.
export const ON_ROUTES: Record<string, LongitudeLatitude> = {
  'route-1': [-93.26, 37.32],
  'route-2': [-92.29, 34.75],
  'route-3': [-94.58, 39.1],
}
// Clear of the credits too, which cover the map's bottom edge.
export const AWAY_FROM_ROUTES: LongitudeLatitude = [-88.5, 35.5]

export const map = (page: Page) => page.locator('canvas')

export type Pixel = { x: number; y: number }
type Size = { width: number; height: number }
// How the driver's view differs from one that fits every route. `fittedAt` is the map's size when
// they were fitted, if it has changed since.
export type Moved = Partial<Pixel> & { scale?: number; fittedAt?: Size }

// Where the map shows a place once every route fits in it. Web Mercator, as MapLibre draws it.
function placeOnMap(
  [longitude, latitude]: LongitudeLatitude,
  { width, height }: Size,
): Pixel {
  const flatten = ([east, north]: LongitudeLatitude): Pixel => ({
    x: (east * Math.PI) / 180,
    y: -Math.log(Math.tan(Math.PI / 4 + (north * Math.PI) / 360)),
  })
  const points = routes.flatMap((route) => route.checkpoints.flatMap(({ line }) => line.map(flatten)))
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)]
  const [left, right] = [Math.min(...xs), Math.max(...xs)]
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)]
  const scale = Math.min(
    (width - 2 * MAP_PADDING_PX) / (right - left),
    (height - 2 * MAP_PADDING_PX) / (bottom - top),
  )
  const { x, y } = flatten([longitude, latitude])
  return {
    x: width / 2 + (x - (left + right) / 2) * scale,
    y: height / 2 + (y - (top + bottom) / 2) * scale,
  }
}

// Of the 169 pixels around a place. An unselected route covers about 35 of them.
const ENOUGH_INK = 20

// Reads the picture itself: the background's colour, which routes are where they should be, and
// which one is drawn widest.
async function look(page: Page, moved: Moved = {}) {
  const size = (await map(page).boundingBox())!
  const picture = (await map(page).screenshot()).toString('base64')
  const { x: movedX = 0, y: movedY = 0, scale = 1, fittedAt = size } = moved
  // A new size and a zoom both keep the middle of the map where it is.
  const at = (place: LongitudeLatitude) => {
    const { x, y } = placeOnMap(place, fittedAt)
    return {
      x: Math.round(size.width / 2 + (x - fittedAt.width / 2) * scale + movedX),
      y: Math.round(size.height / 2 + (y - fittedAt.height / 2) * scale + movedY),
    }
  }
  const { color, ink } = await page.evaluate(
    async ({ picture, quiet, places }) => {
      const bytes = Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes]))
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')!
      canvas.drawImage(image, 0, 0)
      const [red, green, blue] = canvas.getImageData(quiet.x, quiet.y, 1, 1).data
      const color = `#${[red, green, blue].map((part) => part.toString(16).padStart(2, '0')).join('')}`
      const ink = places.map(({ x, y }) => {
        const { data } = canvas.getImageData(x - 6, y - 6, 13, 13)
        let total = 0
        for (let index = 0; index < data.length; index += 4) total += (green - data[index + 1]) / green
        return Math.round(total)
      })
      return { color, ink }
    },
    { picture, quiet: at(AWAY_FROM_ROUTES), places: Object.values(ON_ROUTES).map(at) },
  )
  const ids = Object.keys(ON_ROUTES)
  return {
    color,
    drawn: ids.filter((_id, index) => ink[index] > ENOUGH_INK),
    widest: ids[ink.indexOf(Math.max(...ink))],
  }
}

export const ALL_ROUTES = Object.keys(ON_ROUTES)
export const firstView = { color: TILE_COLOR, drawn: ALL_ROUTES, widest: 'route-1' }

export const expectView = (page: Page, view: Partial<typeof firstView>, moved?: Moved) =>
  expect.poll(() => look(page, moved)).toMatchObject(view)

// With a finger, where `tap` uses the mouse.
export async function touch(page: Page, place: LongitudeLatitude) {
  await map(page).tap({ position: placeOnMap(place, (await map(page).boundingBox())!) })
}

export async function tap(page: Page, place: LongitudeLatitude, off: Partial<Pixel> = {}) {
  const { x, y } = placeOnMap(place, (await map(page).boundingBox())!)
  await map(page).click({ position: { x: x + (off.x ?? 0), y: y + (off.y ?? 0) } })
}
