import { act, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import { madeUpRoutesReply, madeUpTrip, madeUpWeatherReply } from '../../api/madeUpReplies'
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

async function openResults(weatherReply: unknown) {
  const replies = [reply, weatherReply]
  const fetch = vi.fn(async () => Response.json(replies.shift()))
  vi.stubGlobal('fetch', fetch)
  const store = makeStore()
  render(
    <Provider store={store}>
      <Results />
    </Provider>,
  )
  act(() => void store.dispatch(planTrip(madeUpTrip)))
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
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
})
