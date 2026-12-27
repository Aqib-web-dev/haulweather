import { configureStore } from '@reduxjs/toolkit'
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { act, render, renderHook } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { Provider } from 'react-redux'
import {
  askAgainAfterWait,
  countRefusals,
  useWaitingQuery,
  type ReplyOrWait,
} from './useWaitingQuery'
import WaitingMessage from './WaitingMessage'

// Neither the weather nor the heatmap, because both use this.
type Lunch = { status: 'done'; dish: string }

const lunchApi = createApi({
  baseQuery: fetchBaseQuery({ baseUrl: `${window.location.origin}/api`, timeout: 150_000 }),
  endpoints: (build) => ({
    getLunch: build.query<ReplyOrWait<Lunch>, number>({
      query: () => 'lunch',
      merge: countRefusals('The kitchen is busy'),
    }),
  }),
})
const { getLunch } = lunchApi.endpoints

const failureText = "Couldn't get lunch"
const planned = (wait_seconds: number) => ({ status: 'waiting', wait_seconds, was_refused: false })
const refused = { status: 'waiting', wait_seconds: 60, was_refused: true }
const done = { status: 'done', dish: 'Soup' }
const busy = { status: 'busy', message: 'The kitchen is busy', retry_text: null }

let replies: unknown[]
let requests: AbortSignal[]

