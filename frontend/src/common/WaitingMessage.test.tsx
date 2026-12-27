import { act, render } from '@testing-library/react'
import WaitingMessage from './WaitingMessage'

const text = 'Getting the rest of the weather'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

const wait = (milliseconds: number) => act(() => vi.advanceTimersByTime(milliseconds))

function renderWait(seconds: number) {
  const message = (length: number) => (
    <WaitingMessage text={text} wait={{ seconds: length, until: Date.now() + length * 1000 }} />
  )
  const { container, rerender } = render(message(seconds))
  return {
    seen: () => container.querySelector('[aria-hidden="true"]')?.textContent,
    readOut: () => container.querySelector('p:not([aria-hidden])')?.textContent,
    container,
    showNew: (length: number) => rerender(message(length)),
  }
}

test('counts down each second to "1 second", and never to 0', () => {
  const { seen } = renderWait(40)
  expect(seen()).toBe('Getting the rest of the weather in 40 seconds')

  wait(1_000)
  expect(seen()).toBe('Getting the rest of the weather in 39 seconds')
  wait(37_000)
  expect(seen()).toBe('Getting the rest of the weather in 2 seconds')
  wait(1_000)
  expect(seen()).toBe('Getting the rest of the weather in 1 second')
  wait(5_000)
  expect(seen()).toBe('Getting the rest of the weather in 1 second')
})

test('has the wait read out once, not every second', () => {
  const { container, readOut } = renderWait(40)
  const spoken = container.querySelector('p:not([aria-hidden])')!.firstChild
  expect(readOut()).toBe('Getting the rest of the weather in 40 seconds')

  wait(20_000)

  expect(readOut()).toBe('Getting the rest of the weather in 40 seconds')
  expect(container.querySelector('p:not([aria-hidden])')!.firstChild).toBe(spoken)
})

test('starts again at a new wait of the same length', () => {
  const { seen, showNew } = renderWait(40)
  wait(39_500)

  showNew(40)
  expect(seen()).toContain('in 40 seconds')
  wait(1_000)

  expect(seen()).toContain('in 39 seconds')
})

// A phone stops the page's timers while another app is open.
test('shows the time that is really left when the page wakes up', () => {
  const { seen } = renderWait(40)

  vi.setSystemTime(Date.now() + 25_000)
  wait(1_000)

  expect(seen()).toContain('in 14 seconds')
})

test('says nothing for waits under 5 seconds, which would only flicker', () => {
  const { container, seen, showNew } = renderWait(1)
  expect(container.textContent).toBe('')

  showNew(4)
  expect(container.textContent).toBe('')

  showNew(5)
  expect(seen()).toContain('in 5 seconds')
})
