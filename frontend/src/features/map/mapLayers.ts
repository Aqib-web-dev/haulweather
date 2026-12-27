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
import type {
  Checkpoint,
  HeatmapGrid,
  LongitudeLatitude,
  TruckRoute,
  Weather,
} from '../../api/tripApi'
import { LEVEL_OF_DIGIT, LEVELS, ROUTE_OUTLINE_COLOR } from '../../common/levels'

// Only the types come from MapLibre, so nothing here loads the map code.

// The same as the back end's, from an Earth radius of 3,958.8 miles.
const MILES_PER_DEGREE = 69.094
const CIRCLE_CORNERS = 32

// Pixels when zoomed out (zoom 3 and below) and zoomed in (zoom 6 and above).
type LineWidths = [zoomedOut: number, zoomedIn: number]
const SELECTED = {
  line: [1.2, 4],
  withOutline: [2.5, 7],
  withEdge: [3.3, 8.6],
} satisfies Record<string, LineWidths>
const OTHERS = {
  line: [0.8, 2.5],
  withOutline: [1.8, 4.5],
  withEdge: [2.6, 6.1],
} satisfies Record<string, LineWidths>

// Outside the dark outline, which is hard to see over No Travel's dark purple.
const EDGE_COLOR = '#ffffff'

export type TripOnMap = {
  routes: TruckRoute[]
  selectedRouteId: string
  intervalMiles: number
  heatmapGrid: HeatmapGrid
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

// The colour of each of those shapes when the truck gets there, by its id.
export function arrivalColors(routes: TruckRoute[], weather: Weather): string[] {
  return routes.flatMap(({ id, checkpoints }) => {
    const scored = weather.routes.find((route) => route.id === id)?.checkpoints
    return checkpoints.map((_checkpoint, index) => LEVELS[scored?.[index]?.level ?? 'unknown'].color)
  })
}

// The colour of each place of the heatmap, by its place in the list. Hour 0 is the departure.
export const colorsAtHour = (digits: string[], hour: number) =>
  digits.map((levels) => LEVELS[LEVEL_OF_DIGIT[Number(levels[hour])] ?? 'unknown'].color)

// The id is the point's place in the grid.
function gridSquares({ points, spacing_degrees }: HeatmapGrid): GeoJSONSourceSpecification {
  const features = points.map(
    (point, id): Feature => ({
      type: 'Feature',
      id,
      properties: {},
      geometry: square(point, spacing_degrees / 2),
    }),
  )
  return { type: 'geojson', data: { type: 'FeatureCollection', features } }
}

function square([longitude, latitude]: LongitudeLatitude, half: number): Polygon {
  const [west, east] = [longitude - half, longitude + half]
  const [south, north] = [latitude - half, latitude + half]
  const ring = [
    [west, south],
    [east, south],
    [east, north],
    [west, north],
    [west, south],
  ]
  return { type: 'Polygon', coordinates: [ring] }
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

// All of the selected route comes after the others, so nothing covers it.
function routeLayers(selectedRouteId: string): LayerSpecification[] {
  const isSelected: FilterSpecification = ['==', ['get', 'route_id'], selectedRouteId]
  const isOther: FilterSpecification = ['!', isSelected]
  return [
    routeLine('other-routes-edge', isOther, EDGE_COLOR, OTHERS.withEdge),
    routeLine('other-routes-outline', isOther, ROUTE_OUTLINE_COLOR, OTHERS.withOutline),
    routeLine('other-routes', isOther, LEVEL_COLOR, OTHERS.line),
    routeLine('selected-route-edge', isSelected, EDGE_COLOR, SELECTED.withEdge),
    routeLine('selected-route-outline', isSelected, ROUTE_OUTLINE_COLOR, SELECTED.withOutline),
    routeLine('selected-route', isSelected, LEVEL_COLOR, SELECTED.line),
  ]
}

// OpenFreeMap's tiles keep every road in this layer, whatever a style calls its own layers.
const isRoad = (layer: LayerSpecification) =>
  'source-layer' in layer && layer['source-layer'] === 'transportation'

const isName = (layer: LayerSpecification) => layer.type === 'symbol'

const OUR_SOURCES = ['route-lines', 'heatmap-squares', 'checkpoint-circles']

// Whether an error is about something we draw, not about the background.
export const isOurSource = (sourceId: string) => OUR_SOURCES.includes(sourceId)

// The background with the trip drawn on it: squares and then circles under the roads, and routes
// over everything but the names. Names are moved to the top, because a style can put some below its
// roads.
export function buildMapStyle(background: StyleSpecification, trip: TripOnMap): StyleSpecification {
  const { routes, selectedRouteId, intervalMiles, heatmapGrid } = trip
  const names = background.layers.filter(isName)
  const shapes = background.layers.filter((layer) => !isName(layer))
  const firstRoad = shapes.findIndex(isRoad)
  const roadsStart = firstRoad === -1 ? shapes.length : firstRoad

  return {
    ...background,
    sources: {
      ...background.sources,
      'route-lines': {
        ...checkpointFeatures(routes, ({ line }) => ({ type: 'LineString', coordinates: line })),
        // Or MapLibre leaves out the shortest pieces when zoomed out.
        tolerance: 0,
      },
      'heatmap-squares': gridSquares(heatmapGrid),
      'checkpoint-circles': checkpointFeatures(routes, (checkpoint) =>
        circle(checkpoint, intervalMiles, heatmapGrid.spacing_degrees),
      ),
    },
    layers: [
      ...shapes.slice(0, roadsStart),
      {
        id: 'heatmap-squares',
        type: 'fill',
        source: 'heatmap-squares',
        paint: {
          // Clear until the heatmap is there, as grey would say its levels are unknown.
          'fill-color': ['coalesce', ['feature-state', 'color'], 'transparent'],
          // Or the background shows through as thin lines between the squares.
          'fill-antialias': false,
        },
      },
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
