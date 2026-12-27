import { fireEvent, render, screen, within } from '@testing-library/react'
import { madeUpRoutesReply, madeUpWeatherReply } from '../../api/madeUpReplies'
import CheckpointList from '../results/CheckpointList'
import CheckpointCard from './CheckpointCard'

const [route] = madeUpRoutesReply(1).routes
const [{ checkpoints: weather }] = madeUpWeatherReply([route]).routes

const card = (index?: number, more: object = {}) => (
  <CheckpointCard
    route={route}
    checkpoint={index === undefined ? undefined : route.checkpoints[index]}
    weather={index === undefined ? undefined : weather[index]}
    isCheckingWeather={false}
    onClose={() => {}}
    {...more}
  />
)

const shown = () => screen.getByRole('group', { name: 'Route 1, Mile 150' })
const linesOf = (part: Element) => [...part.children].map((line) => line.textContent)

test.each([
  ['with the weather', { isCheckingWeather: false, weather }],
  ['while it is checked', { isCheckingWeather: true, weather: undefined }],
  ['when it failed', { isCheckingWeather: false, weather: undefined }],
])('says the same as the list %s', (_when, { isCheckingWeather, weather: replies }) => {
  render(
    <>
      {card(3, { isCheckingWeather, weather: replies?.[3] })}
      <CheckpointList route={route} weather={replies} isCheckingWeather={isCheckingWeather} />
    </>,
  )

  const words = linesOf(shown().querySelector('[aria-live]')!)
  const row = within(screen.getByRole('list')).getAllByRole('listitem')[3]
  expect(words.length).toBeGreaterThan(0)
  expect(linesOf(row.children[1]).slice(0, words.length)).toEqual(words)
})

test('reads itself out without moving the focus, and has a button to close it', () => {
  const onClose = vi.fn()
  const { container, rerender } = render(card(undefined))
  // Here before its text, or screen readers don't read it out.
  const announced = container.querySelector('[aria-live="polite"]')!
  expect(announced.textContent).toBe('')
  expect(announced.getAttribute('aria-atomic')).toBe('true')
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByRole('group')).toBeNull()

  rerender(card(3, { onClose }))

  expect(announced.isConnected).toBe(true)
  expect(announced.textContent).toBe(weather[3].cause_text + route.checkpoints[3].arrival_text)
  expect(document.activeElement).toBe(document.body)
  const close = screen.getByRole('button', { name: 'Close' })
  // The button is not part of what is read out.
  expect(announced.contains(close)).toBe(false)
  fireEvent.click(close)
  expect(onClose).toHaveBeenCalledOnce()
})
