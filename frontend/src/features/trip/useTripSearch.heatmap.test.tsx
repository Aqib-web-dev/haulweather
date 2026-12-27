import { act, renderHook } from '@testing-library/react'
import { Provider } from 'react-redux'
import {
  madeUpBackupsReply,
  madeUpHeatmapReply,
  madeUpRoutesReply,
  madeUpTrip,
  madeUpWeatherReply,
} from '../../api/madeUpReplies'
import type { RoutesReply } from '../../api/tripApi'
import {
  answer,
  busy,
  expectNoMoreRequests,
  openPage,
  paths,
  refused,
  routesFailed,
  server,
  settle,
  startServer,
  wait,
  waiting,
} from './madeUpSearch'
import { useTripSearch } from './useTripSearch'

startServer()

const nothing = { heatmap: undefined, heatmapWait: undefined, heatmapError: undefined }

type Places = { grid_points: unknown[]; checkpoints: unknown[] }
const places = (index: number) => server.heatmapSent[index].body as Places
const placesOf = ({ routes, heatmap_grid }: Pick<RoutesReply, 'routes' | 'heatmap_grid'>) => ({
  grid_points: heatmap_grid.points,
  checkpoints: routes.flatMap(({ checkpoints }) =>
    checkpoints.map(({ longitude, latitude }) => [longitude, latitude]),
  ),
})

async function answerHeatmap(index: number, body: unknown) {
  server.heatmapSent[index].answer(Response.json(body))
  await settle()
}

async function openReadyPage() {
  const page = openPage()
  await page.plan()
  await answer(0, madeUpRoutesReply(3))
  expect(page.search.current).toMatchObject({ step: 'ready', weather: { status: 'done' } })
  return page
}

test('is asked for once the weather is done, with every place exactly as it came', async () => {
  server.isWeatherHeld = true
  server.isHeatmapHeld = true
  const { search, plan } = openPage()
  const reply = madeUpRoutesReply(3)
  reply.heatmap_grid.points[0] = [-96.80000000000001, 32.6]
  reply.routes[1].checkpoints[2].longitude = -93.12345678901234
  await plan()
  await answer(0, reply)
  await wait(60_000)
  expect(server.heatmapSent).toHaveLength(0)

  const weather = madeUpWeatherReply(reply.routes)
  server.weatherSent[0].answer(Response.json(weather))
  await settle()

  expect(server.heatmapSent.map(({ body }) => body)).toEqual([
    {
      search_hour: reply.search_hour,
      load_lb: madeUpTrip.load_lb,
      depart_at: reply.depart_at,
      ...placesOf(reply),
    },
  ])
  // The search is finished without it.
  expect(search.current).toMatchObject({ step: 'ready', weather, ...nothing })

  const { routes, weather: weatherBefore, heatmapGrid } = search.current
  const heatmap = madeUpHeatmapReply(places(0))
  await answerHeatmap(0, heatmap)
  expect(search.current).toMatchObject({ step: 'ready', ...nothing, heatmap })
  // Or the map would draw them again.
  expect(search.current.routes).toBe(routes)
  expect(search.current.weather).toBe(weatherBefore)
  expect(search.current.heatmapGrid).toBe(heatmapGrid)
  await expectNoMoreRequests()
})

test('is not asked for while the weather waits, then once', async () => {
  server.weatherReplies = [waiting, waiting]
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(3))
  await wait(79_000)
  expect(server.weatherSent).toHaveLength(2)
  expect(server.heatmapSent).toHaveLength(0)

  await wait(1_000)

  expect(server.weatherSent).toHaveLength(3)
  expect(server.heatmapSent).toHaveLength(1)
  expect(search.current.heatmap).toBeDefined()
  await expectNoMoreRequests()
})

test("waits for the backups, and covers their routes with their reply's grid", async () => {
  const { plan } = openPage()
  const [first, backups] = [madeUpRoutesReply(1), madeUpBackupsReply(1, 3)]
  await plan()
  await answer(0, first)
  await wait(60_000)
  expect(server.heatmapSent).toHaveLength(0)

  await answer(1, backups)

  expect(server.heatmapSent).toHaveLength(1)
  expect(places(0)).toMatchObject(
    placesOf({ ...backups, routes: [...first.routes, ...backups.routes] }),
  )
})

