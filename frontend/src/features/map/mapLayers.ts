import type { Feature, Geometry, Polygon } from 'geojson'
import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSourceSpecification,
  LayerSpecification,
  LineLayerSpecification,
  StyleSpecification,
} from 'maplibre-gl'
import type { Checkpoint, TruckRoute, Weather } from '../../api/tripApi'
import { LEVELS, ROUTE_OUTLINE_COLOR } from '../../common/levels'

// Only the types come from MapLibre, so nothing here loads the map code.

// The same as the back end's, from an Earth radius of 3,958.8 miles.
const MILES_PER_DEGREE = 69.094
const CIRCLE_CORNERS = 32

// Pixels when zoomed out (zoom 3 and below) and zoomed in (zoom 6 and above).
type LineWidths = [zoomedOut: number, zoomedIn: number]
const SELECTED = { line: [1.2, 4], withOutline: [2.5, 7] } satisfies Record<string, LineWidths>
const OTHERS = { line: [0.8, 2.5], withOutline: [1.8, 4.5] } satisfies Record<string, LineWidths>

export type TripOnMap = {
  routes: TruckRoute[]
  selectedRouteId: string
  intervalMiles: number
  // The heatmap's.
  spacingDegrees: number
}

// Each shape's own colour once TripMap has set it, and grey until then.
const LEVEL_COLOR: ExpressionSpecification = [
  'coalesce',
  ['feature-state', 'color'],
  LEVELS.unknown.color,
]

// The id is the checkpoint's place among those of every route, in order. Its line piece and its
// circle share it. A place on the map can't be used, because two checkpoints can be at the same one.
function checkpointFeatures(
  routes: TruckRoute[],
  drawShape: (checkpoint: Checkpoint) => Geometry,
): GeoJSONSourceSpecification {
  const features = routes
    .flatMap((route) => route.checkpoints.map((checkpoint) => ({ route, checkpoint })))
    .map(({ route, checkpoint }, id): Feature => ({
      type: 'Feature',
      id,
      properties: { route_id: route.id },
      geometry: drawShape(checkpoint),
    }))
  return { type: 'geojson', data: { type: 'FeatureCollection', features } }
}

// The colour of each of those shapes, by its id.
export function shapeColors(routes: TruckRoute[], weather: Weather): string[] {
  return routes.flatMap(({ id, checkpoints }) => {
    const scored = weather.routes.find((route) => route.id === id)?.checkpoints
    return checkpoints.map((_checkpoint, index) => LEVELS[scored?.[index]?.level ?? 'unknown'].color)
  })
}

// Round on the ground, so it is drawn as a shape. MapLibre's own circles are sized in pixels.
function circle(
  { longitude, latitude }: Checkpoint,
  intervalMiles: number,
  spacingDegrees: number,
): Polygon {
  // Degrees of longitude get narrower to the north, so a square is narrower than it is tall.
  const narrowing = Math.cos((latitude * Math.PI) / 180)
  const squareMiles = spacingDegrees * MILES_PER_DEGREE * narrowing
  const radiusDegrees = Math.min(intervalMiles, squareMiles) / 2 / MILES_PER_DEGREE
  const ring = Array.from({ length: CIRCLE_CORNERS }, (_, corner) => {
    const angle = (corner / CIRCLE_CORNERS) * 2 * Math.PI
    return [
      longitude + (radiusDegrees / narrowing) * Math.cos(angle),
      latitude + radiusDegrees * Math.sin(angle),
    ]
  })
  return { type: 'Polygon', coordinates: [[...ring, ring[0]]] }
}

function routeLine(
  id: string,
  filter: FilterSpecification,
  color: DataDrivenPropertyValueSpecification<string>,
  [zoomedOut, zoomedIn]: LineWidths,
): LineLayerSpecification {
  return {
    id,
    type: 'line',
    source: 'route-lines',
    filter,
    // Round ends fill the gap where two pieces meet at a bend.
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': color,
      'line-width': ['interpolate', ['linear'], ['zoom'], 3, zoomedOut, 6, zoomedIn],
    },
  }
}

// The selected route's outline and line both come after the others, so nothing covers them.
function routeLayers(selectedRouteId: string): LayerSpecification[] {
  const isSelected: FilterSpecification = ['==', ['get', 'route_id'], selectedRouteId]
  const isOther: FilterSpecification = ['!', isSelected]
  return [
    routeLine('other-routes-outline', isOther, ROUTE_OUTLINE_COLOR, OTHERS.withOutline),
    routeLine('other-routes', isOther, LEVEL_COLOR, OTHERS.line),
    routeLine('selected-route-outline', isSelected, ROUTE_OUTLINE_COLOR, SELECTED.withOutline),
    routeLine('selected-route', isSelected, LEVEL_COLOR, SELECTED.line),
  ]
}

// OpenFreeMap's tiles keep every road in this layer, whatever a style calls its own layers.
const isRoad = (layer: LayerSpecification) =>
  'source-layer' in layer && layer['source-layer'] === 'transportation'

const isName = (layer: LayerSpecification) => layer.type === 'symbol'

const OUR_SOURCES = ['route-lines', 'checkpoint-circles']

// Whether an error is about something we draw, not about the background.
export const isOurSource = (sourceId: string) => OUR_SOURCES.includes(sourceId)

// The background with the trip drawn on it: circles under the roads, and routes over everything
// but the names. Names are moved to the top, because a style can put some below its roads.
export function buildMapStyle(background: StyleSpecification, trip: TripOnMap): StyleSpecification {
  const { routes, selectedRouteId, intervalMiles, spacingDegrees } = trip
  const names = background.layers.filter(isName)
  const shapes = background.layers.filter((layer) => !isName(layer))
  const firstRoad = shapes.findIndex(isRoad)
  const roadsStart = firstRoad === -1 ? shapes.length : firstRoad

  return {
    ...background,
    sources: {
      ...background.sources,
      'route-lines': checkpointFeatures(routes, ({ line }) => ({
        type: 'LineString',
        coordinates: line,
      })),
      'checkpoint-circles': checkpointFeatures(routes, (checkpoint) =>
        circle(checkpoint, intervalMiles, spacingDegrees),
      ),
    },
    layers: [
      ...shapes.slice(0, roadsStart),
      {
        id: 'checkpoint-circles',
        type: 'fill',
        source: 'checkpoint-circles',
        // The selected route's on top, so the circle that shows is the one a tap opens.
        layout: { 'fill-sort-key': ['case', ['==', ['get', 'route_id'], selectedRouteId], 1, 0] },
        paint: { 'fill-color': LEVEL_COLOR },
      },
      ...shapes.slice(roadsStart),
      ...routeLayers(selectedRouteId),
      ...names,
    ],
  }
}
