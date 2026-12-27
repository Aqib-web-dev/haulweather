import { expect, type Page } from '@playwright/test'
import { madeUpRoutesReply } from '../src/api/madeUpReplies'
import type { LongitudeLatitude } from '../src/api/tripApi'
import { LEVELS } from '../src/common/levels'
import { TILE_COLOR } from './madeUpServices'

// What the map shows, read from its picture. For the 3 made-up routes.

const MAP_PADDING_PX = 32
// Where the map's credits take two lines.
const NARROW_MAP_BOTTOM_PADDING_PX = 56
const isNarrow = (width: number) => width < 340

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
  const bottomPadding = isNarrow(width) ? NARROW_MAP_BOTTOM_PADDING_PX : MAP_PADDING_PX
  const scale = Math.min(
    (width - 2 * MAP_PADDING_PX) / (right - left),
    (height - MAP_PADDING_PX - bottomPadding) / (bottom - top),
  )
  const { x, y } = flatten([longitude, latitude])
  return {
    x: width / 2 + (x - (left + right) / 2) * scale,
    y: (height + MAP_PADDING_PX - bottomPadding) / 2 + (y - (top + bottom) / 2) * scale,
  }
}

// Where a place is on the map now. A new size and a zoom both keep the middle of the map where it
// is.
export async function pixelOf(
  page: Page,
  place: LongitudeLatitude,
  moved: Moved = {},
): Promise<Pixel> {
  const size = (await map(page).boundingBox())!
  const { x: movedX = 0, y: movedY = 0, scale = 1, fittedAt = size } = moved
  const { x, y } = placeOnMap(place, fittedAt)
  return {
    x: size.width / 2 + (x - fittedAt.width / 2) * scale + movedX,
    y: size.height / 2 + (y - fittedAt.height / 2) * scale + movedY,
  }
}

// The colours, such as "#1a1a1a", in a square around each place, read from one picture of the map.
async function colorsAround(
  page: Page,
  places: LongitudeLatitude[],
  reach: number,
  moved?: Moved,
): Promise<string[][]> {
  const picture = (await map(page).screenshot()).toString('base64')
  const pixels = await Promise.all(places.map((place) => pixelOf(page, place, moved)))
  return page.evaluate(
    async ({ picture, pixels, reach }) => {
      const bytes = Uint8Array.from(atob(picture), (letter) => letter.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes]))
      const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')!
      canvas.drawImage(image, 0, 0)
      const side = 2 * reach + 1
      return pixels.map(({ x, y }) => {
        const [left, top] = [Math.round(x) - reach, Math.round(y) - reach]
        const { data } = canvas.getImageData(left, top, side, side)
        return Array.from({ length: side * side }, (_, index) => {
          const bands = [...data.slice(4 * index, 4 * index + 3)]
          return `#${bands.map((band) => band.toString(16).padStart(2, '0')).join('')}`
        })
      })
    },
    { picture, pixels, reach },
  )
}

// How many pixels of each level's colour are in a square around each place. Nothing is mixed into
// the middle of a line or a circle, so its colour is exact there.
export async function levelPixels(
  page: Page,
  places: LongitudeLatitude[],
  reach: number,
  moved?: Moved,
) {
  const squares = await colorsAround(page, places, reach, moved)
  return squares.map((colors) => {
    const counts: Record<string, number> = {}
    for (const [level, { color }] of Object.entries(LEVELS)) {
      const count = colors.filter((each) => each === color).length
      if (count) counts[level] = count
    }
    return counts
  })
}

const bandsOf = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))

// Of the 169 pixels around a place. An unselected route covers about 35 of them.
const ENOUGH_INK = 20

// Reads the picture itself: the background's colour, which routes are where they should be, and
// which one is drawn widest.
async function look(page: Page, moved?: Moved) {
  const places = [AWAY_FROM_ROUTES, ...Object.values(ON_ROUTES)]
  const [quiet, ...squares] = await colorsAround(page, places, 6, moved)
  const color = quiet[(quiet.length - 1) / 2]
  const background = bandsOf(color)
  // Every level's colour is further than this from every background, so none counts more.
  const isInk = (each: string) =>
    bandsOf(each).some((band, index) => Math.abs(band - background[index]) > 60)
  const ink = squares.map((colors) => colors.filter(isInk).length)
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
  await map(page).tap({ position: await pixelOf(page, place) })
}

export async function tap(page: Page, place: LongitudeLatitude, off: Partial<Pixel> = {}) {
  const { x, y } = await pixelOf(page, place)
  await map(page).click({ position: { x: x + (off.x ?? 0), y: y + (off.y ?? 0) } })
}

export async function loseAndRestoreGraphics(page: Page) {
  await map(page).evaluate(async (canvas: HTMLCanvasElement) => {
    const graphics = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    const isLost = new Promise((resolve) => canvas.addEventListener('webglcontextlost', resolve))
    graphics.loseContext()
    await isLost
    await new Promise((resolve) => setTimeout(resolve))
    graphics.restoreContext()
  })
}

// Until everything is drawn: the map has loaded, and half a second changes nothing in its picture.
export async function waitForMap(page: Page) {
  await expect(map(page)).toBeVisible()
  await expect(page.getByText('Loading the map…')).toHaveCount(0)
  let last = ''
  await expect
    .poll(
      async () => {
        const before = last
        last = (await map(page).screenshot()).toString('base64')
        return last === before
      },
      { intervals: [500] },
    )
    .toBe(true)
}
