import type { Feature, FeatureCollection, LineString, Polygon } from 'geojson'
import type { LineLayerSpecification, StyleSpecification } from 'maplibre-gl'
import { madeUpRoutesReply, madeUpWeatherReply } from '../../api/madeUpReplies'
import type { HeatmapGrid, LongitudeLatitude, TruckRoute } from '../../api/tripApi'
import { LEVELS } from '../../common/levels'
import { madeUpBackground } from './madeUpBackground'
import { arrivalColors, buildMapStyle, colorsAtHour, isOurSource } from './mapLayers'

const { routes, heatmap_grid: heatmapGrid } = madeUpRoutesReply(3)
const trip = { routes, selectedRouteId: 'route-2', intervalMiles: 50, heatmapGrid }
const noLayers: StyleSpecification = { version: 8, sources: {}, layers: [] }
const LEVEL_COLOR = ['coalesce', ['feature-state', 'color'], '#74787d']

const OUR_ROUTES = [
  'other-routes-edge',
  'other-routes-outline',
  'other-routes',
  'selected-route-edge',
  'selected-route-outline',
  'selected-route',
]

const layerIds = (background: StyleSpecification) =>
  buildMapStyle(background, trip).layers.map((layer) => layer.id)

function readFeatures<Shape extends LineString | Polygon>(
  style: StyleSpecification,
  sourceId: string,
): Feature<Shape>[] {
  const source = style.sources[sourceId]
  if (source?.type !== 'geojson') throw new Error(`No ${sourceId} source`)
  return (source.data as FeatureCollection<Shape>).features
}

const linePieces = (style: StyleSpecification) => readFeatures<LineString>(style, 'route-lines')

function lineLayer(id: string): LineLayerSpecification {
  const layer = buildMapStyle(madeUpBackground, trip).layers.find((each) => each.id === id)
  if (layer?.type !== 'line') throw new Error(`No ${id} line`)
  return layer
}

// One route with a checkpoint at each place, for the circles.
function routeThrough(places: LongitudeLatitude[]): TruckRoute {
  const [checkpoint] = routes[0].checkpoints
  const checkpoints = places.map(([longitude, latitude]) => ({
    ...checkpoint,
    longitude,
    latitude,
  }))
  return { ...routes[0], checkpoints }
}

const gridAt = (points: LongitudeLatitude[], spacing_degrees = 0.2): HeatmapGrid => ({
  spacing_degrees,
  is_approximate: false,
  points,
})

function circlesAt(places: LongitudeLatitude[], intervalMiles = 50, spacingDegrees = 0.2) {
  const style = buildMapStyle(noLayers, {
    routes: [routeThrough(places)],
    selectedRouteId: 'route-1',
    intervalMiles,
    heatmapGrid: gridAt([], spacingDegrees),
  })
  return readFeatures<Polygon>(style, 'checkpoint-circles')
}

function milesBetween([west, south]: number[], [east, north]: number[]): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180
  const share =
    Math.sin(radians(north - south) / 2) ** 2 +
    Math.cos(radians(south)) * Math.cos(radians(north)) * Math.sin(radians(east - west) / 2) ** 2
  return 2 * 3958.8 * Math.asin(Math.sqrt(share))
}

describe('drawing order', () => {
  test('is background, squares, circles, roads, routes, then every name', () => {
    expect(layerIds(madeUpBackground)).toEqual([
      'background',
      'water',
      'building',
      'heatmap-squares',
      'checkpoint-circles',
      'highway_casing',
      'highway_inner',
      'boundary_state',
      ...OUR_ROUTES,
      'water_name',
      'highway_name',
      'place_city',
    ])
  })

  test('has only our layers when the background has none', () => {
    expect(layerIds(noLayers)).toEqual(['heatmap-squares', 'checkpoint-circles', ...OUR_ROUTES])
  })

  test('puts our layers on top when there are no roads or names', () => {
    const layers = madeUpBackground.layers.slice(0, 2)
    expect(layerIds({ ...madeUpBackground, layers })).toEqual([
      'background',
      'water',
      'heatmap-squares',
      'checkpoint-circles',
      ...OUR_ROUTES,
    ])
  })

  test('keeps names on top when there are no roads', () => {
    const layers = madeUpBackground.layers.filter((layer) => !layer.id.startsWith('highway'))
    expect(layerIds({ ...madeUpBackground, layers })).toEqual([
      'background',
      'water',
      'building',
      'boundary_state',
      'heatmap-squares',
      'checkpoint-circles',
      ...OUR_ROUTES,
      'water_name',
      'place_city',
    ])
  })
})

