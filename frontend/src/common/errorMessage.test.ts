import { errorMessage } from './errorMessage'

const fallback = "Can't search places right now"
const limit = "You've reached today's limit. Try again in about 3 hours."

afterEach(() => {
  vi.restoreAllMocks()
})

test('says the driver is offline when there is no internet', () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

  expect(errorMessage({ status: 'FETCH_ERROR', error: 'TypeError' }, fallback)).toBe(
    "You're offline",
  )
})

test("uses the server's message", () => {
  const error = { status: 429, data: { code: 'limit_reached', message: limit } }

  expect(errorMessage(error, fallback)).toBe(limit)
})

test.each([
  ['a failed connection', { status: 'FETCH_ERROR', error: 'TypeError' }],
  ['a time out', { status: 'TIMEOUT_ERROR', error: 'TimeoutError' }],
  ['a reply that is not JSON', { status: 'PARSING_ERROR', originalStatus: 502, data: '<html>' }],
  ['a reply with no message', { status: 500, data: null }],
  ['an error thrown by the page', { name: 'Error', message: 'x is undefined' }],
])('uses the fallback for %s', (_name, error) => {
  expect(errorMessage(error, fallback)).toBe(fallback)
})
