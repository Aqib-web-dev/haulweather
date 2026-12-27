import { act, renderHook } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { Provider } from 'react-redux'
import {
  madeUpBackupsReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpTrip,
  madeUpWeatherReply,
} from '../../api/madeUpReplies'
import type { TruckRoute, Weather } from '../../api/tripApi'
import { makeStore } from '../../app/store'
import { openCheckpoint, selectRoute } from './tripSlice'
import { planTrip, useTripSearch } from './useTripSearch'

type Sent = { path: string; body: unknown; signal: AbortSignal; answer: (reply: Response) => void }

// The requests that reach TomTom, and apart from them the ones for the weather.
let sent: Sent[]
let weatherSent: Sent[]
// Used up in turn. With none left, the weather is done at once.
let weatherReplies: unknown[]
let isWeatherHeld: boolean

beforeEach(() => {
  vi.useFakeTimers()
  sent = []
  weatherSent = []
  weatherReplies = []
  isWeatherHeld = false
  // Each request waits for the test to answer it, even after it is aborted.
  vi.stubGlobal('fetch', async (request: Request) => {
    const body = await request.json()
    return new Promise<Response>((answer) => {
      const path = new URL(request.url).pathname
      const isWeather = path === '/api/weather'
      const requests = isWeather ? weatherSent : sent
      requests.push({ path, body, signal: request.signal, answer })
      if (!isWeather || isWeatherHeld) return
      const reply = weatherReplies.shift() ?? madeUpWeatherReply(body.routes)
      answer(reply instanceof Response ? reply : Response.json(reply))
    })
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const paths = () => sent.map(({ path }) => path)
const settle = () => act(() => vi.advanceTimersByTimeAsync(100))

async function answer(index: number, body: unknown, status = 200) {
  sent[index].answer(Response.json(body, { status }))
  await settle()
}

const routesFailed = { code: 'routes_failed', message: "Couldn't get routes" }

function openPage() {
  const store = makeStore()
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <Provider store={store}>{children}</Provider>
    </StrictMode>
  )
  const useSearch = () => renderHook(() => useTripSearch(), { wrapper }).result
  const search = useSearch()
  return {
    store,
    search,
    useSearch,
    wrapper,
    savedReplies: () => Object.keys(store.getState().tripApi.queries),
    plan: async (trip = madeUpTrip) => {
      act(() => store.dispatch(planTrip(trip)))
      await settle()
    },
  }
}

test('is idle, with nothing to show, before the first search', async () => {
  const { search } = openPage()
  await settle()

  expect(search.current).toMatchObject({
    step: 'idle',
    routes: [],
    heatmapGrid: undefined,
    extraTimeTexts: {},
    routeCountNote: null,
    credit: undefined,
    error: undefined,
  })
  expect(sent).toEqual([])
})

test('sends the trip, and asks for no backups when there are 3 routes', async () => {
  const { search, plan } = openPage()
  const reply = madeUpRoutesReply(3)

  await plan()
  expect(search.current.step).toBe('routes')
  expect(sent[0]).toMatchObject({ path: '/api/routes', body: madeUpTrip })

  await answer(0, reply)
  expect(search.current).toMatchObject({
    step: 'ready',
    routes: reply.routes,
    heatmapGrid: reply.heatmap_grid,
    extraTimeTexts: reply.extra_time_texts,
    routeCountNote: null,
    credit: '©TomTom',
    error: undefined,
  })
  expect(paths()).toEqual(['/api/routes'])
})

test('shows the first routes while it asks for backups, then joins the new ones', async () => {
  const { search, plan } = openPage()
  const first = madeUpRoutesReply(1)
  const backups = madeUpBackupsReply(1, 3)
  await plan()

  await answer(0, first)
  expect(search.current).toMatchObject({
    step: 'backups',
    routes: first.routes,
    heatmapGrid: first.heatmap_grid,
  })
  expect(paths()).toEqual(['/api/routes', '/api/routes/backups'])

  await answer(1, backups)
  expect(search.current).toMatchObject({
    step: 'ready',
    routes: [...first.routes, ...backups.routes],
    heatmapGrid: backups.heatmap_grid,
    extraTimeTexts: backups.extra_time_texts,
    routeCountNote: null,
    credit: '©TomTom',
  })
  expect(search.current.routes.map((route) => route.id)).toEqual(['route-1', 'route-2', 'route-3'])
})

test('sends the kept routes back with each line joined, and no point twice', async () => {
  const { plan } = openPage()
  const first = madeUpRoutesReply(2)
  await plan()

  await answer(0, first)

  const { kept_routes, ...rest } = sent[1].body as {
    kept_routes: { id: string; driving_seconds: number; line: number[][] }[]
  }
  expect(rest).toEqual({
    origin: madeUpTrip.origin,
    destination: madeUpTrip.destination,
    depart_at: first.depart_at,
    interval_miles: madeUpTrip.interval_miles,
  })
  expect(kept_routes.map(({ id, driving_seconds }) => [id, driving_seconds])).toEqual([
    ['route-1', 15 * 3600],
    ['route-2', 16 * 3600],
  ])
  kept_routes.forEach(({ line }, index) => {
    const pieces = first.routes[index].checkpoints.map((checkpoint) => checkpoint.line)
    expect(line[0]).toEqual(pieces[0][0])
    expect(line.at(-1)).toEqual(pieces.at(-1)!.at(-1))
    expect(line).toHaveLength(pieces.flat().length - (pieces.length - 1))
    line.slice(1).forEach((point, before) => expect(point).not.toEqual(line[before]))
  })
})

test("shows the server's note when the backups find nothing new", async () => {
  const { search, plan } = openPage()
  const first = madeUpRoutesReply(2)
  await plan()
  await answer(0, first)

  await answer(1, madeUpBackupsReply(2, 2))

  expect(search.current).toMatchObject({ step: 'ready', routes: first.routes })
  expect(search.current.routeCountNote).toMatch(/^Only 2 distinct routes found\./)
})

test.each([
  [1, 502, routesFailed],
  [2, 502, routesFailed],
  [2, 429, { code: 'limit_reached', message: "You've reached today's limit." }],
  [2, 400, { code: 'invalid', message: 'Plan the trip again to look for other routes' }],
] as const)(
  'keeps the first %i and says so when the backups fail with %i',
  async (count, status, body) => {
    const { search, plan } = openPage()
    const first = madeUpRoutesReply(count)
    await plan()
    await answer(0, first)

    await answer(1, body, status)

    expect(search.current).toMatchObject({
      step: 'ready',
      routes: first.routes,
      heatmapGrid: first.heatmap_grid,
      extraTimeTexts: first.extra_time_texts,
      routeCountNote: `Couldn't look for another route. Showing the ${count} we found.`,
      error: undefined,
    })
  },
)

test('sends a failed routes request once, and Retry sends it once more', async () => {
  const { search, plan } = openPage()
  await plan()

  await answer(0, routesFailed, 502)
  await act(() => vi.advanceTimersByTimeAsync(3_600_000))
  expect(search.current).toMatchObject({
    step: 'idle',
    routes: [],
    error: { message: "Couldn't get routes", canRetry: true },
  })
  expect(paths()).toEqual(['/api/routes'])

  act(() => {
    search.current.retry()
    search.current.retry()
  })
  await settle()
  expect(search.current).toMatchObject({ step: 'routes', error: undefined })
  expect(paths()).toEqual(['/api/routes', '/api/routes'])
  expect(sent[1].body).toEqual(madeUpTrip)

  await answer(1, madeUpRoutesReply(2))
  expect(paths()).toEqual(['/api/routes', '/api/routes', '/api/routes/backups'])
})

test('sends a failed backups request once, and retry repeats only that one', async () => {
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(2))
  await answer(1, routesFailed, 502)
  await act(() => vi.advanceTimersByTimeAsync(3_600_000))
  expect(paths()).toEqual(['/api/routes', '/api/routes/backups'])

  act(() => search.current.retry())
  await settle()
  expect(search.current).toMatchObject({ step: 'backups', routeCountNote: null })
  expect(paths()).toEqual(['/api/routes', '/api/routes/backups', '/api/routes/backups'])

  await answer(2, madeUpBackupsReply(2, 3))
  expect(search.current.routes).toHaveLength(3)
})

test.each([
  ['a limit', 429, { message: "You've reached today's limit. Try again in about 3 hours." }],
  ['no route', 422, { message: 'No truck route between these places' }],
  ['leaving the US', 422, { message: 'No truck route that stays in the US' }],
  ['a refusal with no box', 400, { message: "Couldn't read that request." }],
])('offers no Retry after %s', async (_name, status, body) => {
  const { search, plan } = openPage()
  await plan()

  await answer(0, body, status)

  expect(search.current.error).toEqual({ message: body.message, canRetry: false })
})

test.each([
  ['our own error', 500, { message: 'Something went wrong on our side' }],
  ['an error page', 502, 'Bad gateway'],
])('offers Retry after %s', async (_name, status, body) => {
  const { search, plan } = openPage()
  await plan()

  await answer(0, body, status)

  const message = typeof body === 'string' ? "Couldn't get routes" : body.message
  expect(search.current.error).toEqual({ message, canRetry: true })
})

test('names the box at fault, but only if the form has it', async () => {
  const { search, plan } = openPage()
  await plan()
  await answer(0, { field: 'destination', message: 'The two places must be different' }, 400)

  const { error } = search.current
  expect(error).toEqual({
    field: 'destination',
    message: 'The two places must be different',
    canRetry: false,
  })

  await plan()
  await answer(1, { field: 'colour', message: 'Pick a colour' }, 400)
  expect(search.current.error).toEqual({ message: 'Pick a colour', canRetry: false })
})

test("doesn't redraw for a part of the trip it doesn't read", async () => {
  const { store, plan, wrapper } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(3))
  act(() => store.dispatch(selectRoute('route-1')))
  let drawCount = 0
  renderHook(
    () => {
      drawCount += 1
      return useTripSearch()
    },
    { wrapper },
  )
  const firstCount = drawCount

  act(() => store.dispatch(openCheckpoint({ routeId: 'route-1', index: 3 })))
  expect(drawCount).toBe(firstCount)

  act(() => store.dispatch(selectRoute('route-2')))
  expect(drawCount).toBeGreaterThan(firstCount)
})

// The form loops, and the map redraws, if they get a new object each time.
test('gives the same error, routes and grid until there is a new reply', async () => {
  const { store } = openPage()
  const { result, rerender } = renderHook(() => useTripSearch(), {
    wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
  })
  act(() => store.dispatch(planTrip(madeUpTrip)))
  await settle()
  await answer(0, routesFailed, 502)
  const { error } = result.current
  rerender()
  expect(result.current.error).toBe(error)

  act(() => result.current.retry())
  await settle()
  await answer(1, madeUpRoutesReply(2))
  const { routes, heatmapGrid } = result.current
  expect(routes).toHaveLength(2)
  expect(heatmapGrid).toBeDefined()
  function expectSameRoutesAndGrid() {
    expect(result.current.routes).toBe(routes)
    expect(result.current.heatmapGrid).toBe(heatmapGrid)
  }
  rerender()
  expectSameRoutesAndGrid()

  await answer(2, routesFailed, 502)
  expect(result.current.step).toBe('ready')
  expectSameRoutesAndGrid()

  act(() => result.current.retry())
  await settle()
  expect(result.current.step).toBe('backups')
  expectSameRoutesAndGrid()

  await answer(3, madeUpBackupsReply(2, 3))
  const { routes: allRoutes } = result.current
  expect(allRoutes).toHaveLength(3)
  rerender()
  expect(result.current.routes).toBe(allRoutes)
})

test.each(['routes', 'backups'] as const)(
  'Cancel aborts the %s request, and a late reply changes nothing',
  async (step) => {
    const { search, plan, savedReplies } = openPage()
    await plan()
    if (step === 'backups') await answer(0, madeUpRoutesReply(2))
    expect(search.current.step).toBe(step)
    const running = sent.length - 1
    expect(sent[running].signal.aborted).toBe(false)

    act(() => search.current.cancel())

    expect(sent[running].signal.aborted).toBe(true)
    const cancelled = { step: 'idle', routes: [], error: undefined, routeCountNote: null }
    expect(search.current).toMatchObject(cancelled)

    await answer(running, step === 'routes' ? madeUpRoutesReply(2) : madeUpBackupsReply(2, 3))
    expect(search.current).toMatchObject(cancelled)
    expect(sent).toHaveLength(running + 1)
    expect(savedReplies()).toEqual([])
  },
)

test('plans the same trip again after Cancel, whatever the cancelled one replies', async () => {
  const { search, plan } = openPage()
  await plan()
  act(() => search.current.cancel())

  await plan()
  expect(search.current).toMatchObject({ step: 'routes', error: undefined })
  await answer(0, madeUpRoutesReply(1))
  expect(search.current).toMatchObject({ step: 'routes', routes: [] })

  await answer(1, madeUpRoutesReply(3))
  expect(search.current.routes).toHaveLength(3)
  expect(paths()).toEqual(['/api/routes', '/api/routes'])
})

test('asks for no backups when Cancel comes just as they are about to be asked for', async () => {
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(2))
  await answer(1, routesFailed, 502)

  act(() => {
    search.current.retry()
    search.current.cancel()
  })
  await settle()

  expect(sent).toHaveLength(2)
})