test('keeps the rest of the background, and changes none of what it is given', () => {
  const before = structuredClone(madeUpBackground)
  const tripBefore = structuredClone(trip)
  const background = { ...madeUpBackground, glyphs: 'https://tiles.example/{fontstack}/{range}' }

  const style = buildMapStyle(background, trip)

  expect(style).toMatchObject({ version: 8, glyphs: background.glyphs })
  expect(style.sources.openmaptiles).toEqual(before.sources.openmaptiles)
  expect(madeUpBackground).toEqual(before)
  expect(trip).toEqual(tripBefore)
})

test("knows its own sources from the background's", () => {
  const ids = Object.keys(buildMapStyle(madeUpBackground, trip).sources)
  expect(ids.filter((id) => !isOurSource(id))).toEqual(['openmaptiles'])
})

describe('route lines', () => {
  // By default MapLibre leaves out pieces shorter than about a third of a pixel, which happens when
  // zoomed far out.
  test('has MapLibre draw the shortest pieces too', () => {
    const { sources } = buildMapStyle(noLayers, trip)
    expect(sources['route-lines']).toMatchObject({ tolerance: 0 })
  })

  test('have one piece per checkpoint, joined at the ends', () => {
    const pieces = linePieces(buildMapStyle(madeUpBackground, trip))

    for (const route of routes) {
      const own = pieces.filter((piece) => piece.properties?.route_id === route.id)
      expect(own.map((piece) => piece.geometry.coordinates)).toEqual(
        route.checkpoints.map((checkpoint) => checkpoint.line),
      )
      own.slice(1).forEach((piece, before) => {
        expect(piece.geometry.coordinates[0]).toEqual(own[before].geometry.coordinates.at(-1))
      })
    }
    expect(pieces).toHaveLength(routes.flatMap((route) => route.checkpoints).length)
  })

  test('draw the selected route last, over the others and their outlines', () => {
    const isSelected = ['==', ['get', 'route_id'], 'route-2']

    expect(OUR_ROUTES.map((id) => lineLayer(id).filter)).toEqual([
      ['!', isSelected],
      ['!', isSelected],
      ['!', isSelected],
      isSelected,
      isSelected,
      isSelected,
    ])
  })

  test.each([
    ['selected-route', 1.2, 4],
    ['selected-route-outline', 2.5, 7],
    ['selected-route-edge', 3.3, 8.6],
    ['other-routes', 0.8, 2.5],
    ['other-routes-outline', 1.8, 4.5],
    ['other-routes-edge', 2.6, 6.1],
  ])('%s is %f px wide zoomed out and %f px zoomed in', (id, zoomedOut, zoomedIn) => {
    const width = ['interpolate', ['linear'], ['zoom'], 3, zoomedOut, 6, zoomedIn]
    expect(lineLayer(id).paint?.['line-width']).toEqual(width)
  })

  test('take the colour of their level, grey until then, with a dark outline, a light edge and no gap at a bend', () => {
    expect(OUR_ROUTES.map((id) => lineLayer(id).paint?.['line-color'])).toEqual([
      '#ffffff',
      '#1f2933',
      LEVEL_COLOR,
      '#ffffff',
      '#1f2933',
      LEVEL_COLOR,
    ])
    for (const id of OUR_ROUTES) {
      expect(lineLayer(id).layout).toEqual({ 'line-cap': 'round', 'line-join': 'round' })
    }
  })
})

