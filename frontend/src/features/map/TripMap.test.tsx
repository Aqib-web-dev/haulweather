import { render } from '@testing-library/react'
import type * as MapLibre from 'maplibre-gl'
import { StrictMode } from 'react'
import {
  madeUpHeatmapReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpWeatherReply,
} from '../../api/madeUpReplies'
import type { HeatmapButton } from '../../api/tripApi'
import { PLAIN_STYLE } from './mapBackground'
import { arrivalColors, colorsAtHour } from './mapLayers'
import TripMap, { type TripMapProps } from './TripMap'

// Stands in for MapLibre, which can't draw in jsdom. e2e/map.spec.ts tests the real one. This is
// for what a browser test can't bring about or see.
const { maps, tags, trucks, MadeUpMap, MadeUpMarker, MadeUpError } = vi.hoisted(() => {
  type Listener = (event: unknown) => void
  const maps: MadeUpMap[] = []
  class MadeUpError extends Error {}
  class MadeUpMap {
    isRemoved = false
    styles: MapLibre.StyleSpecification[] = []
    fits = 0
    fitOptions: unknown
    width = 343 // as on a 375 px phone
    listeners: Record<string, Listener[]> = {}
    constructor(public options: { cooperativeGestures: boolean }) {
      maps.push(this)
    }
    on(type: string, listener: Listener) {
      ;(this.listeners[type] ??= []).push(listener)
    }
    once(type: string, listener: Listener) {
      this.on(type, listener)
    }
    off(type: string, listener: Listener) {
      this.listeners[type] = this.listeners[type].filter((each) => each !== listener)
    }
    fire(type: string, event: unknown) {
      this.listeners[type]?.forEach((listener) => listener(event))
    }
    setStyle(style: MapLibre.StyleSpecification) {
      this.styles.push(style)
    }
    getSource(id: string) {
      return this.styles.at(-1)?.sources[id]
    }
    // By source and id, as MapLibre keeps them.
    colors: Record<string, string[]> = {}
    colorings = 0
    setFeatureState({ source, id }: { source: string; id: number }, state: { color: string }) {
      if (!this.getSource(source)) throw new Error('Style is not done loading.')
      ;(this.colors[source] ??= [])[id] = state.color
      this.colorings += 1
    }
    getFeatureState({ source, id }: { source: string; id: number }) {
      return { color: this.colors[source]?.[id] }
    }
    // One degree is 10 pixels, with north at the top.
    project([longitude, latitude]: [number, number]) {
      return { x: (longitude + 100) * 10, y: (50 - latitude) * 10 }
    }
    fitBounds(_bounds: unknown, options: unknown) {
      this.fits += 1
      this.fitOptions = options
    }
    getContainer() {
      return { clientWidth: this.width }
    }
    remove() {
      this.isRemoved = true
    }
  }
  // The markers on a map, by kind.
  const tags: MadeUpMarker[] = []
  const trucks: MadeUpMarker[] = []
  class MadeUpMarker {
    place?: [number, number]
    map?: MadeUpMap
    onMap: MadeUpMarker[]
    constructor(public options: { element: HTMLElement; anchor: string }) {
      this.onMap = options.element.textContent === 'Recommended' ? tags : trucks
    }
    setLngLat(place: [number, number]) {
      this.place = place
      return this
    }
    addTo(map: MadeUpMap) {
      if (!this.place) throw new Error('MapLibre needs its place first')
      this.map = map
      this.onMap.push(this)
      return this
    }
    remove() {
      this.onMap.splice(this.onMap.indexOf(this), 1)
    }
  }
  return { maps, tags, trucks, MadeUpMap, MadeUpMarker, MadeUpError }
})
vi.mock('maplibre-gl', async (importOriginal) => ({
  AJAXError: MadeUpError,
  GPUInitializationError: class extends Error {},
  LngLatBounds: (await importOriginal<typeof MapLibre>()).LngLatBounds,
  Map: MadeUpMap,
  Marker: MadeUpMarker,
  setWorkerUrl: () => {},
}))

