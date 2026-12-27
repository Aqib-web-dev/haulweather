import { act, renderHook } from '@testing-library/react'
import { Provider } from 'react-redux'
import {
  madeUpBackupsReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpTrip,
  madeUpWeatherReply,
} from '../../api/madeUpReplies'
import type { TruckRoute, Weather } from '../../api/tripApi'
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
import { openCheckpoint, selectRoute } from './tripSlice'
import { useTripSearch } from './useTripSearch'

startServer()

const failure = () =>
  Response.json({ message: 'Something went wrong on our side' }, { status: 500 })
const routeIds = (index: number) =>
  (server.weatherSent[index].body as { routes: TruckRoute[] }).routes.map(({ id }) => id)

async function answerWeather(index: number, body: unknown) {
  server.weatherSent[index].answer(Response.json(body))
  await settle()
}

test('is asked for straight away when no backups are needed, with only what it takes', async () => {
  server.isWeatherHeld = true
  const { search, plan } = openPage()
  const reply = madeUpRoutesReply(3)
  await plan()
  expect(server.weatherSent).toHaveLength(0)

  await answer(0, reply)

  expect(search.current).toMatchObject({
    step: 'weather',
    routes: reply.routes,
    weather: undefined,
  })
  expect(server.weatherSent).toHaveLength(1)
  expect(server.weatherSent[0].body).toEqual({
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
  server.isWeatherHeld = true
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(1))
  await wait(60_000)
  expect(search.current.step).toBe('backups')
  expect(server.weatherSent).toHaveLength(0)

  await answer(1, madeUpBackupsReply(1, 3))

  expect(search.current.step).toBe('weather')
  expect(server.weatherSent).toHaveLength(1)
  expect(routeIds(0)).toEqual(['route-1', 'route-2', 'route-3'])
})

test('covers the first routes when the backups fail', async () => {
  server.isWeatherHeld = true
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(2))
  expect(server.weatherSent).toHaveLength(0)

  await answer(1, routesFailed, 502)

  expect(search.current.step).toBe('weather')
  expect(server.weatherSent).toHaveLength(1)
  expect(routeIds(0)).toEqual(['route-1', 'route-2'])
})

test('is never asked for when there are no routes', async () => {
  const { plan } = openPage()
  await plan()
  await answer(0, routesFailed, 502)

  await wait(60_000)

  expect(server.weatherSent).toHaveLength(0)
})

test('shows nothing but the wait until all of it is there', async () => {
  server.weatherReplies = Array.from({ length: 5 }, () => waiting)
  const { search, plan } = openPage()
  await plan()
  const reply = madeUpRoutesReply(3)
  const { routes } = reply
  await answer(0, reply)
  for (let count = 1; count <= 5; count += 1) {
    expect(server.weatherSent).toHaveLength(count)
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
  server.weatherSent.forEach(({ body }) => expect(body).toEqual(server.weatherSent[0].body))
  await expectNoMoreRequests()
})

test('is busy at the fourth refusal. Retry repeats only it, and counts from 0', async () => {
  server.weatherReplies = Array.from({ length: 7 }, () => refused)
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
  expect(server.weatherSent).toHaveLength(4)
  await expectNoMoreRequests()

  act(() => search.current.retryWeather())
  await settle()
  expect(search.current).toMatchObject({ step: 'weather', weatherError: undefined })
  await wait(100_000)
  expect(search.current.step).toBe('weather')
  await wait(40_000)

  expect(search.current.step).toBe('ready')
  expect(search.current.weather?.routes).toHaveLength(2)
  expect(server.weatherSent).toHaveLength(8)
  // The backups that failed are not asked for again.
  expect(paths()).toEqual(['/api/routes', '/api/routes/backups'])
})

test.each([
  ['busy', () => busy, 'The weather service is busy. Try again in about 40 minutes'],
  ['a failure', failure, 'Something went wrong on our side'],
  ['an error page', () => new Response('', { status: 502 }), 'Something went wrong on our side'],
])('keeps the routes after %s, and Retry gets the weather', async (_name, reply, message) => {
  server.weatherReplies = [reply()]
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
  expect(server.weatherSent).toHaveLength(2)
  expect(server.weatherSent[1].body).toEqual(server.weatherSent[0].body)
  expect(server.sent).toHaveLength(1)
})

// A failure keeps the reply before it, and the refusals counted in it.
test('counts the refusals from 0 on a Retry after a failure', async () => {
  server.weatherReplies = [refused, failure(), refused, refused, refused]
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
  server.weatherReplies = [busy]
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(3))
  server.isWeatherHeld = true

  act(() => {
    search.current.retryWeather()
    search.current.retryWeather()
  })
  await settle()

  expect(server.weatherSent).toHaveLength(2)
  expect(server.weatherSent[1].signal.aborted).toBe(false)
  await answerWeather(1, madeUpWeatherReply(madeUpRoutesReply(3).routes))
  expect(search.current.weather?.routes).toHaveLength(3)
})