test('covers the first routes when the backups fail', async () => {
  const { plan } = openPage()
  const first = madeUpRoutesReply(2)
  await plan()
  await answer(0, first)

  await answer(1, routesFailed, 502)

  expect(server.heatmapSent).toHaveLength(1)
  expect(places(0)).toMatchObject(placesOf(first))
})

test.each([
  ['is busy', () => busy],
  ['fails', () => new Response('', { status: 502 })],
])('is not asked for when the weather %s, but is after its Retry', async (_name, reply) => {
  server.weatherReplies = [reply()]
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(3))
  await wait(60_000)
  expect(search.current).toMatchObject({ step: 'ready', ...nothing })
  expect(server.heatmapSent).toHaveLength(0)

  act(() => search.current.retryWeather())
  await settle()

  expect(server.heatmapSent).toHaveLength(1)
  expect(search.current.heatmap).toBeDefined()
})

test('is asked for once each time when several parts of the page use the search', async () => {
  server.heatmapReplies = [refused, refused]
  const { search, useSearch, plan } = openPage()
  useSearch()
  await plan()
  await answer(0, madeUpRoutesReply(3))
  const late = useSearch()
  expect(search.current).toMatchObject({ step: 'ready', ...nothing, heatmapWait: { seconds: 40 } })
  await wait(40_000)
  expect(server.heatmapSent).toHaveLength(2)

  await wait(40_000)

  expect(server.heatmapSent).toHaveLength(3)
  expect(places(2)).toEqual(places(0))
  expect(search.current.heatmap).toBeDefined()
  expect(late.current.heatmap).toBe(search.current.heatmap)
  await expectNoMoreRequests()
})

test('is busy at the fourth refusal. Retry repeats only it, and counts from 0', async () => {
  server.heatmapReplies = Array.from({ length: 7 }, () => refused)
  const { search } = await openReadyPage()
  await wait(110_000)
  expect(search.current.heatmapWait).toBeDefined()

  await wait(20_000)
  expect(search.current).toMatchObject({
    step: 'ready',
    weather: { status: 'done' },
    ...nothing,
    heatmapError: { message: 'The weather service is busy', canRetry: true },
  })
  expect(server.heatmapSent).toHaveLength(4)
  await expectNoMoreRequests()

  act(() => search.current.retryHeatmap())
  await wait(130_000)

  expect(search.current.heatmap).toBeDefined()
  expect(server.heatmapSent).toHaveLength(8)
  expect(server.weatherSent).toHaveLength(1)
  expect(paths()).toEqual(['/api/routes'])
})

const failure = (message: string, status: number) => () => Response.json({ message }, { status })

test.each([
  ['busy', () => busy, 'The weather service is busy. Try again in about 40 minutes'],
  ['our own error', failure('Something went wrong on our side', 500), 'Something went wrong on our side'],
  ['an error page', () => new Response('', { status: 502 }), "Couldn't load the heatmap"],
])('keeps the results after %s, and Retry gets the heatmap', async (_name, reply, message) => {
  server.heatmapReplies = [reply()]
  const { search } = await openReadyPage()
  const { weather, routes } = search.current
  expect(search.current).toMatchObject({ ...nothing, heatmapError: { message, canRetry: true } })
  expect(search.current.weatherError).toBeUndefined()

  act(() => search.current.retryHeatmap())
  await settle()

  expect(search.current).toMatchObject({ ...nothing, heatmap: { status: 'done' } })
  expect(search.current.weather).toBe(weather)
  expect(search.current.routes).toBe(routes)
  expect(server.heatmapSent).toHaveLength(2)
  expect(places(1)).toEqual(places(0))
  expect(server.weatherSent).toHaveLength(1)
  expect(server.sent).toHaveLength(1)
})