const { routes, heatmap_grid: heatmapGrid } = madeUpRoutesReply(3)
const news = {
  onDrawn: vi.fn(),
  onSelectRoute: vi.fn(),
  onOpenCheckpoint: vi.fn(),
  onCloseCheckpoint: vi.fn(),
  onBackgroundRefused: vi.fn(),
  onBackgroundError: vi.fn(),
  onMapError: vi.fn(),
}
const props: TripMapProps = {
  routes,
  selectedRouteId: 'route-1',
  intervalMiles: 50,
  heatmapGrid,
  hour: 0,
  heatmapButton: 'overall',
  background: PLAIN_STYLE,
  ...news,
}

// jsdom has no matchMedia.
let isFingerFirst = false
const matchMedia = vi.fn(() => ({ matches: isFingerFirst }))

beforeEach(() => {
  isFingerFirst = false
  vi.stubGlobal('matchMedia', matchMedia)
  maps.length = 0
  tags.length = 0
  trucks.length = 0
  vi.clearAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test('has one map at a time, drawn and in view, and removes it at the end', () => {
  const { rerender, unmount } = render(<TripMap {...props} />, { wrapper: StrictMode })
  const inUse = () => maps.filter(({ isRemoved }) => !isRemoved)
  expect(inUse()).toHaveLength(1)
  const [map] = inUse()
  expect(map.styles).toHaveLength(1)
  expect(map.fits).toBe(1)

  // The same trip, with new functions.
  rerender(<TripMap {...props} onDrawn={() => {}} />)
  expect(map.styles).toHaveLength(1)

  rerender(<TripMap {...props} selectedRouteId="route-2" />)
  expect(map.styles).toHaveLength(2)
  expect(map.fits).toBe(1)
  expect(inUse()).toEqual([map])

  unmount()
  expect(inUse()).toEqual([])
})

// The option also makes a laptop hold Cmd or Ctrl to zoom with the wheel.
test.each([true, false])('asks for two fingers only if a finger is the main pointer: %s', (isFinger) => {
  isFingerFirst = isFinger

  render(<TripMap {...props} />)

  expect(matchMedia).toHaveBeenCalledWith('(pointer: coarse)')
  expect(maps[0].options.cooperativeGestures).toBe(isFinger)
})

test("fits the routes again at each new size, until the driver moves the map", () => {
  const { rerender } = render(<TripMap {...props} routes={routes.slice(0, 2)} />)
  const [map] = maps
  // MapLibre says the map moves for its own reasons too, but then names no event of the driver's.
  map.fire('movestart', {})
  map.fire('move', {})
  map.fire('resize', {})
  expect(map.fits).toBe(2)
  expect(map.fitOptions).toEqual({ padding: 32, animate: false })

  map.fire('movestart', { originalEvent: new Event('mousemove') })
  map.fire('move', { originalEvent: new Event('mousemove') })
  map.fire('resize', {})
  expect(map.fits).toBe(2)

  rerender(<TripMap {...props} />)
  expect(map.fits).toBe(3)
  map.fire('resize', {})
  expect(map.fits).toBe(4)
})

test('leaves more room at the bottom only where the credits take two lines', () => {
  render(<TripMap {...props} />)
  const [map] = maps
  const paddingAt = (width: number) => {
    map.width = width
    map.fire('resize', {})
    return (map.fitOptions as { padding: unknown }).padding
  }
  const forTwoLines = { top: 32, right: 32, bottom: 56, left: 32 }
  expect([288, 333, 343].map(paddingAt)).toEqual([forTwoLines, forTwoLines, 32])
})

test.each([
  // Such as a drag that a fit interrupted. MapLibre then says 'move', but not 'movestart' again.
  ['a move without a start', 'move', { originalEvent: new Event('mousemove') }],
  // MapLibre names no event of the driver's in the move from the first turn of the wheel.
  ['the wheel', 'wheel', { originalEvent: new WheelEvent('wheel', { deltaY: 100 }) }],
])("keeps the driver's view after %s", (_what, type, event) => {
  render(<TripMap {...props} />)
  const [map] = maps

  map.fire(type, event)
  map.fire('resize', {})
  map.fire('resize', {})

  expect(map.fits).toBe(1)
})

test('fits the routes again after a sideways swipe, which moves nothing', () => {
  render(<TripMap {...props} />)
  const [map] = maps

  map.fire('wheel', { originalEvent: new WheelEvent('wheel', { deltaX: 100 }) })
  map.fire('resize', {})

  expect(map.fits).toBe(2)
})

test.each([
  ['a tile', { sourceId: 'openmaptiles', error: new Error('Unable to parse the tile') }],
  ['an icon', { error: new MadeUpError('AJAXError: 500') }],
])("tells the page when %s of the background's fails", (_what, event) => {
  render(<TripMap {...props} />)

  maps[0].fire('error', event)

  expect(news.onBackgroundError).toHaveBeenCalledOnce()
  expect(news.onMapError).not.toHaveBeenCalled()
})

test.each([
  ['our own lines', { sourceId: 'route-lines', error: new Error('Bad line') }],
  ['our own circles', { sourceId: 'checkpoint-circles', error: new Error('Bad circle') }],
  ['something else', { error: new Error('Unknown') }],
])('blames neither the background nor the map for an error in %s', (_what, event) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  render(<TripMap {...props} />)

  maps[0].fire('error', event)

  expect(news.onBackgroundError).not.toHaveBeenCalled()
  expect(news.onMapError).not.toHaveBeenCalled()
  expect(log).toHaveBeenCalledWith(event.error)
})

test('goes back to the plain background when another one takes the trip off the map', () => {
  const { rerender } = render(<TripMap {...props} />)
  const [map] = maps
  const odd = { ...PLAIN_STYLE, name: 'Odd' }
  vi.spyOn(map, 'getSource').mockImplementation((id) => {
    const style = map.styles.at(-1)
    return style?.name === 'Odd' ? undefined : style?.sources[id]
  })

  rerender(<TripMap {...props} background={odd} />)

  expect(map.styles.at(-1)).toEqual(map.styles[0])
  expect(news.onBackgroundRefused).toHaveBeenCalledOnce()
})

// On a slow phone, MapLibre may not have put the first style on the map yet.
test("doesn't blame the background when the trip wasn't on the map yet", () => {
  const { rerender } = render(<TripMap {...props} />)
  vi.spyOn(maps[0], 'getSource').mockReturnValue(undefined)

  rerender(<TripMap {...props} selectedRouteId="route-2" />)

  expect(maps[0].styles).toHaveLength(2)
  expect(news.onBackgroundRefused).not.toHaveBeenCalled()
})

describe('when the browser takes the graphics away', () => {
  const setHidden = (isHidden: boolean) => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(isHidden)
    document.dispatchEvent(new Event('visibilitychange'))
  }

  beforeEach(() => {
    vi.useFakeTimers()
  })

  test('waits 5 seconds for them, then says the map broke', () => {
    render(<TripMap {...props} />)
    maps[0].fire('webglcontextlost', {})
    vi.advanceTimersByTime(4_999)
    expect(news.onMapError).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(news.onMapError).toHaveBeenCalledOnce()
  })

  test('says nothing when they come back in time', () => {
    render(<TripMap {...props} />)
    maps[0].fire('webglcontextlost', {})
    vi.advanceTimersByTime(4_000)
    maps[0].fire('webglcontextrestored', {})
    setHidden(false)
    vi.advanceTimersByTime(60_000)
    expect(news.onMapError).not.toHaveBeenCalled()
  })

  test('waits only while the page is on screen, and afresh on each return', () => {
    render(<TripMap {...props} />)
    maps[0].fire('webglcontextlost', {})
    vi.advanceTimersByTime(4_000)
    setHidden(true)
    vi.advanceTimersByTime(3_600_000)
    setHidden(false)
    vi.advanceTimersByTime(4_999)
    expect(news.onMapError).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(news.onMapError).toHaveBeenCalledOnce()
  })

  test('waits for nothing once the map is removed', () => {
    const { unmount } = render(<TripMap {...props} />)
    maps[0].fire('webglcontextlost', {})
    unmount()
    setHidden(false)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('the colours', () => {
  const weather = madeUpWeatherReply(routes)
  const colors = arrivalColors(routes, weather)
  const colored = { 'route-lines': colors, 'checkpoint-circles': colors }

  test('come with the weather, on each line piece and circle', () => {
    const { rerender } = render(<TripMap {...props} />)
    const [map] = maps
    map.fire('style.load', {})
    expect(map.colors).toEqual({})

    rerender(<TripMap {...props} weather={weather} />)

    expect(map.colors).toEqual(colored)
    // Through MapLibre's states, so nothing is drawn afresh.
    expect(map.styles).toHaveLength(1)
  })

  test('wait for the map when the weather is there first', () => {
    const { rerender } = render(<TripMap {...props} />)
    const [map] = maps
    const style = vi.spyOn(map, 'getSource').mockReturnValue(undefined)
    rerender(<TripMap {...props} weather={weather} />)
    expect(map.colors).toEqual({})

    style.mockRestore()
    map.fire('style.load', {})

    expect(map.colors).toEqual(colored)
  })

  test('colours what is on the map when a part is missing', () => {
    const { rerender } = render(<TripMap {...props} />)
    const [map] = maps
    vi.spyOn(map, 'getSource').mockImplementation((id) =>
      id === 'route-lines' ? undefined : map.styles.at(-1)?.sources[id],
    )
    rerender(<TripMap {...props} weather={weather} />)
    expect(map.colors).toEqual({ 'checkpoint-circles': colored['checkpoint-circles'] })
  })

  // As after a refused background, or when the graphics come back.
  test('are put back each time MapLibre starts again from nothing', () => {
    render(<TripMap {...props} weather={weather} />)
    const [map] = maps
    for (let time = 0; time < 3; time += 1) {
      map.colors = {}
      map.fire('style.load', {})
      expect(map.colors).toEqual(colored)
    }
  })
})

describe('the colours of the heatmap', () => {
  const weather = madeUpWeatherReply(routes)
  const heatmap = madeUpHeatmapReply({
    grid_points: heatmapGrid.points,
    checkpoints: routes.flatMap(({ checkpoints }) => checkpoints),
  })
  const onArrival = arrivalColors(routes, weather)
  const coloredAt = (hour: number, button: HeatmapButton = 'overall') => ({
    'route-lines': onArrival,
    'heatmap-squares': colorsAtHour(heatmap.grid[button], hour),
    'checkpoint-circles': colorsAtHour(heatmap.checkpoints[button], hour),
  })

  test('come on the squares and the circles, and leave the lines alone', () => {
    const { rerender } = render(<TripMap {...props} weather={weather} />)
    const [map] = maps
    expect(map.colors).toEqual({ 'route-lines': onArrival, 'checkpoint-circles': onArrival })

    rerender(<TripMap {...props} weather={weather} heatmap={heatmap} />)

    expect(map.colors).toEqual(coloredAt(0))
    expect(map.colors['checkpoint-circles']).not.toEqual(onArrival)
    expect([map.styles.length, map.fits]).toEqual([1, 1])
  })

  test.each([7, 24, 48])('follow the hour, to %i, and nothing else does', (hour) => {
    const recommended = { ...weather, recommendation: madeUpRecommendedReply().recommendation }
    const { rerender } = render(<TripMap {...props} weather={recommended} heatmap={heatmap} />)
    const [map] = maps
    const [tag] = tags
    expect(tag).toBeDefined()
    rerender(<TripMap {...props} weather={recommended} heatmap={heatmap} hour={hour} />)
    expect(map.colors).toEqual(coloredAt(hour))
    expect(map.colors['heatmap-squares']).not.toEqual(coloredAt(0)['heatmap-squares'])
    expect([maps.length, map.styles.length, map.fits]).toEqual([1, 1, 1])
    expect(tags).toEqual([tag])
    expect(tags[0]).toBe(tag)
  })

  test.each(['wind', 'rain', 'snow'] as const)('are those of %s once it is chosen', (button) => {
    const recommended = { ...weather, recommendation: madeUpRecommendedReply().recommendation }
    const shown = { ...props, weather: recommended, heatmap, hour: 5 }
    const { rerender } = render(<TripMap {...shown} />)
    const [map] = maps
    const [tag] = tags

    rerender(<TripMap {...shown} heatmapButton={button} />)

    expect(map.colors).toEqual(coloredAt(5, button))
    expect(map.colors['heatmap-squares']).not.toEqual(coloredAt(5)['heatmap-squares'])
    expect([maps.length, map.styles.length, map.fits]).toEqual([1, 1, 1])
    expect(tags).toEqual([tag])
    expect(tags[0]).toBe(tag)

    map.colors = {}
    map.fire('style.load', {})
    expect(map.colors).toEqual(coloredAt(5, button))
    rerender(<TripMap {...shown} />)
    expect(map.colors).toEqual(coloredAt(5))
  })

  test('change only where the level does', () => {
    const steady = heatmap.grid.overall.map((_digits, index) => (index < 2 ? '12' : '11'))
    const calm = {
      ...heatmap,
      grid: { ...heatmap.grid, overall: steady },
      checkpoints: {
        ...heatmap.checkpoints,
        overall: heatmap.checkpoints.overall.map(() => '33'),
      },
    }
    const { rerender } = render(<TripMap {...props} weather={weather} heatmap={calm} />)
    const [map] = maps
    map.colorings = 0

    rerender(<TripMap {...props} weather={weather} heatmap={calm} hour={1} />)

    expect(map.colorings).toBe(2)
    expect(map.colors['heatmap-squares']).toEqual(colorsAtHour(steady, 1))
  })

  test('are put back each time MapLibre starts again from nothing', () => {
    render(<TripMap {...props} weather={weather} heatmap={heatmap} hour={5} />)
    const [map] = maps
    for (let time = 0; time < 3; time += 1) {
      map.colors = {}
      map.fire('style.load', {})
      expect(map.colors).toEqual(coloredAt(5))
    }
  })

  test('wait for the map when the heatmap is there first', () => {
    const style = vi.spyOn(MadeUpMap.prototype, 'getSource').mockReturnValue(undefined)
    render(<TripMap {...props} weather={weather} heatmap={heatmap} />)
    const [map] = maps
    expect(map.colors).toEqual({})

    style.mockRestore()
    map.fire('style.load', {})

    expect(map.colors).toEqual(coloredAt(0))
  })
})

describe('the "Recommended" tag', () => {
  const weather = madeUpRecommendedReply()
  const placeOf = (route: number, index: number) => {
    const { longitude, latitude } = routes[route].checkpoints[index]
    return [longitude, latitude]
  }
  const taggedAt = (index: number) => ({
    ...weather,
    recommendation: { ...weather.recommendation, tag_checkpoint_index: index },
  })

  test('comes with the weather, on the checkpoint that the reply names', () => {
    const { rerender } = render(<TripMap {...props} />, { wrapper: StrictMode })
    expect(tags).toEqual([])

    rerender(<TripMap {...props} weather={weather} />)

    expect(tags).toHaveLength(1)
    expect(tags[0].map).toBe(maps.find(({ isRemoved }) => !isRemoved))
    expect(tags[0].place).toEqual(placeOf(1, 6))
    const { element } = tags[0].options
    expect(element.textContent).toBe('Recommended')
    // Or it would keep taps and drags from the map.
    expect(element.style.pointerEvents).toBe('none')
  })

  test('stays the same one when another route is selected or the background changes', () => {
    const { rerender } = render(<TripMap {...props} weather={weather} />)
    const [tag] = tags

    rerender(<TripMap {...props} weather={weather} selectedRouteId="route-3" />)
    rerender(
      <TripMap {...props} weather={weather} background={{ ...PLAIN_STYLE, name: 'Another' }} />,
    )

    expect(tags).toHaveLength(1)
    expect(tags[0]).toBe(tag)
    expect(tag.place).toEqual(placeOf(1, 6))
  })

  test('is not there when no route is recommended', () => {
    render(<TripMap {...props} weather={madeUpWeatherReply(routes)} />)
    expect(tags).toEqual([])
  })

  test('is removed with its map', () => {
    const { unmount } = render(<TripMap {...props} weather={weather} />)
    expect(tags).toHaveLength(1)
    unmount()
    expect(tags).toEqual([])
  })

  // As if the map were upside down, so the roads go down to the east and not up.
  const flipped = routes.map((route) => ({
    ...route,
    checkpoints: route.checkpoints.map((checkpoint) => ({
      ...checkpoint,
      latitude: 75 - checkpoint.latitude,
      line: checkpoint.line.map(([east, north]): [number, number] => [east, 75 - north]),
    })),
  }))
  const last = routes[1].checkpoints.length - 1
  // The corner of the tag that is at the checkpoint.
  test.each([
    ['below and east of a road that goes up to the east', routes, 6, 'top-left'],
    ['above and west of it near the eastern edge', routes, last, 'bottom-right'],
    ["above it near the bottom, where the map's credits are", routes, 0, 'bottom-left'],
    ['above and east of a road that goes down to the east', flipped, 6, 'bottom-left'],
    ['below and west of it near the eastern edge', flipped, 15, 'top-right'],
  ])('is %s', (_where, trip, index, anchor) => {
    render(<TripMap {...props} routes={trip} weather={taggedAt(index)} />)
    expect(tags[0].options.anchor).toBe(anchor)
  })
})

describe('the truck', () => {
  const placesOf = (route: number) => routes[route].truck_positions

  test("is one marker at the start, before there is any weather", () => {
    render(<TripMap {...props} />, { wrapper: StrictMode })

    expect(trucks).toHaveLength(1)
    expect(trucks[0].map).toBe(maps.find(({ isRemoved }) => !isRemoved))
    expect(trucks[0].place).toEqual(placesOf(0)[0])
  })

  test('has a name, and lets taps and drags through to the map', () => {
    render(<TripMap {...props} />)

    const { element } = trucks[0].options
    expect(element.role).toBe('img')
    expect(element.ariaLabel).toBe('Truck')
    expect(element.style.pointerEvents).toBe('none')
  })

  test('goes where the selected route has it at the hour, and is the same marker', () => {
    const { rerender } = render(<TripMap {...props} />)
    const [truck] = trucks

    for (const [route, hour] of [[0, 5], [0, 16], [1, 16], [2, 20], [2, 48], [0, 0]]) {
      rerender(<TripMap {...props} selectedRouteId={routes[route].id} hour={hour} />)
      expect(truck.place).toEqual(placesOf(route)[hour])
    }

    expect(trucks).toHaveLength(1)
    expect(trucks[0]).toBe(truck)
  })

  test('stays when the background changes', () => {
    const { rerender } = render(<TripMap {...props} hour={9} />)
    const [truck] = trucks

    rerender(<TripMap {...props} hour={9} background={{ ...PLAIN_STYLE, name: 'Another' }} />)

    expect(trucks).toEqual([truck])
    expect(truck.place).toEqual(placesOf(0)[9])
  })

  test('is removed with its map', () => {
    const { unmount } = render(<TripMap {...props} />)
    expect(trucks).toHaveLength(1)
    unmount()
    expect(trucks).toEqual([])
  })
})

describe('a tap', () => {
  const [first, second] = routes
  const pixel = ({ longitude, latitude }: { longitude: number; latitude: number }) => ({
    x: (longitude + 100) * 10,
    y: (50 - latitude) * 10,
  })
  const tap = (point: { x: number; y: number }) =>
    maps[0].fire('click', { point, target: maps[0] })
  const calls = () => [news.onOpenCheckpoint, news.onSelectRoute, news.onCloseCheckpoint].map(
    ({ mock }) => mock.calls,
  )

  test('opens the checkpoint near it, and says where its circle is', () => {
    render(<TripMap {...props} />)
    const [dallas, chicago] = [first.checkpoints[0], first.checkpoints.at(-1)!].map(pixel)
    tap(dallas)
    // The circle's place counts, not the tap's.
    tap({ x: chicago.x, y: chicago.y - 20 })
    expect(calls()).toEqual([
      [
        [{ routeId: 'route-1', index: 0 }, dallas],
        [{ routeId: 'route-1', index: first.checkpoints.length - 1 }, chicago],
      ],
      [],
      [],
    ])
  })

  test("opens another route's", () => {
    render(<TripMap {...props} />)
    tap(pixel(second.checkpoints[7]))
    expect(calls()).toEqual([[[{ routeId: 'route-2', index: 7 }, pixel(second.checkpoints[7])]], [], []])
  })

  test('selects a line when no checkpoint is near, and otherwise closes the card', () => {
    // Its only line runs 500 pixels, with a checkpoint at the start.
    const [checkpoint] = first.checkpoints
    const long = { ...checkpoint, longitude: -100, latitude: 40, line: [[-100, 40], [-50, 40]] }
    const route = { ...first, checkpoints: [long as typeof checkpoint] }
    render(<TripMap {...props} routes={[route]} />)

    tap({ x: 250, y: 100 })
    expect(calls()).toEqual([[], [['route-1']], []])

    tap({ x: 250, y: 150 })
    expect(calls()).toEqual([[], [['route-1']], [[]]])
  })
})
