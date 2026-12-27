import type { LongitudeLatitude, TruckRoute } from '../../api/tripApi'

const REACH_PX = 22

export type Pixel = { x: number; y: number }

// How far a point is from the straight line between two others.
function distancePx(point: Pixel, start: Pixel, end: Pixel): number {
  const [across, down] = [end.x - start.x, end.y - start.y]
  const lengthSquared = across ** 2 + down ** 2
  const along = lengthSquared
    ? ((point.x - start.x) * across + (point.y - start.y) * down) / lengthSquared
    : 0
  const share = Math.min(Math.max(along, 0), 1)
  return Math.hypot(point.x - start.x - share * across, point.y - start.y - share * down)
}

// Where routes share a road, what they draw differs by less than a pixel. The selected route is on
// top there, so it wins.
const SELECTED_ADVANTAGE_PX = 1

// The nearest of the things drawn for the routes, if one is within a thumb's reach.
export function nearestInReach<Drawn extends { routeId: string; distance: number }>(
  drawn: Drawn[],
  selectedRouteId: string,
): Drawn | undefined {
  const order = ({ routeId, distance }: Drawn) =>
    distance - (routeId === selectedRouteId ? SELECTED_ADVANTAGE_PX : 0)
  return drawn
    .filter(({ distance }) => distance <= REACH_PX)
    .sort((a, b) => order(a) - order(b))[0]
}

// The route drawn nearest a tap, if one is within a thumb's reach.
export function nearestRoute(
  routes: TruckRoute[],
  selectedRouteId: string,
  tap: Pixel,
  toPixel: (place: LongitudeLatitude) => Pixel,
): TruckRoute | undefined {
  const lines = routes.map((route) => {
    const distances = route.checkpoints.flatMap(({ line }) => {
      const pixels = line.map(toPixel)
      return pixels.slice(1).map((end, index) => distancePx(tap, pixels[index], end))
    })
    return { route, routeId: route.id, distance: Math.min(...distances) }
  })
  return nearestInReach(lines, selectedRouteId)?.route
}
