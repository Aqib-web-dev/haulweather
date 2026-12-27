import { madeUpRoutesReply, madeUpWeatherReply } from '../src/api/madeUpReplies'
import type { Heatmap, LongitudeLatitude, RoutesReply, Weather } from '../src/api/tripApi'
import { LEVEL_OF_DIGIT } from '../src/common/levels'

// Made-up trips with the shape and size of real ones. The roads and the weather are invented, and
// only the texts that show the distance are changed to match.

type Shape = {
  start: LongitudeLatitude
  end: LongitudeLatitude
  // The turns of each of the 3 routes.
  bends: LongitudeLatitude[][]
  miles: number
  drivingHours: number
  spacingDegrees: number
}

export const LOS_ANGELES_NEW_YORK: Shape = {
  start: [-118.24, 34.05],
  end: [-74.0, 40.71],
  bends: [
    [[-111.9, 40.7], [-96, 41.2], [-87.6, 41.6]],
    [[-111.6, 35.2], [-97.5, 35.5], [-90, 35.1], [-80, 37.3]],
    [[-106.5, 38.9], [-94.6, 39.1], [-83, 40]],
  ],
  miles: 2800,
  drivingHours: 44,
  spacingDegrees: 0.4,
}
export const DENVER_SALT_LAKE_CITY: Shape = {
  start: [-104.99, 39.74],
  end: [-111.89, 40.76],
  bends: [
    [[-105, 41.1], [-109.2, 41.6]],
    [[-106.8, 39.6], [-109.5, 39], [-111, 39.6]],
    [[-106.9, 40.5], [-109.5, 40.4]],
  ],
  miles: 520,
  drivingHours: 9,
  spacingDegrees: 0.2,
}

export const BIG_TRIP_INTERVAL_MILES = 10
const POINTS_IN_A_LINE = 16
// Further than the real 25 miles, so that the longest trip has about 1,000 squares.
const REACH_DEGREES = 0.6

const distance = ([x, y]: LongitudeLatitude, [toX, toY]: LongitudeLatitude) =>
  Math.hypot(toX - x, toY - y)

// The place at a share of the way along some corners, from 0 to 1.
function placeAlong(corners: LongitudeLatitude[], share: number): LongitudeLatitude {
  const legs = corners.slice(1).map((corner, index) => distance(corners[index], corner))
  let left = Math.min(Math.max(share, 0), 1) * legs.reduce((total, leg) => total + leg, 0)
  let leg = 0
  while (leg < legs.length - 1 && left > legs[leg]) {
    left -= legs[leg]
    leg += 1
  }
  const [[x, y], [toX, toY]] = [corners[leg], corners[leg + 1]]
  const part = left / legs[leg]
  // Small bends, as a real road has, but none at the ends.
  const length = distance(corners[0], corners[corners.length - 1])
  const bend = (length / 1500) * Math.sin(share * 400) * Math.min(1, 50 * share * (1 - share))
  return [x + (toX - x) * part, y + (toY - y) * part + bend]
}

// Storms that move east. Every level is somewhere, and a few places are unknown.
function levelDigit([longitude, latitude]: LongitudeLatitude, hour: number, width: number) {
  const across = longitude / width + hour / 300
  const wave =
    Math.sin(across * 11 + latitude / 3) + 0.35 * Math.sin(latitude * 2 + across * 23)
  if (wave < -1.2) return 0
  return Math.min(5, Math.max(1, Math.round(1.2 + (wave + 0.6) * 2.2)))
}

export function bigTrip({ start, end, bends, miles, drivingHours, spacingDegrees }: Shape) {
  const reply = madeUpRoutesReply(3)
  const count = miles / BIG_TRIP_INTERVAL_MILES + 1
  const width = Math.abs(end[0] - start[0])

  const routes = reply.routes.map((route, routeIndex) => {
    const corners = [start, ...bends[routeIndex], end]
    const at = (checkpoint: number) => placeAlong(corners, checkpoint / (count - 1))
    const checkpoints = Array.from({ length: count }, (_, index) => {
      const [longitude, latitude] = at(index)
      const line = Array.from({ length: POINTS_IN_A_LINE + 1 }, (_, point) =>
        at(index - 0.5 + point / POINTS_IN_A_LINE),
      )
      const mile = index * BIG_TRIP_INTERVAL_MILES
      const mile_text = `Mile ${mile.toLocaleString('en-US')}`
      return { ...route.checkpoints[0], mile, mile_text, longitude, latitude, line }
    })
    return {
      ...route,
      distance_text: `${miles.toLocaleString('en-US')} miles`,
      checkpoints,
      truck_positions: Array.from({ length: 49 }, (_, hour) =>
        placeAlong(corners, hour / drivingHours),
      ),
    }
  })

  const nearRoutes = new Map<string, LongitudeLatitude>()
  const reachSteps = Math.ceil(REACH_DEGREES / spacingDegrees)
  for (const { longitude, latitude } of routes.flatMap(({ checkpoints }) => checkpoints)) {
    const column = Math.round(longitude / spacingDegrees)
    const row = Math.round(latitude / spacingDegrees)
    for (let across = -reachSteps; across <= reachSteps; across += 1) {
      for (let up = -reachSteps; up <= reachSteps; up += 1) {
        const point: LongitudeLatitude = [
          (column + across) * spacingDegrees,
          (row + up) * spacingDegrees,
        ]
        if (distance(point, [longitude, latitude]) <= REACH_DEGREES) {
          nearRoutes.set(`${column + across} ${row + up}`, point)
        }
      }
    }
  }
  const points = [...nearRoutes.values()]

  const routesReply: RoutesReply = {
    ...reply,
    routes,
    heatmap_grid: {
      spacing_degrees: spacingDegrees,
      is_approximate: spacingDegrees > 0.2,
      points,
    },
  }
  const base = madeUpWeatherReply(routes)
  const weather: Weather = {
    ...base,
    routes: base.routes.map((route, routeIndex) => ({
      ...route,
      checkpoints: route.checkpoints.map((checkpoint, index) => {
        const { longitude, latitude } = routes[routeIndex].checkpoints[index]
        const hour = (drivingHours * index) / (count - 1)
        const level = LEVEL_OF_DIGIT[levelDigit([longitude, latitude], hour, width)]
        return { ...checkpoint, level }
      }),
    })),
  }
  const digits = (place: LongitudeLatitude) =>
    Array.from({ length: 49 }, (_, hour) => levelDigit(place, hour, width)).join('')
  const everyButton = (places: LongitudeLatitude[]) => {
    const levels = places.map(digits)
    return { overall: levels, wind: levels, rain: levels, snow: levels }
  }
  const heatmap: Heatmap = {
    status: 'done',
    grid: everyButton(points),
    checkpoints: everyButton(
      routes.flatMap(({ checkpoints }) =>
        checkpoints.map(({ longitude, latitude }): LongitudeLatitude => [longitude, latitude]),
      ),
    ),
  }
  return { routesReply, weather, heatmap }
}
