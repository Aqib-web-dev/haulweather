import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { StyleSpecification } from 'maplibre-gl'
import { StrictMode } from 'react'
import { Provider } from 'react-redux'
import {
  madeUpBackupsReply,
  madeUpHeatmapReply,
  madeUpMissingReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpTrip,
  madeUpWeatherReply,
} from '../../api/madeUpReplies'
import { makeStore } from '../../app/store'
import { planTrip } from '../trip/useTripSearch'
import { madeUpBackground } from './madeUpBackground'
import MapArea from './MapArea'
import { PLAIN_STYLE, type MapBackground } from './mapBackground'
import type { TripMapProps } from './TripMap'

// MapLibre can't draw in jsdom. The real map is tested in e2e/map.spec.ts.
const madeUpMap = vi.hoisted(() => ({
  props: undefined as TripMapProps | undefined,
  crash: undefined as Error | undefined,
  // What each render of the map got.
  drawn: [] as TripMapProps[],
}))
vi.mock('./TripMap', () => ({
  default: (props: TripMapProps) => {
    if (madeUpMap.crash) throw madeUpMap.crash
    madeUpMap.props = props
    madeUpMap.drawn.push(props)
    return (
      <div data-testid="map">
        <canvas tabIndex={0} />
      </div>
    )
  },
}))

let answers: ((background: MapBackground) => void)[]
vi.mock('./mapBackground', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./mapBackground')>()),
  getMapBackground: () => new Promise<MapBackground>((resolve) => answers.push(resolve)),
}))

const enterTrip = 'Enter a trip to see its routes here.'
const loading = 'Loading the map…'
const backgroundFailed = 'Map background failed'
const cannotDraw = "Your browser can't draw the map. The routes are still listed on this page."

const ready = { style: madeUpBackground, hasFailed: false }
const failed = { style: PLAIN_STYLE, hasFailed: true }

let replies: Response[]

beforeEach(() => {
  answers = []
  replies = []
  Object.assign(madeUpMap, { props: undefined, crash: undefined, drawn: [] })
  vi.stubGlobal('fetch', async () => replies.shift() ?? new Promise(() => {}))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// Redux Toolkit can hold an update until the next frame, 16 ms away, so 20 ms was sometimes too short.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)))
const props = () => madeUpMap.props!
const alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent)

async function answer(background: MapBackground, index = answers.length - 1) {
  answers[index](background)
  await settle()
}

function openPage() {
  const store = makeStore()
  render(
    <StrictMode>
      <Provider store={store}>
        <MapArea />
      </Provider>
    </StrictMode>,
  )
  return async (reply: unknown = madeUpRoutesReply(3), trip = madeUpTrip, status = 200) => {
    if (reply) replies.push(Response.json(reply, { status }))
    act(() => store.dispatch(planTrip(trip)))
    await settle()
  }
}

async function openMap() {
  const plan = openPage()
  await plan()
  act(() => props().onDrawn())
  return plan
}

async function pressRetry() {
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await settle()
}

test('says what to enter, but not during a search or beside an error', async () => {
  const plan = openPage()
  screen.getByRole('region', { name: 'Map' })
  screen.getByText(enterTrip)
  expect(answers).toEqual([])

  await plan(null)
  expect(screen.queryByText(enterTrip)).toBeNull()

  await plan({ message: "Couldn't get routes" }, madeUpTrip, 502)
  expect(screen.queryByText(enterTrip)).toBeNull()
  expect(screen.queryByTestId('map')).toBeNull()
})

test("draws the planned trip, on the plain background until there is OpenFreeMap's", async () => {
  await openPage()(madeUpRoutesReply(3), { ...madeUpTrip, interval_miles: 25 })

  expect(props()).toMatchObject({
    routes: madeUpRoutesReply(3).routes,
    selectedRouteId: 'route-1',
    intervalMiles: 25,
    heatmapGrid: madeUpRoutesReply(3).heatmap_grid,
    background: PLAIN_STYLE,
  })

  act(() => props().onDrawn())
  await answer(ready)
  expect(props().background).toBe(madeUpBackground)
})

// MapLibre reports a mistake in its first style only later, and then never draws.
test('keeps to the plain background until the map has drawn once', async () => {
  await openPage()()
  await answer(ready)
  expect(props().background).toBe(PLAIN_STYLE)

  act(() => props().onDrawn())
  expect(props().background).toBe(madeUpBackground)
})

test('selects the route that was tapped, until a new search', async () => {
  const plan = await openMap()

  act(() => props().onSelectRoute('route-2'))
  expect(props().selectedRouteId).toBe('route-2')

  await plan()
  expect(props().selectedRouteId).toBe('route-1')
})

test('says it is loading until the map and its background are there', async () => {
  const plan = openPage()
  const status = screen.getByRole('status')
  expect(status.textContent).toBe('')
  await plan()
  const statusInSearch = screen.getByRole('status')
  expect(statusInSearch.textContent).toBe(loading)

  act(() => props().onDrawn())
  expect(statusInSearch.textContent).toBe(loading)
  await answer(ready)
  expect(statusInSearch.textContent).toBe('')
  expect(statusInSearch.isConnected).toBe(true)
})

test('shows both credits with the routes, and none before', async () => {
  const plan = openPage()
  expect(screen.queryByText(/TomTom|Open-Meteo/)).toBeNull()
  await plan()
  const expectCredits = () => {
    // In a new tab, so the driver keeps the results.
    const link = screen.getByRole('link', {
      name: 'Weather data by Open-Meteo.com (opens in a new tab)',
    })
    expect(link.getAttribute('href')).toBe('https://open-meteo.com/')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.parentElement!.textContent).toBe('©TomTom · Weather data by Open-Meteo.com')
    expect(screen.getAllByRole('link')).toEqual([link])
  }
  expectCredits()

  act(() => props().onDrawn())
  await answer(ready)
  expectCredits()

  act(() => props().onBackgroundRefused())
  expectCredits()

  act(() => props().onMapError(new Error('broken')))
  expectCredits()
})

