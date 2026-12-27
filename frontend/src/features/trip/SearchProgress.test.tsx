import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import SearchProgress from './SearchProgress'

const longTrip = 'Long trips can take 30 seconds or more'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

type Props = ComponentProps<typeof SearchProgress>

function renderProgress(first: Partial<Props>) {
  const retry = vi.fn()
  const cancel = vi.fn()
  const retryWeather = vi.fn()
  const progress = (props: Partial<Props>) => (
    <SearchProgress
      step="idle"
      routeCountNote={null}
      retry={retry}
      cancel={cancel}
      retryWeather={retryWeather}
      {...props}
    />
  )
  const { rerender } = render(progress(first))
  return { retry, cancel, retryWeather, show: (next: Partial<Props>) => rerender(progress(next)) }
}

const wait = (milliseconds: number) => act(() => vi.advanceTimersByTime(milliseconds))
const status = () => screen.getByRole('status')

test('shows nothing before the first search', () => {
  renderProgress({ step: 'idle' })

  expect(status().textContent).toBe('')
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('names each step, and Cancel stops the search', () => {
  const { cancel, show } = renderProgress({ step: 'routes' })
  expect(status().textContent).toBe('Finding truck routes')

  show({ step: 'backups' })
  expect(status().textContent).toBe('Looking for another route')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(cancel).toHaveBeenCalledTimes(1)

  show({ step: 'weather' })
  expect(status().textContent).toBe('Checking the weather')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(cancel).toHaveBeenCalledTimes(2)

  show({ step: 'ready' })
  expect(status().textContent).toBe('')
  expect(screen.queryByRole('button')).toBeNull()
})

test('says that long trips take a while at 10 seconds, not 9', () => {
  renderProgress({ step: 'routes' })

  wait(9_999)
  expect(screen.queryByText(longTrip)).toBeNull()

  wait(1)
  screen.getByText(longTrip)
})

test('counts the 10 seconds from the start of the search, through every step', () => {
  const { show } = renderProgress({ step: 'routes' })
  wait(6_000)
  show({ step: 'backups' })
  wait(3_000)
  show({ step: 'weather' })
  wait(1_000)
  screen.getByText(longTrip)

  show({ step: 'ready' })
  expect(screen.queryByText(longTrip)).toBeNull()

  show({ step: 'routes' })
  wait(9_999)
  expect(screen.queryByText(longTrip)).toBeNull()
})

test('has only new words read out, in a place that is there from the start', () => {
  const { show } = renderProgress({ step: 'idle' })
  const before = status()

  show({ step: 'routes' })
  wait(10_000)

  expect(status()).toBe(before)
  expect(status().getAttribute('aria-atomic')).toBe('false')
  // Not read out with the steps.
  expect(status().contains(screen.getByRole('button', { name: 'Cancel' }))).toBe(false)
})

test('shows an error once, with Retry when asking again can help', () => {
  const { retry, show } = renderProgress({
    error: { message: "Couldn't get routes", canRetry: true },
  })
  expect(screen.getAllByText("Couldn't get routes")).toHaveLength(1)
  expect(screen.getByRole('alert').textContent).toContain("Couldn't get routes")
  expect(status().textContent).toBe('')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(retry).toHaveBeenCalledTimes(1)

  show({ error: { message: 'No truck route between these places', canRetry: false } })
  screen.getByText('No truck route between these places')
  expect(screen.queryByRole('button')).toBeNull()
})

test('leaves an error that belongs to a box to the form', () => {
  renderProgress({
    error: { field: 'destination', message: 'The two places must be different', canRetry: false },
  })

  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByText('The two places must be different')).toBeNull()
})

test('shows why there are fewer than 3 routes, once and with no Retry', () => {
  const note = "Couldn't look for another route. Showing the 2 we found."
  renderProgress({ step: 'ready', routeCountNote: note })

  expect(screen.getAllByText(note)).toHaveLength(1)
  expect(status().textContent).toBe(note)
  expect(screen.queryByRole('button')).toBeNull()
})

const waitOf = (seconds: number) => ({ seconds, until: Date.now() + seconds * 1000 })

test('counts down the wait for the rest of the weather, beside its step', () => {
  const { show } = renderProgress({ step: 'weather', weatherWait: waitOf(40) })
  const seen = () => status().querySelector('[aria-hidden="true"]')?.textContent
  screen.getByText('Checking the weather')
  expect(seen()).toBe('Getting the rest of the weather in 40 seconds')
  wait(3_000)
  expect(seen()).toBe('Getting the rest of the weather in 37 seconds')

  show({ step: 'weather' })

  expect(status().textContent).toBe('Checking the weather')
})

// A slow Open-Meteo can mean many waits of 1 second, one after another.
test('changes nothing on the page during many short waits', async () => {
  const { show } = renderProgress({ step: 'weather' })
  wait(10_000)
  const changes = vi.fn()
  const observer = new MutationObserver(changes)
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })

  for (let count = 0; count < 5; count += 1) {
    show({ step: 'weather', weatherWait: waitOf(1) })
    wait(1_000)
    show({ step: 'weather' })
    wait(1_000)
  }
  await act(async () => {})

  expect(changes).not.toHaveBeenCalled()
  observer.disconnect()
})

test('shows why there is no weather, with a Retry for the weather only', () => {
  const { retry, retryWeather, show } = renderProgress({
    step: 'ready',
    weatherError: { message: 'The weather service is busy', canRetry: true },
  })
  expect(screen.getByRole('alert').textContent).toContain('The weather service is busy')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(retryWeather).toHaveBeenCalledTimes(1)
  expect(retry).not.toHaveBeenCalled()

  show({
    step: 'ready',
    weatherError: { message: 'Plan the trip again to see the weather', canRetry: false },
  })
  screen.getByText('Plan the trip again to see the weather')
  expect(screen.queryByRole('button')).toBeNull()
})
