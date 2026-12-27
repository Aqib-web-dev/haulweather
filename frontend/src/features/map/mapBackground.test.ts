import { madeUpBackground } from './madeUpBackground'
import { getMapBackground } from './mapBackground'

let signal: AbortSignal

// Like the browser's own, a request that is aborted fails, even halfway through its reply.
function answerWith(reply: (whenAborted: (fail: (reason: unknown) => void) => void) => unknown) {
  const fetchStyle = vi.fn((_address: string, options: { signal: AbortSignal }) => {
    signal = options.signal
    return reply((fail) => signal.addEventListener('abort', () => fail(signal.reason)))
  })
  vi.stubGlobal('fetch', fetchStyle)
  return fetchStyle
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const plainBackground = {
  hasFailed: true,
  style: {
    version: 8,
    sources: {},
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#f2f3f0' } }],
  },
}

test("gives OpenFreeMap's Positron style", async () => {
  const fetchStyle = answerWith(async () => Response.json(madeUpBackground))

  expect(await getMapBackground()).toEqual({ style: madeUpBackground, hasFailed: false })
  expect(fetchStyle).toHaveBeenCalledTimes(1)
  expect(fetchStyle.mock.calls[0][0]).toBe('https://tiles.openfreemap.org/styles/positron')
  expect(vi.getTimerCount()).toBe(0)
})

test.each([
  ['the request fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ['the server fails', async () => Response.json(madeUpBackground, { status: 503 })],
  ['the reply is not JSON', async () => new Response('<html>')],
])('gives a plain background and says so when %s', async (_name, reply) => {
  answerWith(reply)

  expect(await getMapBackground()).toEqual(plainBackground)
  expect(vi.getTimerCount()).toBe(0)
})

test.each([
  ['nothing', null],
  ['a list', []],
  ['an error message', { message: 'Not found' }],
  ['another version', { ...madeUpBackground, version: 7 }],
  ['no sources', { ...madeUpBackground, sources: undefined }],
  ['empty sources', { ...madeUpBackground, sources: null }],
  ['sources in a list', { ...madeUpBackground, sources: [] }],
  ['no layers', { ...madeUpBackground, layers: undefined }],
  ['layers not in a list', { ...madeUpBackground, layers: {} }],
  ['an empty layer', { ...madeUpBackground, layers: [null] }],
  ['a layer with no type', { ...madeUpBackground, layers: [{ id: 'water' }] }],
])('counts %s as a failure, because it is not a style', async (_name, body) => {
  answerWith(async () => Response.json(body))

  expect(await getMapBackground()).toEqual(plainBackground)
})

test.each([
  [
    'never answers',
    (whenAborted: (fail: (reason: unknown) => void) => void) =>
      new Promise((_answer, fail) => whenAborted(fail)),
  ],
  [
    'stops halfway through its reply',
    async (whenAborted: (fail: (reason: unknown) => void) => void) =>
      new Response(
        new ReadableStream({
          start(stream) {
            stream.enqueue(new TextEncoder().encode('{"version": 8,'))
            whenAborted((reason) => stream.error(reason))
          },
        }),
      ),
  ],
])('gives up at 10 seconds on a style that %s', async (_name, reply) => {
  answerWith(reply)
  const onResult = vi.fn()
  void getMapBackground().then(onResult)

  await vi.advanceTimersByTimeAsync(9_999)
  expect(onResult).not.toHaveBeenCalled()
  expect(signal.aborted).toBe(false)

  await vi.advanceTimersByTimeAsync(1)
  expect(onResult).toHaveBeenCalledWith(plainBackground)
  expect(signal.aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})
