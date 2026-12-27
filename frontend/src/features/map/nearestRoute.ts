import type { LongitudeLatitude, TruckRoute } from '../../api/tripApi'

const REACH_PX = 22

type Pixel = { x: number; y: number }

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

// The route drawn nearest a tap, if one is within a thumb's reach.
export function nearestRoute(
  routes: TruckRoute[],
  selectedRouteId: string,
  tap: Pixel,
  toPixel: (place: LongitudeLatitude) => Pixel,
): TruckRoute | undefined {
  const nearest = routes
    .map((route) => {
      const distances = route.checkpoints.flatMap(({ line }) => {
        const pixels = line.map(toPixel)
        return pixels.slice(1).map((end, index) => distancePx(tap, pixels[index], end))
      })
      // Where routes share a road, their lines differ by less than a pixel. The selected one is
      // on top there, so it stays selected.
      const isSelected = route.id === selectedRouteId
      return { route, distance: Math.min(...distances), order: isSelected ? -1 : 0 }
    })
    .filter(({ distance }) => distance <= REACH_PX)
    .sort((a, b) => a.distance + a.order - (b.distance + b.order))
  return nearest[0]?.route
}