test('says when the background failed, and Retry asks again each time', async () => {
  await openMap()
  await answer(failed)
  expect(alerts()).toEqual([`${backgroundFailed}Retry`])
  expect(screen.getByRole('status').textContent).toBe('')

  const asked = answers.length
  await pressRetry()
  expect(alerts()).toEqual([])
  expect(screen.getByRole('status').textContent).toBe(loading)
  expect(answers).toHaveLength(asked + 1)

  await answer(failed)
  expect(alerts()).toEqual([`${backgroundFailed}Retry`])
  await pressRetry()
  await answer(ready)
  expect(alerts()).toEqual([])
  expect(props().background).toBe(madeUpBackground)
})

test('keeps the good tiles when some fail, and Retry starts from the plain background', async () => {
  await openMap()
  await answer(ready)

  act(() => {
    props().onBackgroundError()
    props().onBackgroundError()
  })
  expect(alerts()).toEqual([`${backgroundFailed}Retry`])
  expect(props().background).toBe(madeUpBackground)

  await pressRetry()
  expect(props().background).toBe(PLAIN_STYLE)
})

test('goes back to the plain background when MapLibre refuses the style', async () => {
  await openMap()
  await answer(ready)

  act(() => props().onBackgroundRefused())

  expect(props().background).toBe(PLAIN_STYLE)
  expect(alerts()).toEqual([`${backgroundFailed}Retry`])
})

test('ignores late news about a background that is no longer wanted', async () => {
  const plan = await openMap()
  const oldBackground = answers.length - 1
  await plan()
  await answer(failed, oldBackground)
  expect(alerts()).toEqual([])

  // A tile of the old background can still fail just after Retry.
  await answer(failed)
  await pressRetry()
  act(() => props().onBackgroundError())
  expect(alerts()).toEqual([])

  const late: StyleSpecification = { ...madeUpBackground, name: 'late' }
  act(() => props().onDrawn())
  await answer(ready)
  await answer({ style: late, hasFailed: false }, oldBackground)
  expect(props().background).toBe(madeUpBackground)
})

