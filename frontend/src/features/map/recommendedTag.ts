import { Marker, type LngLatBounds } from 'maplibre-gl'
import type { Checkpoint } from '../../api/tripApi'
import { ROUTE_OUTLINE_COLOR } from '../../common/levels'

// Clear of the line. A circle is drawn in real miles, so on a short trip or zoomed in it can reach
// under the tag.
const GAP_PX = 12

// Beside the checkpoint, where it doesn't hide the levels of the road there. `bounds` are those of
// every route.
export function recommendedTag(checkpoint: Checkpoint, bounds: LngLatBounds): Marker {
  const { latitude, longitude, line } = checkpoint
  const [startEast, startNorth] = line[0]
  const [endEast, endNorth] = line.at(-1)!
  const goesUpToTheEast = (endEast - startEast) * (endNorth - startNorth) > 0
  // Towards the middle of the map, whose edge would cut it off.
  const isEastOfIt = longitude < (bounds.getWest() + bounds.getEast()) / 2
  // The map's own credits are along the bottom.
  const isNearBottom = latitude < bounds.getSouth() + (bounds.getNorth() - bounds.getSouth()) / 6
  // A road going up to the east leaves room above to its west and below to its east.
  const isBelowIt = isEastOfIt === goesUpToTheEast && !isNearBottom

  const element = document.createElement('div')
  element.textContent = 'Recommended'
  // The headline has already said it.
  element.ariaHidden = 'true'
  Object.assign(element.style, {
    padding: '2px 6px',
    borderRadius: '4px',
    color: '#fff',
    backgroundColor: ROUTE_OUTLINE_COLOR,
    font: 'bold 12px/16px Roboto, Helvetica, Arial, sans-serif',
    // Taps and drags go through to the map.
    pointerEvents: 'none',
  })
  return new Marker({
    element,
    anchor: `${isBelowIt ? 'top' : 'bottom'}-${isEastOfIt ? 'left' : 'right'}`,
    offset: [0, isBelowIt ? GAP_PX : -GAP_PX],
  }).setLngLat([longitude, latitude])
}