describe('heatmap squares', () => {
  const squaresAt = (points: LongitudeLatitude[], spacingDegrees?: number) =>
    readFeatures<Polygon>(
      buildMapStyle(noLayers, { ...trip, heatmapGrid: gridAt(points, spacingDegrees) }),
      'heatmap-squares',
    )

  test.each([0.2, 0.4])('are %f degrees wide and high, around their point', (spacingDegrees) => {
    const points: LongitudeLatitude[] = [
      [-100, 40],
      [-80.4, 25.2],
    ]
    const half = spacingDegrees / 2

    squaresAt(points, spacingDegrees).forEach(({ geometry }, index) => {
      const [longitude, latitude] = points[index]
      const [west, east] = [longitude - half, longitude + half]
      const [south, north] = [latitude - half, latitude + half]
      const ring = [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ]
      expect(geometry).toEqual({ type: 'Polygon', coordinates: [ring] })
    })
  })

  test('have their place in the grid as their number', () => {
    const squares = readFeatures<Polygon>(buildMapStyle(noLayers, trip), 'heatmap-squares')
    expect(squares.map(({ id }) => id)).toEqual(heatmapGrid.points.map((_point, index) => index))
  })

  test('are clear until they have a colour, then solid with no lines between them', () => {
    const layer = buildMapStyle(noLayers, trip).layers.find(({ id }) => id === 'heatmap-squares')

    expect(layer).toMatchObject({
      type: 'fill',
      source: 'heatmap-squares',
      paint: {
        'fill-color': ['coalesce', ['feature-state', 'color'], 'transparent'],
        'fill-antialias': false,
      },
    })
    expect(layer?.paint).not.toHaveProperty('fill-opacity')
  })
})

describe('checkpoint circles', () => {
  // Worked out by hand. One degree of latitude is 3,958.8 miles x pi / 180 = 69.094 miles, and
  // a square is as wide as its degrees x 69.094 x the cosine of the latitude. At 0.2 degrees:
  // 13.819 x 0.91355 = 12.624 at 24, x 0.79864 = 11.036 at 37 and x 0.64279 = 8.883 at 50.
  test.each([
    [10, 0.2, [10, 10, 8.883]],
    [25, 0.2, [12.624, 11.036, 8.883]],
    [50, 0.2, [12.624, 11.036, 8.883]],
    [10, 0.4, [10, 10, 10]],
    [25, 0.4, [25, 22.072, 17.765]],
    [50, 0.4, [25.248, 22.072, 17.765]],
  ])(
    'are the smaller of %i miles and a %f degree square, at 24, 37 and 50 degrees north',
    (intervalMiles, spacingDegrees, widthsMiles) => {
      const latitudes = [24, 37, 50]
      const circles = circlesAt(
        latitudes.map((latitude) => [-100, latitude]),
        intervalMiles,
        spacingDegrees,
      )

      circles.forEach(({ geometry }, index) => {
        const [ring] = geometry.coordinates
        const centre = [-100, latitudes[index]]
        for (const corner of ring) {
          expect(milesBetween(centre, corner)).toBeCloseTo(widthsMiles[index] / 2, 1)
        }
        const longitudes = ring.map(([longitude]) => longitude)
        const [west, east] = [Math.min(...longitudes), Math.max(...longitudes)]
        expect(
          milesBetween([west, latitudes[index]], [east, latitudes[index]]),
        ).toBeCloseTo(widthsMiles[index], 2)
        expect(east - west).toBeLessThanOrEqual(spacingDegrees + 1e-9)
      })
    },
  )

  test("take the colour of their level, with the selected route's on top", () => {
    const layer = buildMapStyle(noLayers, trip).layers.find(({ id }) => id === 'checkpoint-circles')

    expect(layer).toMatchObject({
      paint: { 'fill-color': LEVEL_COLOR },
      layout: { 'fill-sort-key': ['case', ['==', ['get', 'route_id'], 'route-2'], 1, 0] },
    })
  })

  test('are closed shapes that look round', () => {
    const [ring] = circlesAt([[-100, 40]])[0].geometry.coordinates

    expect(ring.at(-1)).toEqual(ring[0])
    expect(new Set(ring.map(String)).size).toBeGreaterThanOrEqual(32)
  })

  test('stay separate when two checkpoints are at the same place', () => {
    const circles = circlesAt([
      [-100, 40],
      [-100, 40],
    ])

    expect(circles).toHaveLength(2)
    expect(circles[0].geometry).toEqual(circles[1].geometry)
    expect(circles[0].id).not.toBe(circles[1].id)
  })
})

