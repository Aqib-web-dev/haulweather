import { act, renderHook } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { Provider } from 'react-redux'
import { madeUpHeatmapReply, madeUpTrip, madeUpWeatherReply } from '../../api/madeUpReplies'
import { makeStore } from '../../app/store'
import { planTrip, useTripSearch } from './useTripSearch'

// For the tests of useTripSearch.

type Sent = { path: string; body: unknown; signal: AbortSignal; answer: (reply: Response | Promise<never>) => void }

const quietServer = () => ({
  // The requests that reach TomTom, and apart from them the ones for the weather and the heatmap.
  sent: [] as Sent[],
  weatherSent: [] as Sent[],
  heatmapSent: [] as Sent[],
  // Used up in turn. With none left, the weather is done at once.
  weatherReplies: [] as unknown[],
  isWeatherHeld: false,
  // The same for the heatmap.
  heatmapReplies: [] as unknown[],
  isHeatmapHeld: false,
})

export const server = quietServer()

// Call it once, at the top of a test file.
export function startServer() {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.assign(server, quietServer())
    // Each request waits for the test to answer it, even after it is aborted.
    vi.stubGlobal('fetch', async (request: Request) => {
      const body = await request.json()
      return new Promise<Response>((answer) => {
        const path = new URL(request.url).pathname
        const held = { path, body, signal: request.signal, answer }
        const reply = (given: unknown) =>
          answer(given instanceof Response ? given : Response.json(given))
        if (path === '/api/weather') {
          server.weatherSent.push(held)
          if (server.isWeatherHeld) return
          reply(server.weatherReplies.shift() ?? madeUpWeatherReply(body.routes))
        } else if (path === '/api/heatmap') {
          server.heatmapSent.push(held)
          if (server.isHeatmapHeld) return
          reply(server.heatmapReplies.shift() ?? madeUpHeatmapReply(body))
        } else {
          server.sent.push(held)
        }
      })
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
}

export const paths = () => server.sent.map(({ path }) => path)
export const wait = (milliseconds: number) =>
  act(() => vi.advanceTimersByTimeAsync(milliseconds))
export const settle = () => wait(100)

export async function answer(index: number, body: unknown, status = 200) {
  server.sent[index].answer(Response.json(body, { status }))
  await settle()
}

export async function expectNoMoreRequests() {
  const counts = () => [server.sent, server.weatherSent, server.heatmapSent].map((all) => all.length)
  const before = counts()
  await wait(3_600_000)
  expect(counts()).toEqual(before)
}

export const routesFailed = { code: 'routes_failed', message: "Couldn't get routes" }

// What the weather and the heatmap can answer.
export const waiting = { status: 'waiting', wait_seconds: 40, was_refused: false }
export const refused = { ...waiting, was_refused: true }
export const busy = {
  status: 'busy',
  message: 'The weather service is busy',
  retry_text: 'Try again in about 40 minutes',
}

export function openPage() {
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