test("says when the browser can't draw the map, with no Retry", async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  madeUpMap.crash = Object.assign(new Error('{}'), { name: 'GPUInitializationError' })

  await openPage()()

  expect(alerts()).toEqual([cannotDraw])
  expect(screen.getByRole('status').textContent).toBe('')
  await answer(failed)
  expect(alerts()).toEqual([cannotDraw])
})

test('says when the map breaks, and Retry loads it again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await openMap()
  await answer(ready)

  act(() => props().onMapError(new Error('Worker failed to load')))
  expect(alerts()).toEqual(['Something went wrong on our sideRetry'])
  expect(screen.queryByTestId('map')).toBeNull()

  madeUpMap.crash = new Error('Failed to fetch dynamically imported module')
  await pressRetry()
  expect(alerts()).toEqual(['Something went wrong on our sideRetry'])

  madeUpMap.crash = undefined
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  act(() => props().onMapError(new Error('Failed to fetch')))
  expect(alerts()).toEqual(["You're offlineRetry"])

  await pressRetry()
  expect(alerts()).toEqual([])
  screen.getByTestId('map')
  expect(screen.getByRole('status').textContent).toBe(loading)
})

test('starts afresh with a new search after the map broke', async () => {
  const plan = await openMap()
  act(() => props().onMapError(new Error('broken')))

  await plan()

  expect(alerts()).toEqual([])
  screen.getByTestId('map')
})

test('keeps the map when backups arrive', async () => {
  const plan = openPage()
  replies.push(Response.json(madeUpRoutesReply(2)), Response.json(madeUpBackupsReply(2, 3)))
  await plan(null)

  expect(props().routes).toHaveLength(3)
  expect(props().selectedRouteId).toBe('route-1')
})

describe('the checkpoint card', () => {
  const { routes } = madeUpRoutesReply(3)
  const weather = madeUpWeatherReply(routes)
  const card = (route = 2, mile = 150) =>
    screen.queryByRole('group', { name: `Route ${route}, Mile ${mile}` })
  const open = (routeId = 'route-2', circle = { x: 0, y: 0 }) =>
    act(() => props().onOpenCheckpoint({ routeId, index: 3 }, circle))

  async function openWithWeather() {
    const plan = openPage()
    replies.push(Response.json(madeUpRoutesReply(3)), Response.json(weather))
    await plan(null)
    return plan
  }

  test('opens on the map with the weather of that checkpoint, and selects its route', async () => {
    await openWithWeather()
    expect(props().weather).toEqual(weather)
    expect(card()).toBeNull()
    const fetched = vi.spyOn(globalThis, 'fetch')

    open()

    const { cause_text } = weather.routes[1].checkpoints[3]
    expect(card()!.textContent).toBe(
      `${cause_text}${routes[1].checkpoints[3].arrival_text}Close`,
    )
    expect(props().selectedRouteId).toBe('route-2')
    expect(fetched).not.toHaveBeenCalled()
  })

  test('says "Checking weather" until the weather is there', async () => {
    await openMap()
    open()
    expect(card()!.textContent).toMatch(/^Checking weather/)
    expect(props().weather).toBeUndefined()
  })

  test('shows only the arrival when the weather service is busy', async () => {
    const plan = openPage()
    replies.push(
      Response.json(madeUpRoutesReply(3)),
      Response.json({ status: 'busy', message: 'The weather service is busy', retry_text: null }),
    )
    await plan(null)
    open()
    expect(card()!.textContent).toBe(`${routes[1].checkpoints[3].arrival_text}Close`)
  })

  test('keeps to the part of the map without the circle', async () => {
    await openWithWeather()
    // The credits need more room at the bottom than the loading message does at the top.
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300)
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(600)
    const place = () => {
      const { top, bottom, marginLeft } = getComputedStyle(card()!)
      return { top, bottom, marginLeft }
    }
    open('route-2', { x: 301, y: 140 })
    expect(place()).toEqual({ top: '24px', bottom: 'auto', marginLeft: '0px' })
    open('route-2', { x: 299, y: 138 })
    expect(place()).toEqual({ top: 'auto', bottom: '46px', marginLeft: 'auto' })
  })

  test('closes with its button, which gives the map the focus', async () => {
    await openWithWeather()
    open()
    const close = screen.getByRole('button', { name: 'Close' })
    close.focus()
    const focus = vi.spyOn(HTMLElement.prototype, 'focus')
    fireEvent.click(close)
    expect(card()).toBeNull()
    expect(document.activeElement?.tagName).toBe('CANVAS')
    // Or the page jumps to the top of the map.
    expect(focus).toHaveBeenCalledExactlyOnceWith({ preventScroll: true })
    expect(props().selectedRouteId).toBe('route-2')
  })

  test.each([
    ['a tap elsewhere', () => props().onCloseCheckpoint()],
    ['another route', () => props().onSelectRoute('route-1')],
  ])('closes with %s', async (_what, close) => {
    await openWithWeather()
    open()
    act(close)
    expect(card()).toBeNull()
  })

  test('closes with a new search', async () => {
    const plan = await openWithWeather()
    open()
    await plan()
    screen.getByTestId('map')
    expect(card()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
  })
})

