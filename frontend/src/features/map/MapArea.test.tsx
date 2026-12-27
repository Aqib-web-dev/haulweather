import { act, fireEvent, render, screen } from '@testing-library/react'
import type { StyleSpecification } from 'maplibre-gl'
import { StrictMode } from 'react'
import { Provider } from 'react-redux'
import { madeUpBackupsReply, madeUpRoutesReply, madeUpTrip } from '../../api/madeUpReplies'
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
    return <div data-testid="map" />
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