test.each([
  [429, "You've reached today's limit. Try again in about 3 hours."],
  [400, 'Plan the trip again to see the weather'],
])('offers no Retry after %i, and keeps the routes', async (status, message) => {
  server.weatherReplies = [Response.json({ message }, { status })]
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
  server.weatherReplies = [waiting]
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
  server.isWeatherHeld = true
  const { search, plan, savedReplies } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(3))
  expect(server.weatherSent[0].signal.aborted).toBe(false)

  act(() => search.current.cancel())
  expect(server.weatherSent[0].signal.aborted).toBe(true)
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
  server.sent[1].answer(Response.json(madeUpBackupsReply(2, 3)))

  act(() => search.current.cancel())
  await settle()

  expect(server.weatherSent).toHaveLength(0)
})

test('of an old search stops at a new one, and its late reply changes nothing', async () => {
  server.isWeatherHeld = true
  const { search, plan, savedReplies } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(3))
  await answerWeather(0, waiting)
  await wait(40_000)
  expect(server.weatherSent).toHaveLength(2)

  await plan() // the very same trip
  expect(server.weatherSent[1].signal.aborted).toBe(true)
  await answerWeather(1, madeUpWeatherReply(madeUpRoutesReply(3).routes))
  expect(search.current).toMatchObject({ step: 'routes', weather: undefined })
  await wait(60_000)
  expect(server.weatherSent).toHaveLength(2)

  await answer(1, madeUpRoutesReply(3))
  expect(search.current).toMatchObject({ step: 'weather', weather: undefined })
  expect(server.weatherSent).toHaveLength(3)
  expect(savedReplies()).toHaveLength(2)
})

test('is not asked for when the same trip is planned again during the backups', async () => {
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(2))

  await plan()

  expect(search.current.step).toBe('routes')
  expect(server.weatherSent).toHaveLength(0)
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
  server.weatherReplies = [waiting]
  const { plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(3))

  await plan()

  await expectNoMoreRequests()
})

test('stops for the first routes when the backups are asked for again', async () => {
  server.weatherReplies = [waiting]
  const { search, plan } = openPage()
  await plan()
  await answer(0, madeUpRoutesReply(2))
  await answer(1, routesFailed, 502)
  expect(server.weatherSent).toHaveLength(1)

  act(() => search.current.retry())
  await wait(60_000)
  expect(search.current).toMatchObject({ step: 'backups', weatherWait: undefined })
  expect(server.weatherSent).toHaveLength(1)
  await answer(2, madeUpBackupsReply(2, 3))

  expect(server.weatherSent).toHaveLength(2)
  expect(routeIds(1)).toHaveLength(3)
  expect(search.current.weather?.routes).toHaveLength(3)
})

test('is asked for once each time when several parts of the page use the search', async () => {
  server.weatherReplies = [refused, refused, refused]
  const { search, useSearch, plan } = openPage()
  useSearch()
  await plan()
  await answer(0, madeUpRoutesReply(3))
  const late = useSearch()
  await wait(80_000)
  expect(server.weatherSent).toHaveLength(3)

  await wait(40_000)

  expect(server.weatherSent).toHaveLength(4)
  expect(search.current.weather).toBeDefined()
  expect(late.current.weather).toBe(search.current.weather)
})

test('stays the same object, as does its error, until there is a new reply', async () => {
  server.weatherReplies = [busy]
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

describe('once the weather is there', () => {
  const recommended = madeUpRecommendedReply()
  const noneRecommended: Weather = {
    ...madeUpWeatherReply(madeUpRoutesReply(3).routes),
    route_order: ['route-3', 'route-1', 'route-2'],
  }

  async function openBeforeWeather() {
    server.isWeatherHeld = true
    const page = openPage()
    await page.plan()
    await answer(0, madeUpRoutesReply(3))
    expect(page.search.current.selectedRouteId).toBe('route-1')
    const answerWeather = async (weather: Weather) => {
      server.weatherSent[0].answer(Response.json(weather))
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