test('a new search clears the old results at once and forgets them', async () => {
  const { search, plan, savedReplies } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(2))
  await answer(1, madeUpBackupsReply(2, 3))
  expect(search.current.step).toBe('ready')

  await plan({ ...madeUpTrip, interval_miles: 25 })

  expect(search.current).toMatchObject({
    step: 'routes',
    routes: [],
    heatmapGrid: undefined,
    extraTimeTexts: {},
    routeCountNote: null,
    credit: undefined,
  })
  expect(savedReplies()).toEqual(['getRoutes(2)'])
})

test('selects the first route until another is chosen, and again after a new search', async () => {
  const { store, search, plan } = openPage()
  await plan()
  expect(search.current.selectedRouteId).toBeUndefined()
  await answer(0, madeUpRoutesReply(2))
  expect(search.current.selectedRouteId).toBe('route-1')

  act(() => store.dispatch(selectRoute('route-2')))
  expect(search.current.selectedRouteId).toBe('route-2')
  await answer(1, madeUpBackupsReply(2, 3))
  expect(search.current.selectedRouteId).toBe('route-2')

  await plan()
  await answer(2, madeUpRoutesReply(3))
  expect(search.current.selectedRouteId).toBe('route-1')
})

describe('once the weather is there', () => {
  const recommended = madeUpRecommendedReply()
  const noneRecommended: Weather = {
    ...madeUpWeatherReply(madeUpRoutesReply(3).routes),
    route_order: ['route-3', 'route-1', 'route-2'],
  }

  async function openBeforeWeather() {
    isWeatherHeld = true
    const page = openPage()
    await page.plan()
    await answer(0, madeUpRoutesReply(3))
    expect(page.search.current.selectedRouteId).toBe('route-1')
    const answerWeather = async (weather: Weather) => {
      weatherSent[0].answer(Response.json(weather))
      await settle()
    }
    return { ...page, answerWeather }
  }

  test.each([
    ['the recommended route', recommended, 'route-2'],
    ['the first in order when none is recommended', noneRecommended, 'route-3'],
  ])('selects %s, and leaves the routes as they were', async (_what, weather, selected) => {
    const { search, answerWeather } = await openBeforeWeather()
    const { routes } = search.current

    await answerWeather(weather)

    expect(search.current.selectedRouteId).toBe(selected)
    // The map would draw and fit them again.
    expect(search.current.routes).toBe(routes)
  })

  test.each([
    ['another route', selectRoute('route-3'), 'route-3'],
    ['the route that was already selected', selectRoute('route-1'), 'route-1'],
    ['a checkpoint', openCheckpoint({ routeId: 'route-3', index: 2 }), 'route-3'],
  ])('keeps the choice of a driver who tapped %s', async (_what, choice, selected) => {
    const { store, search, answerWeather } = await openBeforeWeather()
    act(() => void store.dispatch(choice))

    await answerWeather(recommended)

    expect(search.current.selectedRouteId).toBe(selected)
  })
})