describe('the summary of the selected route', () => {
  const summary = (route: number) =>
    screen.getByRole('group', { name: `Summary of Route ${route}` })

  test('says the weather is being checked, then follows the selected route', async () => {
    let sendWeather: (reply: Response) => void = () => {}
    const weather = madeUpRecommendedReply()
    const requests = [
      Response.json(madeUpRoutesReply(3)),
      new Promise<Response>((resolve) => (sendWeather = resolve)),
    ]
    vi.stubGlobal('fetch', async () => requests.shift())
    await openPage()(null)
    expect(summary(1).textContent).toBe('25 h total, 968 miles, Checking weather')
    // Not in the map, where it would cover something or take the driver's taps.
    expect(summary(1).contains(screen.getByTestId('map'))).toBe(false)
    expect(screen.getByTestId('map').parentElement!.contains(summary(1))).toBe(false)

    sendWeather(Response.json(weather))
    await settle()
    expect(summary(2).textContent).toBe(
      `26 h total, 983 miles, ${weather.routes[1].short_average_text}`,
    )

    act(() => props().onSelectRoute('route-3'))
    expect(summary(3).textContent).toBe(
      `26.5 h total, 1,014 miles, ${weather.routes[2].short_average_text}`,
    )
  })

  test('says when there is not enough weather', async () => {
    replies.push(Response.json(madeUpRoutesReply(3)), Response.json(madeUpMissingReply()))
    await openPage()(null)
    expect(summary(1).textContent).toBe('25 h total, 968 miles, Not enough weather data')
  })
})

test('explains the colours once there are some, for as long as there is a map', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const legend = () => screen.queryByRole('group', { name: 'Risk levels' })
  await openMap()
  expect(legend()).toBeNull()
  // Its place is kept, or the map would change size in the driver's hands.
  screen.getByText('Moderate')

  cleanup()
  const plan = openPage()
  const { routes } = madeUpRoutesReply(3)
  replies.push(Response.json(madeUpRoutesReply(3)), Response.json(madeUpWeatherReply(routes)))
  await plan(null)
  // Not in the map, where it would cover something.
  expect(legend()!.closest('[data-testid="map"]')).toBeNull()

  act(() => props().onMapError(new Error('broken')))
  expect(screen.queryByText('Moderate')).toBeNull()
})

describe('a trip longer than the slider', () => {
  const longNote = () => screen.queryByText('Arrives after the 48-hour forecast shown')
  const reply = madeUpRoutesReply(3)
  const [first, second, third] = reply.routes
  const mixed = { ...reply, routes: [first, { ...second, arrives_after_slider: true }, third] }

  test('says so while a route that takes so long is selected', async () => {
    await openPage()(mixed)
    expect(longNote()).toBeNull()

    act(() => props().onSelectRoute('route-2'))
    // Not in the map, where it would cover something.
    expect(longNote()!.closest('[data-testid="map"]')).toBeNull()

    act(() => props().onSelectRoute('route-3'))
    expect(longNote()).toBeNull()
  })

  test('says nothing without a map, which has no slider', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openPage()(mixed)
    act(() => props().onSelectRoute('route-2'))
    act(() => props().onMapError(new Error('broken')))
    expect(longNote()).toBeNull()
  })
})

