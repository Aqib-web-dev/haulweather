import { madeUpRoutesReply } from '../../api/madeUpReplies'
import type { LongitudeLatitude, TruckRoute } from '../../api/tripApi'
import { nearestCheckpoint } from './nearestCheckpoint'

const [template] = madeUpRoutesReply(1).routes

// Here one degree is one pixel, so the places below are in pixels.
const toPixel = ([x, y]: LongitudeLatitude) => ({ x, y })

function route(id: string, ...places: LongitudeLatitude[]): TruckRoute {
  const checkpoints = places.map(([longitude, latitude]) => ({
    ...template.checkpoints[0],
    longitude,
    latitude,
  }))
  return { ...template, id, checkpoints }
}

const upper = route('upper', [0, 0], [100, 0])
const lower = route('lower', [0, 50], [100, 50])

const nearest = (x: number, y: number, routes = [upper, lower], selectedRouteId = 'upper') =>
  nearestCheckpoint(routes, selectedRouteId, { x, y }, toPixel)

test('reaches 22 px in every direction, and not 23', () => {
  const found = { routeId: 'upper', index: 1 }
  for (const [x, y] of [[1, 0], [-1, 0], [0, -1], [0.6, -0.8], [-0.6, 0.8]]) {
    expect(nearest(100 + 22 * x, 22 * y)).toEqual(found)
    expect(nearest(100 + 23 * x, 23 * y)).toBeUndefined()
  }
})

test('names the nearest one by its route and its place in the list', () => {
  const close = route('close', [0, 0], [10, 0], [20, 0])
  expect(nearest(12, 0, [close])).toEqual({ routeId: 'close', index: 1 })
  expect(nearest(16, 0, [close])).toEqual({ routeId: 'close', index: 2 })
  // Of another route than the selected one.
  expect(nearest(99, 45)).toEqual({ routeId: 'lower', index: 1 })
})

test('measures on the screen, however far the map is zoomed in', () => {
  const zoomedIn = ([x, y]: LongitudeLatitude) => ({ x: x * 10, y: y * 10 })
  const tap = (x: number) => nearestCheckpoint([upper], 'upper', { x, y: 0 }, zoomedIn)
  expect(tap(1022)).toEqual({ routeId: 'upper', index: 1 })
  expect(tap(1023)).toBeUndefined()
})

test("picks the selected route's when two are equally near", () => {
  const same = route('same', [0, 0], [100, 0])
  for (const routes of [[upper, same], [same, upper]]) {
    expect(nearest(105, 5, routes, 'upper')).toEqual({ routeId: 'upper', index: 1 })
    expect(nearest(105, 5, routes, 'same')).toEqual({ routeId: 'same', index: 1 })
  }
})

// Where routes share a road, their checkpoints can be a hair apart.
test("treats less than a pixel as equally near, but not more", () => {
  const nearby = route('nearby', [0, 0.9])
  const further = route('further', [0, 2])
  expect(nearest(0, 10, [nearby, upper], 'upper')).toEqual({ routeId: 'upper', index: 0 })
  expect(nearest(0, 10, [further, upper], 'upper')).toEqual({ routeId: 'further', index: 0 })
})