test('gives a checkpoint the same number and route on its line and its circle', () => {
  const style = buildMapStyle(madeUpBackground, trip)
  const pieces = linePieces(style)
  const circles = readFeatures<Polygon>(style, 'checkpoint-circles')

  expect(pieces.map(({ id }) => id)).toEqual(pieces.map((_piece, index) => index))
  expect(circles.map(({ id, properties }) => [id, properties])).toEqual(
    pieces.map(({ id, properties }) => [id, properties]),
  )
})

test('numbers the first routes the same when a backup is added', () => {
  const idsFor = (count: number) =>
    linePieces(buildMapStyle(noLayers, { ...trip, routes: routes.slice(0, count) })).map(
      ({ id, properties }) => `${id} ${properties?.route_id}`,
    )

  expect(idsFor(3).slice(0, idsFor(2).length)).toEqual(idsFor(2))
})

describe('the colour of each shape on arrival', () => {
  const weather = madeUpWeatherReply(routes)
  const features = linePieces(buildMapStyle(noLayers, trip))

  test('is its own level, found by its route and its place in the list', () => {
    // In another order than the routes on the map.
    const colors = arrivalColors(routes, { ...weather, routes: weather.routes.toReversed() })

    expect(colors).toHaveLength(features.length)
    let id = 0
    for (const { id: routeId } of routes) {
      const scored = weather.routes.find((route) => route.id === routeId)!
      for (const { level } of scored.checkpoints) {
        expect(features[id].properties?.route_id).toBe(routeId)
        expect(colors[id]).toBe(LEVELS[level].color)
        id += 1
      }
    }
  })

  test('is Unknown grey if the reply leaves it out', () => {
    const [first] = weather.routes
    const some = { ...weather, routes: [{ ...first, checkpoints: first.checkpoints.slice(0, 2) }] }

    const colors = arrivalColors(routes, some)

    expect(colors.slice(0, 2)).toEqual([LEVELS.low.color, LEVELS.moderate.color])
    expect(new Set(colors.slice(2))).toEqual(new Set([LEVELS.unknown.color]))
    expect(colors).toHaveLength(features.length)
  })
})

describe('the colour of each place at an hour', () => {
  const digits = [...'012345'].map((digit) => digit.padEnd(49, '1'))

  test('is the one of its digit, in the order of the reply', () => {
    expect(colorsAtHour(digits, 0)).toEqual(
      (['unknown', 'low', 'moderate', 'high', 'severe', 'no_travel'] as const).map(
        (level) => LEVELS[level].color,
      ),
    )
  })

  test.each([
    [0, 'severe'],
    [1, 'low'],
    [47, 'unknown'],
    [48, 'no_travel'],
  ] as const)('at hour %i is the digit of that hour', (hour, level) => {
    const text = `41${'2'.repeat(45)}05`
    expect(text).toHaveLength(49)
    expect(colorsAtHour([text], hour)).toEqual([LEVELS[level].color])
  })

  test('is Unknown grey if the reply leaves it out', () => {
    expect(colorsAtHour(['1'], 5)).toEqual([LEVELS.unknown.color])
  })
})