beforeEach(() => {
  vi.useFakeTimers()
  replies = []
  requests = []
  vi.stubGlobal('fetch', async (request: Request) => {
    requests.push(request.signal)
    if (replies.length === 0) return new Promise(() => {}) // never answered
    const reply = replies.shift()
    if (reply instanceof Error) throw reply
    return reply instanceof Response ? reply : Response.json(reply)
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds))
const settle = () => wait(100)

function openPage() {
  const store = configureStore({
    reducer: { [lunchApi.reducerPath]: lunchApi.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(lunchApi.middleware),
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <Provider store={store}>{children}</Provider>
    </StrictMode>
  )
  const useReader = () =>
    renderHook(() => useWaitingQuery(getLunch.useQueryState(1), failureText), { wrapper })
  return {
    ...useReader(),
    useReader,
    // RTK Query tells the page about a removal at the next frame.
    forget: async () => {
      act(() => store.dispatch(lunchApi.util.removeQueryData('getLunch', 1)))
      await settle()
    },
    ask: async (...given: unknown[]) => {
      replies = given
      act(() => void store.dispatch(getLunch.initiate(1, askAgainAfterWait)))
      await settle()
    },
  }
}

const nothing = { done: undefined, wait: undefined, error: undefined }
const HOUR_MS = 3_600_000

async function expectNoMoreRequests() {
  const count = requests.length
  await wait(HOUR_MS)
  expect(requests).toHaveLength(count)
}

test('has nothing before the first reply', async () => {
  const { result, ask } = openPage()
  expect(result.current).toEqual(nothing)

  await ask()

  expect(result.current).toEqual(nothing)
  expect(requests).toHaveLength(1)
})

test('asks again after the wait the server sent, not before, and stops when done', async () => {
  const { result, ask } = openPage()
  await ask(planned(40), planned(7), done)
  expect(result.current).toEqual({ ...nothing, wait: { seconds: 40, until: expect.any(Number) } })

  await wait(39_800)
  expect(requests).toHaveLength(1)
  await wait(200)
  expect(requests).toHaveLength(2)

  await wait(6_700)
  expect(result.current.wait?.seconds).toBe(7)
  expect(requests).toHaveLength(2)
  await wait(400)
  expect(requests).toHaveLength(3)
  expect(result.current).toEqual({ ...nothing, done })
  await expectNoMoreRequests()
})

test('starts each wait again when the server sends the same one twice', async () => {
  const { result, ask } = openPage()
  await ask(planned(40), planned(40), planned(40))
  const starts = [result.current.wait!.until]

  await wait(40_000)
  starts.push(result.current.wait!.until)
  await wait(40_000)
  starts.push(result.current.wait!.until)

  expect(requests).toHaveLength(3)
  expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(40_000)
  expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(40_000)
  expect(starts[2]).toBeGreaterThan(Date.now() + 39_000)
})

test('has no wait while it is asking again', async () => {
  const { result, ask } = openPage()
  await ask(planned(5))
  expect(result.current.wait).toBeDefined()

  await wait(5_000)

  expect(requests).toHaveLength(2)
  expect(result.current).toEqual(nothing)
})

test('gets there after three refusals, even when each one is the same', async () => {
  const { result, ask } = openPage()
  await ask(refused, refused, refused, done)
  for (let count = 1; count <= 3; count += 1) {
    expect(requests).toHaveLength(count)
    expect(result.current.wait?.seconds).toBe(60)
    await wait(60_000)
  }

  expect(result.current).toEqual({ ...nothing, done })
})

test('is busy at the fourth refusal, and asks no more', async () => {
  const { result, ask } = openPage()
  await ask(refused, refused, refused, refused, done)

  await wait(180_000)

  expect(requests).toHaveLength(4)
  expect(result.current).toEqual({
    ...nothing,
    error: { message: 'The kitchen is busy', canRetry: true },
  })
  await expectNoMoreRequests()
})

test('counts only refusals, with any other waits between them', async () => {
  const { result, ask } = openPage()
  const waits = [planned(1), refused, planned(1), planned(1), refused, planned(1), refused]
  await ask(...waits, planned(1), planned(1), refused, done)

  await wait(10 * 60_000)

  expect(requests).toHaveLength(10)
  expect(result.current.error?.message).toBe('The kitchen is busy')
})

test('goes on for as many waits as it takes when none is a refusal', async () => {
  const { result, ask } = openPage()
  await ask(...Array.from({ length: 30 }, () => planned(1)), done)

  await wait(29_000)
  expect(result.current.error).toBeUndefined()
  await wait(10_000)

  expect(requests).toHaveLength(31)
  expect(result.current).toEqual({ ...nothing, done })
})

test.each([
  ['busy', busy, 'The kitchen is busy', true],
  [
    'busy until a known time',
    { ...busy, retry_text: 'Try again in about 40 minutes' },
    'The kitchen is busy. Try again in about 40 minutes',
    true,
  ],
  ['no network', new TypeError('Failed to fetch'), failureText, true],
  [
    'our own error',
    Response.json({ message: 'Something went wrong on our side' }, { status: 500 }),
    'Something went wrong on our side',
    true,
  ],
  ['an error page', new Response('Bad gateway', { status: 502 }), failureText, true],
  [
    'the daily limit',
    Response.json({ message: "You've reached today's limit." }, { status: 429 }),
    "You've reached today's limit.",
    false,
  ],
  [
    'an old search',
    Response.json({ message: 'Order again to see lunch' }, { status: 400 }),
    'Order again to see lunch',
    false,
  ],
])('stops after a wait and then %s', async (_name, reply, message, canRetry) => {
  const { result, ask } = openPage()
  await ask(planned(40), reply, done)

  await wait(40_000)

  expect(requests).toHaveLength(2)
  expect(result.current).toEqual({ ...nothing, error: { message, canRetry } })
  await expectNoMoreRequests()
})

test("says when the driver is offline, and keeps saying it until it's asked again", async () => {
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const { result, rerender, ask } = openPage()
  await ask(new TypeError('Failed to fetch'))
  expect(result.current.error).toEqual({ message: "You're offline", canRetry: true })
  const { error } = result.current

  onLine.mockReturnValue(true)
  rerender()

  expect(result.current.error).toBe(error)
})

test('stops when it is forgotten during a wait', async () => {
  const { result, ask, forget } = openPage()
  await ask(planned(40), done)

  await forget()

  expect(result.current).toEqual(nothing)
  await expectNoMoreRequests()
})

test('aborts the request when it is forgotten while asking again', async () => {
  const { result, ask, forget } = openPage()
  await ask(planned(40))
  await wait(40_000)
  expect(requests[1].aborted).toBe(false)

  await forget()

  expect(requests[1].aborted).toBe(true)
  expect(result.current).toEqual(nothing)
  await expectNoMoreRequests()
})

test('starts counting again when it is forgotten and asked again', async () => {
  const { result, ask, forget } = openPage()
  await ask(refused, refused, refused, new TypeError('Failed to fetch'))
  await wait(180_000)
  expect(result.current.error).toBeDefined()

  await forget()
  await ask(refused, refused, refused, done)
  await wait(180_000)

  expect(result.current).toEqual({ ...nothing, done })
})

test('asks once each time, however many parts of the page read it', async () => {
  const { result, ask, useReader } = openPage()
  const second = useReader()
  await ask(refused, refused, refused, done)
  const third = useReader()
  await wait(60_000)
  second.unmount()
  await wait(60_000)
  expect(requests).toHaveLength(3)

  await wait(60_000)

  expect(requests).toHaveLength(4)
  expect(third.result.current).toEqual({ ...nothing, done })
  expect(result.current).toEqual(third.result.current)
})

test('shows the time that is really left to a part of the page that appears during a wait', async () => {
  const { ask, useReader } = openPage()
  await ask(planned(40))
  await wait(25_000)

  const late = useReader().result.current.wait!
  const { container } = render(<WaitingMessage text="Lunch" wait={late} />)

  expect(container.querySelector('[aria-hidden="true"]')?.textContent).toBe('Lunch in 15 seconds')
})

test('asks nothing again when a part of the page appears after a failure', async () => {
  const { ask, useReader } = openPage()
  await ask(new TypeError('Failed to fetch'), done)

  expect(useReader().result.current.error?.message).toBe(failureText)
  await expectNoMoreRequests()
})

// A driver may use another app during a wait.
test('asks again on time while the page is hidden', async () => {
  const { result, ask } = openPage()
  await ask(planned(40), done)
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('blur'))
  })

  await wait(40_000)

  expect(result.current.done).toEqual(done)
})

test('gives the same objects until there is a new reply', async () => {
  const { result, rerender, ask } = openPage()
  await ask(planned(40), done)
  const during = result.current
  rerender()
  expect(result.current).toBe(during)

  await wait(40_000)
  const after = result.current
  rerender()
  expect(result.current).toBe(after)
})