test('sends each request once when two parts of the page use the search', async () => {
  const { search, useSearch, plan } = openPage()
  const other = useSearch()

  await plan()
  await answer(0, madeUpRoutesReply(2))
  await answer(1, madeUpBackupsReply(2, 3))

  expect(paths()).toEqual(['/api/routes', '/api/routes/backups'])
  expect(other.current.routes).toEqual(search.current.routes)
  expect(other.current.step).toBe('ready')
})

test('sends nothing again when a part of the page appears after a failure', async () => {
  const { useSearch, plan } = openPage()
  await plan()
  await answer(0, routesFailed, 502)
  expect(useSearch().current.error?.message).toBe("Couldn't get routes")
  await settle()
  expect(sent).toHaveLength(1)

  await plan()
  await answer(1, madeUpRoutesReply(2))
  await answer(2, routesFailed, 502)
  expect(useSearch().current.step).toBe('ready')
  await settle()
  expect(sent).toHaveLength(3)
})

test('keeps the results, and sends nothing again, on focus, on reconnecting and with time', async () => {
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(3))

  act(() => {
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('online'))
  })
  await act(() => vi.advanceTimersByTimeAsync(24 * 3_600_000))

  expect(search.current.routes).toHaveLength(3)
  expect(sent).toHaveLength(1)
})

