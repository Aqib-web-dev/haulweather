import type { LongitudeLatitude, TruckRoute } from '../../api/tripApi'
import type { CheckpointPlace } from '../trip/tripSlice'
import { nearestInReach, type Pixel } from './nearestRoute'

// The checkpoint nearest a tap, measured to its centre, if one is within a thumb's reach.
export function nearestCheckpoint(
  routes: TruckRoute[],
  selectedRouteId: string,
  tap: Pixel,
  toPixel: (place: LongitudeLatitude) => Pixel,
): CheckpointPlace | undefined {
  const checkpoints = routes.flatMap(({ id: routeId, checkpoints }) =>
    checkpoints.map(({ longitude, latitude }, index) => {
      const { x, y } = toPixel([longitude, latitude])
      return { routeId, index, distance: Math.hypot(tap.x - x, tap.y - y) }
    }),
  )
  const nearest = nearestInReach(checkpoints, selectedRouteId)
  return nearest && { routeId: nearest.routeId, index: nearest.index }
}
