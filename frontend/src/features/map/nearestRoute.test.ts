import { madeUpRoutesReply } from '../../api/madeUpReplies'
import type { LongitudeLatitude, TruckRoute } from '../../api/tripApi'
import { nearestRoute } from './nearestRoute'

const [template] = madeUpRoutesReply(1).routes

// Here one degree is one pixel, so the lines below are in pixels.
const toPixel = ([x, y]: LongitudeLatitude) => ({ x, y })

function route(id: string, ...pieces: LongitudeLatitude[][]): TruckRoute {
  const checkpoints = pieces.map((line) => ({ ...template.checkpoints[0], line }))
  return { ...template, id, checkpoints }
}

const upper = route('upper', [[0, 0], [50, 0]], [[50, 0], [100, 0]])
const lower = route('lower', [[0, 30], [100, 30]])
const nearestId = (x: number, y: number, routes = [upper, lower], selectedRouteId = 'upper') =>
  nearestRoute(routes, selectedRouteId, { x, y }, toPixel)?.id

test('finds the route nearest the tap, anywhere along its lines', () => {
  expect(nearestId(25, 14)).toBe('upper')
  expect(nearestId(75, 14)).toBe('upper')
  expect(nearestId(75, 17)).toBe('lower')
})

test('reaches 22 px from the line, and from its ends', () => {
  expect(nearestId(50, -22)).toBe('upper')
  expect(nearestId(50, -22.1)).toBeUndefined()
  expect(nearestId(122, 0)).toBe('upper')
  expect(nearestId(122.1, 0)).toBeUndefined()
})

test('copes with a piece that has no length', () => {
  const still = route('still', [[10, 10], [10, 10]])
  expect(nearestId(13, 14, [still])).toBe('still')
})

// Routes often share a road, where each has its own slightly different simplified line.
test('keeps the selected route where two are less than a pixel apart', () => {
  const close = route('close', [[0, 0.9], [100, 0.9]])
  expect(nearestId(50, 5, [close, upper], 'upper')).toBe('upper')
  expect(nearestId(50, 5, [upper, close], 'close')).toBe('close')
  expect(nearestId(50, -5, [upper, close], 'close')).toBe('close')
})