describe('the heatmap', () => {
  const loadingHeatmap = 'Loading the heatmap…'
  const failure = "Couldn't load the heatmap"
  const approximate =
    'The heatmap is approximate on long trips. Zoom in for more detail.'
  const trip = madeUpRoutesReply(3)
  const weather = madeUpWeatherReply(trip.routes)
  const heatmap = madeUpHeatmapReply({
    grid_points: trip.heatmap_grid.points,
    checkpoints: trip.routes.flatMap(({ checkpoints }) => checkpoints),
  })
  const longTrip = { ...trip, heatmap_grid: { ...trip.heatmap_grid, is_approximate: true } }

  // Gives a function that sends the heatmap.
  async function openHeatmap(routesReply = trip, weatherReply = Response.json(weather)) {
    let send!: (reply: Response) => void
    const requests = [
      Response.json(routesReply),
      weatherReply,
      new Promise<Response>((resolve) => (send = resolve)),
    ]
    vi.stubGlobal('fetch', async () => requests.shift() ?? new Promise(() => {}))
    await openPage()(null)
    act(() => props().onDrawn())
    await answer(ready)
    return async (reply: unknown, status = 200) => {
      send(Response.json(reply, { status }))
      await settle()
    }
  }

  test('says it is loading once the weather is there, then goes to the map', async () => {
    const send = await openHeatmap()
    screen.getByText(loadingHeatmap)
    expect(props()).toMatchObject({ weather, hour: 0 })
    expect(props().heatmap).toBeUndefined()

    await send(heatmap)

    expect(screen.queryByText(loadingHeatmap)).toBeNull()
    expect(props()).toMatchObject({ weather, heatmap, hour: 0 })
    expect(screen.queryByText(approximate)).toBeNull()
    expect(alerts()).toEqual([])
  })

  test('says nothing about it while the weather is awaited or when that failed', async () => {
    await openHeatmap(trip, Response.json({}, { status: 500 }))
    expect(screen.queryByText(loadingHeatmap)).toBeNull()
    expect(alerts()).toEqual([])
  })

  test('counts down a wait', async () => {
    const send = await openHeatmap()
    await send({ status: 'waiting', wait_seconds: 40, was_refused: false })
    screen.getByText(/^Getting the rest of the heatmap in (39|40) seconds$/, {
      selector: '[aria-hidden="true"]',
    })
    expect(screen.queryByText(loadingHeatmap)).toBeNull()
  })

  test('says it is loading during a wait too short to count down', async () => {
    const send = await openHeatmap()
    await send({ status: 'waiting', wait_seconds: 2, was_refused: false })
    screen.getByText(loadingHeatmap)
  })

  test.each([
    ['its own message', {}, 500, failure],
    ["the server's", { message: 'The weather service is down' }, 502, 'The weather service is down'],
    [
      'when to try again',
      { status: 'busy', message: 'The weather service is busy', retry_text: 'Try again tomorrow' },
      200,
      'The weather service is busy. Try again tomorrow',
    ],
  ])('says it failed with %s, and Retry asks again', async (_what, reply, status, message) => {
    const send = await openHeatmap()
    await send(reply, status)
    expect(alerts()).toEqual([expect.stringContaining(message)])
    expect(screen.queryByText(loadingHeatmap)).toBeNull()
    expect(props()).toMatchObject({ weather })

    await pressRetry()

    expect(alerts()).toEqual([])
    screen.getByText(loadingHeatmap)
  })

  test('has no Retry when asking again is no use', async () => {
    const send = await openHeatmap()
    const message = 'Plan the trip again to see the weather'
    await send({ code: 'invalid', message }, 400)
    expect(alerts()).toEqual([message])
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  test('says it is approximate on a long trip, once it is there', async () => {
    const send = await openHeatmap(longTrip)
    expect(screen.queryByText(approximate)).toBeNull()
    await send(heatmap)
    screen.getByText(approximate)
  })

  test('says nothing when there is no map to show it on', async () => {
    const send = await openHeatmap(longTrip)
    act(() => props().onMapError(Object.assign(new Error(), { name: 'GPUInitializationError' })))
    expect(screen.queryByText(loadingHeatmap)).toBeNull()
    await send({}, 500)
    expect(alerts()).toEqual([cannotDraw])
  })

  describe('its slider', () => {
    const slider = () => screen.queryByRole<HTMLInputElement>('slider', { name: 'Forecast time' })
    const press = (key: string) => fireEvent.keyDown(slider()!, { key })
    const expectOffAtDeparture = () => {
      expect(slider()!.disabled).toBe(true)
      screen.getByText('Mon, Dec 28, 2:20 PM CST')
      screen.getByText('0 h after departure')
      screen.getByText('Weather at 2:20 PM')
      screen.getByText('Risk when you arrive')
    }

    test('is there with the map, and off until the heatmap is', async () => {
      const plan = openPage()
      expect(slider()).toBeNull()
      await plan()
      expectOffAtDeparture()

      cleanup()
      const send = await openHeatmap()
      expectOffAtDeparture()
      await send({ status: 'waiting', wait_seconds: 40, was_refused: false })
      expectOffAtDeparture()

      cleanup()
      await (await openHeatmap())(heatmap)
      expect(slider()!.disabled).toBe(false)
    })

    test('stays off when the heatmap failed, and during its Retry', async () => {
      const send = await openHeatmap()
      await send({}, 500)
      expectOffAtDeparture()
      await pressRetry()
      expectOffAtDeparture()
    })

    test("changes the map's hour, and not the open card, with no request", async () => {
      await (await openHeatmap())(heatmap)
      act(() => props().onOpenCheckpoint({ routeId: 'route-1', index: 3 }, { x: 0, y: 0 }))
      const card = screen.getByRole('group', { name: 'Route 1, Mile 150' })
      const cardBefore = card.outerHTML
      const before = props()
      const fetched = vi.spyOn(globalThis, 'fetch')

      press('ArrowRight')
      expect(props()).toMatchObject({ hour: 1, heatmap, weather, selectedRouteId: 'route-1' })
      press('End')
      expect(props().hour).toBe(48)
      await settle()

      // The very same things, or the map would draw its routes again.
      expect(props().routes).toBe(before.routes)
      expect(props().heatmapGrid).toBe(before.heatmapGrid)
      expect(props().background).toBe(before.background)
      expect(card.isConnected).toBe(true)
      expect(card.outerHTML).toBe(cardBefore)
      expect(fetched).not.toHaveBeenCalled()
    })

    test('goes away with a broken map, and keeps its hour for the Retry', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await (await openHeatmap())(heatmap)
      press('End')
      act(() => props().onMapError(new Error('broken')))
      expect(slider()).toBeNull()
      expect(screen.queryByText('Risk when you arrive')).toBeNull()

      await pressRetry()

      expect(slider()!.value).toBe('48')
      expect(props().hour).toBe(48)
    })

    // Another trip on the same page, which leaves at another time.
    test("starts at the new trip's departure, and never shows it the old hour", async () => {
      const requests = [trip, weather, heatmap]
      vi.stubGlobal('fetch', async () => {
        const reply = requests.shift()
        return reply ? Response.json(reply) : new Promise(() => {})
      })
      const plan = openPage()
      await plan(null)
      press('End')
      expect(props().hour).toBe(48)

      const laterSteps = trip.slider_steps.map((_step, hour) => ({
        day_time_text: `later day and time ${hour}`,
        time_text: `later time ${hour}`,
      }))
      const texts = new Set<string>()
      const watcher = new MutationObserver(() => texts.add(document.body.textContent))
      watcher.observe(document.body, { childList: true, subtree: true, characterData: true })
      madeUpMap.drawn = []
      const laterTrip = { ...trip, slider_steps: laterSteps }
      requests.push(laterTrip, weather, heatmap)
      await plan(null)
      watcher.disconnect()

      screen.getByText('later day and time 0')
      screen.getByText('Weather at later time 0')
      expect(slider()!.value).toBe('0')
      expect(props().heatmap).toEqual(heatmap)
      expect(new Set(madeUpMap.drawn.map(({ hour }) => hour))).toEqual(new Set([0]))
      expect([...texts].filter((text) => /later (day and )?time 48/.test(text))).toEqual([])
    })
  })

  describe('its buttons', () => {
    const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
    const states = () =>
      ['Overall', 'Wind', 'Rain', 'Snow'].map((name) => {
        const isPressed = button(name).getAttribute('aria-pressed') === 'true'
        return `${isPressed ? 'pressed' : 'not pressed'}, ${button(name).disabled ? 'off' : 'on'}`
      })
    const off = ['pressed, off', ...Array<string>(3).fill('not pressed, off')]
    const on = ['pressed, on', ...Array<string>(3).fill('not pressed, on')]

    test('are there with the map, and off until the heatmap is', async () => {
      const plan = openPage()
      expect(screen.queryByRole('button', { name: 'Overall' })).toBeNull()
      await plan()
      expect(states()).toEqual(off)

      cleanup()
      const send = await openHeatmap()
      expect(states()).toEqual(off)
      await send({}, 500)
      expect(states()).toEqual(off)
      await pressRetry()
      expect(states()).toEqual(off)

      cleanup()
      await (await openHeatmap())(heatmap)
      expect(states()).toEqual(on)
    })

    test("change the map's levels, and not its hour or the open card, with no request", async () => {
      await (await openHeatmap())(heatmap)
      act(() => props().onOpenCheckpoint({ routeId: 'route-1', index: 3 }, { x: 0, y: 0 }))
      const card = screen.getByRole('group', { name: 'Route 1, Mile 150' })
      const cardBefore = card.outerHTML
      fireEvent.keyDown(screen.getByRole('slider', { name: 'Forecast time' }), { key: 'End' })
      const before = props()
      expect(before).toMatchObject({ hour: 48, heatmapButton: 'overall' })
      const fetched = vi.spyOn(globalThis, 'fetch')

      for (const name of ['Wind', 'Rain', 'Snow', 'Overall']) {
        fireEvent.click(button(name))
        expect(props()).toMatchObject({ hour: 48, heatmapButton: name.toLowerCase() })
      }
      await settle()

      for (const same of ['routes', 'heatmapGrid', 'background', 'weather', 'heatmap'] as const) {
        expect(props()[same]).toBe(before[same])
      }
      expect(card.isConnected).toBe(true)
      expect(card.outerHTML).toBe(cardBefore)
      expect(fetched).not.toHaveBeenCalled()
    })

    test('go back to Overall for a new trip, and never show it the old choice', async () => {
      const requests: unknown[] = [trip, weather, heatmap]
      vi.stubGlobal('fetch', async () => {
        const reply = requests.shift()
        return reply ? Response.json(reply) : new Promise(() => {})
      })
      const plan = openPage()
      await plan(null)
      fireEvent.click(button('Rain'))
      expect(props().heatmapButton).toBe('rain')

      madeUpMap.drawn = []
      requests.push(trip, weather, heatmap)
      await plan(null)

      expect(states()).toEqual(on)
      expect(props().heatmap).toEqual(heatmap)
      expect(new Set(madeUpMap.drawn.map(({ heatmapButton }) => heatmapButton))).toEqual(
        new Set(['overall']),
      )
    })

    test('go away with a broken map, and keep the choice for the Retry', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      await (await openHeatmap())(heatmap)
      fireEvent.click(button('Snow'))
      act(() => props().onMapError(new Error('broken')))
      expect(screen.queryByRole('button', { name: 'Snow' })).toBeNull()

      await pressRetry()

      expect(button('Snow').getAttribute('aria-pressed')).toBe('true')
      expect(props().heatmapButton).toBe('snow')
    })
  })
})