describe('the weather', () => {
  const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds))
  const waiting = { status: 'waiting', wait_seconds: 40, was_refused: false }
  const refused = { ...waiting, was_refused: true }
  const busy = {
    status: 'busy',
    message: 'The weather service is busy',
    retry_text: 'Try again in about 40 minutes',
  }
  const failure = () =>
    Response.json({ message: 'Something went wrong on our side' }, { status: 500 })
  const routeIds = (index: number) =>
    (weatherSent[index].body as { routes: TruckRoute[] }).routes.map(({ id }) => id)

  async function answerWeather(index: number, body: unknown) {
    weatherSent[index].answer(Response.json(body))
    await settle()
  }

  async function expectNoMoreRequests() {
    const counts = [sent.length, weatherSent.length]
    await wait(3_600_000)
    expect([sent.length, weatherSent.length]).toEqual(counts)
  }

  test('is asked for straight away when no backups are needed, with only what it takes', async () => {
    isWeatherHeld = true
    const { search, plan } = openPage()
    const reply = madeUpRoutesReply(3)
    await plan()
    expect(weatherSent).toHaveLength(0)

    await answer(0, reply)

    expect(search.current).toMatchObject({
      step: 'weather',
      routes: reply.routes,
      weather: undefined,
    })
    expect(weatherSent).toHaveLength(1)
    expect(weatherSent[0].body).toEqual({
      search_hour: reply.search_hour,
      load_lb: madeUpTrip.load_lb,
      routes: reply.routes.map((route) => ({
        id: route.id,
        name: route.name,
        distance_miles: route.distance_miles,
        driving_seconds: route.driving_seconds,
        rest_seconds: route.rest_seconds,
        checkpoints: route.checkpoints.map(({ mile, latitude, longitude, arrive_at }) => ({
          mile,
          latitude,
          longitude,
          arrive_at,
        })),
      })),
    })

    const weather = madeUpWeatherReply(reply.routes)
    await answerWeather(0, weather)
    expect(search.current).toMatchObject({ step: 'ready', weather, weatherError: undefined })
    await expectNoMoreRequests()
  })

  test('waits for the backups, and covers theirs too', async () => {
    isWeatherHeld = true
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(1))
    await wait(60_000)
    expect(search.current.step).toBe('backups')
    expect(weatherSent).toHaveLength(0)

    await answer(1, madeUpBackupsReply(1, 3))

    expect(search.current.step).toBe('weather')
    expect(weatherSent).toHaveLength(1)
    expect(routeIds(0)).toEqual(['route-1', 'route-2', 'route-3'])
  })

  test('covers the first routes when the backups fail', async () => {
    isWeatherHeld = true
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(2))
    expect(weatherSent).toHaveLength(0)

    await answer(1, routesFailed, 502)

    expect(search.current.step).toBe('weather')
    expect(weatherSent).toHaveLength(1)
    expect(routeIds(0)).toEqual(['route-1', 'route-2'])
  })

  test('is never asked for when there are no routes', async () => {
    const { plan } = openPage()
    await plan()
    await answer(0, routesFailed, 502)

    await wait(60_000)

    expect(weatherSent).toHaveLength(0)
  })

  test('shows nothing but the wait until all of it is there', async () => {
    weatherReplies = Array.from({ length: 5 }, () => waiting)
    const { search, plan } = openPage()
    await plan()
    const reply = madeUpRoutesReply(3)
    const { routes } = reply
    await answer(0, reply)
    for (let count = 1; count <= 5; count += 1) {
      expect(weatherSent).toHaveLength(count)
      expect(search.current).toMatchObject({
        step: 'weather',
        routes,
        weather: undefined,
        weatherWait: { seconds: 40 },
        weatherError: undefined,
      })
      await wait(40_000)
    }

    expect(search.current).toMatchObject({
      step: 'ready',
      weather: madeUpWeatherReply(routes),
      weatherWait: undefined,
    })
    weatherSent.forEach(({ body }) => expect(body).toEqual(weatherSent[0].body))
    await expectNoMoreRequests()
  })

  test('is busy at the fourth refusal. Retry repeats only it, and counts from 0', async () => {
    weatherReplies = Array.from({ length: 7 }, () => refused)
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(2))
    await answer(1, routesFailed, 502)
    await wait(100_000)
    expect(search.current.step).toBe('weather')
    expect(search.current.weatherWait).toBeDefined()

    await wait(40_000)
    expect(search.current).toMatchObject({
      step: 'ready',
      weather: undefined,
      weatherWait: undefined,
      weatherError: { message: 'The weather service is busy', canRetry: true },
    })
    expect(search.current.routes).toHaveLength(2)
    expect(weatherSent).toHaveLength(4)
    await expectNoMoreRequests()

    act(() => search.current.retryWeather())
    await settle()
    expect(search.current).toMatchObject({ step: 'weather', weatherError: undefined })
    await wait(100_000)
    expect(search.current.step).toBe('weather')
    await wait(40_000)

    expect(search.current.step).toBe('ready')
    expect(search.current.weather?.routes).toHaveLength(2)
    expect(weatherSent).toHaveLength(8)
    // The backups that failed are not asked for again.
    expect(paths()).toEqual(['/api/routes', '/api/routes/backups'])
  })

  test.each([
    ['busy', () => busy, 'The weather service is busy. Try again in about 40 minutes'],
    ['a failure', failure, 'Something went wrong on our side'],
    ['an error page', () => new Response('', { status: 502 }), 'Something went wrong on our side'],
  ])('keeps the routes after %s, and Retry gets the weather', async (_name, reply, message) => {
    weatherReplies = [reply()]
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(3))
    expect(search.current).toMatchObject({
      step: 'ready',
      weather: undefined,
      weatherError: { message, canRetry: true },
      error: undefined,
    })
    expect(search.current.routes).toHaveLength(3)

    act(() => search.current.retryWeather())
    await settle()

    expect(search.current.weather?.routes).toHaveLength(3)
    expect(weatherSent).toHaveLength(2)
    expect(weatherSent[1].body).toEqual(weatherSent[0].body)
    expect(sent).toHaveLength(1)
  })

  // A failure keeps the reply before it, and the refusals counted in it.
  test('counts the refusals from 0 on a Retry after a failure', async () => {
    weatherReplies = [refused, failure(), refused, refused, refused]
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(3))
    await wait(40_000)
    expect(search.current.weatherError).toBeDefined()

    act(() => search.current.retryWeather())
    await wait(130_000)

    expect(search.current.weather).toBeDefined()
  })

  test('is asked for once when Retry is pressed twice before the page redraws', async () => {
    weatherReplies = [busy]
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(3))
    isWeatherHeld = true

    act(() => {
      search.current.retryWeather()
      search.current.retryWeather()
    })
    await settle()

    expect(weatherSent).toHaveLength(2)
    expect(weatherSent[1].signal.aborted).toBe(false)
    await answerWeather(1, madeUpWeatherReply(madeUpRoutesReply(3).routes))
    expect(search.current.weather?.routes).toHaveLength(3)
  })

  test.each([
    [429, "You've reached today's limit. Try again in about 3 hours."],
    [400, 'Plan the trip again to see the weather'],
  ])('offers no Retry after %i, and keeps the routes', async (status, message) => {
    weatherReplies = [Response.json({ message }, { status })]
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(3))

    expect(search.current).toMatchObject({
      step: 'ready',
      weatherError: { message, canRetry: false },
      error: undefined,
    })
    expect(search.current.routes).toHaveLength(3)
    await expectNoMoreRequests()
  })

  test('stops when Cancel is pressed during a wait', async () => {
    weatherReplies = [waiting]
    const { search, plan, savedReplies } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(3))
    await wait(10_000)

    act(() => search.current.cancel())

    expect(search.current).toMatchObject({ step: 'idle', routes: [], weatherWait: undefined })
    await expectNoMoreRequests()
    expect(savedReplies()).toEqual([])
  })

  test('is aborted by Cancel, and a late reply changes nothing', async () => {
    isWeatherHeld = true
    const { search, plan, savedReplies } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(3))
    expect(weatherSent[0].signal.aborted).toBe(false)

    act(() => search.current.cancel())
    expect(weatherSent[0].signal.aborted).toBe(true)
    await answerWeather(0, waiting)

    expect(search.current).toMatchObject({
      step: 'idle',
      weather: undefined,
      weatherWait: undefined,
    })
    await expectNoMoreRequests()
    expect(savedReplies()).toEqual([])
  })

  test('is not asked for when Cancel comes just as it is about to be', async () => {
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(2))
    sent[1].answer(Response.json(madeUpBackupsReply(2, 3)))

    act(() => search.current.cancel())
    await settle()

    expect(weatherSent).toHaveLength(0)
  })

  test('of an old search stops at a new one, and its late reply changes nothing', async () => {
    isWeatherHeld = true
    const { search, plan, savedReplies } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(3))
    await answerWeather(0, waiting)
    await wait(40_000)
    expect(weatherSent).toHaveLength(2)

    await plan() // the very same trip
    expect(weatherSent[1].signal.aborted).toBe(true)
    await answerWeather(1, madeUpWeatherReply(madeUpRoutesReply(3).routes))
    expect(search.current).toMatchObject({ step: 'routes', weather: undefined })
    await wait(60_000)
    expect(weatherSent).toHaveLength(2)

    await answer(1, madeUpRoutesReply(3))
    expect(search.current).toMatchObject({ step: 'weather', weather: undefined })
    expect(weatherSent).toHaveLength(3)
    expect(savedReplies()).toHaveLength(2)
  })

  test('is not asked for when the same trip is planned again during the backups', async () => {
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(2))

    await plan()

    expect(search.current.step).toBe('routes')
    expect(weatherSent).toHaveLength(0)
  })

  // A key made from everything it sends would be thousands of characters long.
  test('is saved under the search number and its routes', async () => {
    const { plan, savedReplies } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(1))
    await answer(1, madeUpBackupsReply(1, 2))

    expect(savedReplies()).toContain(
      'getWeather({"routeIds":["route-1","route-2"],"searchNumber":1})',
    )
  })

  test('of an old search that was waiting is not asked for again', async () => {
    weatherReplies = [waiting]
    const { plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(3))

    await plan()

    await expectNoMoreRequests()
  })

  test('stops for the first routes when the backups are asked for again', async () => {
    weatherReplies = [waiting]
    const { search, plan } = openPage()
    await plan()
    await answer(0, madeUpRoutesReply(2))
    await answer(1, routesFailed, 502)
    expect(weatherSent).toHaveLength(1)

    act(() => search.current.retry())
    await wait(60_000)
    expect(search.current).toMatchObject({ step: 'backups', weatherWait: undefined })
    expect(weatherSent).toHaveLength(1)
    await answer(2, madeUpBackupsReply(2, 3))

    expect(weatherSent).toHaveLength(2)
    expect(routeIds(1)).toHaveLength(3)
    expect(search.current.weather?.routes).toHaveLength(3)
  })

  test('is asked for once each time when several parts of the page use the search', async () => {
    weatherReplies = [refused, refused, refused]
    const { search, useSearch, plan } = openPage()
    useSearch()
    await plan()
    await answer(0, madeUpRoutesReply(3))
    const late = useSearch()
    await wait(80_000)
    expect(weatherSent).toHaveLength(3)

    await wait(40_000)

    expect(weatherSent).toHaveLength(4)
    expect(search.current.weather).toBeDefined()
    expect(late.current.weather).toBe(search.current.weather)
  })

  test('stays the same object, as does its error, until there is a new reply', async () => {
    weatherReplies = [busy]
    const { store, plan } = openPage()
    const { result, rerender } = renderHook(() => useTripSearch(), {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    })
    await plan()
    await answer(0, madeUpRoutesReply(3))
    const { weatherError } = result.current
    expect(weatherError).toBeDefined()
    rerender()
    expect(result.current.weatherError).toBe(weatherError)

    act(() => result.current.retryWeather())
    await settle()
    const { weather } = result.current
    expect(weather).toBeDefined()
    rerender()
    expect(result.current.weather).toBe(weather)
  })
})