test.each([
  [429, "You've reached today's limit. Try again in about 3 hours."],
  [400, 'Plan the trip again to see the weather'],
])('offers no Retry after %i', async (status, message) => {
  server.heatmapReplies = [failure(message, status)()]
  const { search } = await openReadyPage()

  expect(search.current.heatmapError).toEqual({ message, canRetry: false })
  await expectNoMoreRequests()
})

test("says so when the driver's phone is offline", async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  server.isHeatmapHeld = true
  const { search } = await openReadyPage()

  server.heatmapSent[0].answer(Promise.reject(new TypeError('Failed to fetch')))
  await settle()

  expect(search.current.heatmapError).toEqual({ message: "You're offline", canRetry: true })
  expect(search.current.weather).toBeDefined()
})

test('is asked for once when Retry is pressed twice before the page redraws', async () => {
  server.heatmapReplies = [busy]
  const { search } = await openReadyPage()
  server.isHeatmapHeld = true

  act(() => {
    search.current.retryHeatmap()
    search.current.retryHeatmap()
  })
  await settle()

  expect(server.heatmapSent).toHaveLength(2)
  expect(server.heatmapSent[1].signal.aborted).toBe(false)
  await answerHeatmap(1, madeUpHeatmapReply(places(1)))
  expect(search.current.heatmap).toBeDefined()
})

test.each(['a new search', 'Cancel'])(
  'is aborted by %s, and a late reply changes nothing',
  async (by) => {
    server.isHeatmapHeld = true
    const { search, plan, savedReplies } = await openReadyPage()
    const isNew = by === 'a new search'

    if (isNew) await plan() // the very same trip
    else act(() => search.current.cancel())

    expect(server.heatmapSent[0].signal.aborted).toBe(true)
    await answerHeatmap(0, madeUpHeatmapReply(places(0)))
    expect(search.current).toMatchObject({ step: isNew ? 'routes' : 'idle', ...nothing })
    expect(savedReplies()).toHaveLength(isNew ? 1 : 0)
    await expectNoMoreRequests()
  },
)

test('of an old search that was waiting is not asked for again', async () => {
  server.heatmapReplies = [waiting]
  const { search, plan } = await openReadyPage()
  expect(search.current.heatmapWait).toBeDefined()

  await plan()

  expect(search.current).toMatchObject({ step: 'routes', ...nothing })
  await expectNoMoreRequests()
})

test('is never asked for when the search ends just as its weather comes', async () => {
  server.isWeatherHeld = true
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(3))

  server.weatherSent[0].answer(Response.json(madeUpWeatherReply(madeUpRoutesReply(3).routes)))
  act(() => search.current.cancel())
  await settle()

  expect(server.heatmapSent).toHaveLength(0)
})

test('goes when the backups are asked for again, and covers all the routes after', async () => {
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(2))
  await answer(1, routesFailed, 502)
  expect(search.current.heatmap).toBeDefined()

  act(() => search.current.retry())
  await settle()
  expect(search.current).toMatchObject({ step: 'backups', ...nothing })
  const backups = madeUpBackupsReply(2, 3)
  await answer(2, backups)

  expect(server.heatmapSent).toHaveLength(2)
  expect(places(1).grid_points).toEqual(backups.heatmap_grid.points)
  expect(search.current.heatmap?.grid.overall).toHaveLength(backups.heatmap_grid.points.length)
})

// A key made from everything it sends would be thousands of characters long.
test('is saved under the search number and its routes', async () => {
  const { savedReplies } = await openReadyPage()

  expect(savedReplies()).toContain(
    'getHeatmap({"routeIds":["route-1","route-2","route-3"],"searchNumber":1})',
  )
})

test('stays the same object, as does its error, until there is a new reply', async () => {
  server.heatmapReplies = [busy]
  const { store } = await openReadyPage()
  const { result, rerender } = renderHook(() => useTripSearch(), {
    wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
  })
  const { heatmapError } = result.current
  expect(heatmapError).toBeDefined()
  rerender()
  expect(result.current.heatmapError).toBe(heatmapError)

  act(() => result.current.retryHeatmap())
  await settle()
  const { heatmap } = result.current
  expect(heatmap).toBeDefined()
  rerender()
  expect(result.current.heatmap).toBe(heatmap)
})
