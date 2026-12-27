import { act, fireEvent, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import {
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpTrip,
  madeUpWeatherReply,
} from '../../api/madeUpReplies'
import { makeStore } from '../../app/store'
import { openCheckpoint } from '../trip/tripSlice'
import { planTrip } from '../trip/useTripSearch'
import CheckpointDetails from './CheckpointDetails'
import Results from './Results'

vi.mock('./CheckpointDetails', async (importOriginal) => {
  const { default: details } = await importOriginal<typeof import('./CheckpointDetails')>()
  return { default: vi.fn(details) }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const reply = madeUpRoutesReply(3)
const weather = madeUpWeatherReply(reply.routes)

// Redux Toolkit can hold an update until the next frame, 16 ms away, so 20 ms was sometimes too short.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)))

async function openResults(weatherReply: unknown) {
  const replies: unknown[] = [reply, weatherReply]
  const fetch = vi.fn(async () => Response.json(replies.shift()))
  vi.stubGlobal('fetch', fetch)
  const store = makeStore()
  render(
    <Provider store={store}>
      <Results />
    </Provider>,
  )
  act(() => void store.dispatch(planTrip(madeUpTrip)))
  await settle()
  return { store, fetch }
}

// Los Angeles to New York has about 280 on each route.
test("doesn't draw the list again, or ask for anything, when a checkpoint is opened", async () => {
  const { store, fetch } = await openResults(weather)
  screen.getAllByText(weather.routes[0].checkpoints[3].cause_text)
  const drawn = vi.mocked(CheckpointDetails).mock.calls.length
  expect(drawn).toBeGreaterThan(0)
  const asked = fetch.mock.calls.length

  act(() => void store.dispatch(openCheckpoint({ routeId: 'route-1', index: 3 })))
  expect(vi.mocked(CheckpointDetails)).toHaveBeenCalledTimes(drawn)

  act(() => void store.dispatch(openCheckpoint({ routeId: 'route-2', index: 3 })))
  screen.getByRole('heading', { name: 'Checkpoints on Route 2' })
  screen.getAllByText(weather.routes[1].checkpoints[4].cause_text)
  expect(fetch).toHaveBeenCalledTimes(asked)
})

test('shows no level when the weather is busy, and says nothing is being checked', async () => {
  await openResults({ status: 'busy', message: 'The weather service is busy', retry_text: null })

  screen.getByText(reply.routes[0].checkpoints[0].arrival_text)
  expect(screen.queryByText('Checking weather')).toBeNull()
  expect(screen.queryByText(/Low|Unknown/)).toBeNull()
  expect(screen.queryByText(/risk/)).toBeNull()
})

const radios = () => screen.getAllByRole<HTMLInputElement>('radio')
const names = () => radios().map((radio) => radio.closest('label')!.innerHTML.match(/Route \d/)![0])
const selected = () => names().filter((_name, index) => radios()[index].checked)

test("puts the routes in the reply's order, each with its own weather", async () => {
  await openResults(madeUpRecommendedReply())

  expect(names()).toEqual(['Route 2', 'Route 1', 'Route 3'])
  expect(selected()).toEqual(['Route 2'])
  const [second, first, third] = radios().map((radio) => radio.closest('label')!.textContent)
  expect(second).toContain('Weather missing for 50 of 983 miles')
  expect(first).toContain('Severe: 150 miles')
  expect(third).toContain('Ruled out because it has 50 No Travel miles')
  screen.getByRole('heading', { name: 'Checkpoints on Route 2' })
})

test('moves the routes without losing the choice or the place of the keyboard', async () => {
  let sendWeather: (reply: Response) => void = () => {}
  const replies = [
    Response.json(reply),
    new Promise<Response>((resolve) => (sendWeather = resolve)),
  ]
  vi.stubGlobal('fetch', async () => replies.shift())
  const store = makeStore()
  render(
    <Provider store={store}>
      <Results />
    </Provider>,
  )
  act(() => void store.dispatch(planTrip(madeUpTrip)))
  await settle()
  expect(names()).toEqual(['Route 1', 'Route 2', 'Route 3'])
  expect(screen.getAllByText('Checking weather').length).toBeGreaterThan(3)
  const first = radios()[0]
  first.focus()
  // Already selected, so nothing on the page changes.
  fireEvent.click(first)

  sendWeather(Response.json(madeUpRecommendedReply()))
  await settle()

  expect(names()).toEqual(['Route 2', 'Route 1', 'Route 3'])
  expect(selected()).toEqual(['Route 1'])
  expect(document.activeElement).toBe(first)
  expect(screen.queryByText('Checking weather')).toBeNull()
})
