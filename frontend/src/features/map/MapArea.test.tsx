import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { StyleSpecification } from 'maplibre-gl'
import { StrictMode } from 'react'
import { Provider } from 'react-redux'
import {
  madeUpBackupsReply,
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
}))
vi.mock('./TripMap', () => ({
  default: (props: TripMapProps) => {
    if (madeUpMap.crash) throw madeUpMap.crash
    madeUpMap.props = props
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
  Object.assign(madeUpMap, { props: undefined, crash: undefined })
  vi.stubGlobal('fetch', async () => replies.shift() ?? new Promise(() => {}))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))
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
    spacingDegrees: 0.2,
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
