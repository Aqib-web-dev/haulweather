import { act, renderHook } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { Provider } from 'react-redux'
import { madeUpBackupsReply, madeUpRoutesReply, madeUpTrip } from '../../api/madeUpReplies'
import { makeStore } from '../../app/store'
import { selectRoute } from './tripSlice'
import { planTrip, useTripSearch } from './useTripSearch'

type Sent = { path: string; body: unknown; signal: AbortSignal; answer: (reply: Response) => void }

let sent: Sent[]

beforeEach(() => {
  vi.useFakeTimers()
  sent = []
  // Each request waits for the test to answer it, even after it is aborted.
  vi.stubGlobal('fetch', async (request: Request) => {
    const body = await request.json()
    return new Promise<Response>((answer) => {
      sent.push({ path: new URL(request.url).pathname, body, signal: request.signal, answer })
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
