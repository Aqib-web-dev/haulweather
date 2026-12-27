import { render } from '@testing-library/react'
import { madeUpRoutesReply, madeUpWeatherReply } from '../../api/madeUpReplies'
import { LEVELS } from '../../common/levels'
import LevelSwatch from '../../common/LevelSwatch'
import CheckpointDetails from './CheckpointDetails'

const [route] = madeUpRoutesReply(1).routes
const [checkpoint] = route.checkpoints
// The first 6 have a level each.
const eachLevel = madeUpWeatherReply([route]).routes[0].checkpoints.slice(0, 6)

const lines = (container: HTMLElement) => [...container.children].map((line) => line.textContent)

test.each(eachLevel)('shows $level with its cause, its swatch and the arrival', (weather) => {
  const { container } = render(
    <CheckpointDetails checkpoint={checkpoint} weather={weather} isCheckingWeather={false} />,
  )

  expect(lines(container)).toEqual([weather.cause_text, checkpoint.arrival_text])
  expect(container.textContent).toContain(LEVELS[weather.level].word)
  const swatch = render(<LevelSwatch level={weather.level} />).container.innerHTML
  expect(container.innerHTML).toContain(swatch)
  expect(container.querySelector('button')).toBeNull()
})

test('covers every level', () => {
  expect(new Set(eachLevel.map(({ level }) => level)).size).toBe(Object.keys(LEVELS).length)
})

test('says the weather is being checked only while it is', () => {
  const show = (isCheckingWeather: boolean) => (
    <CheckpointDetails checkpoint={checkpoint} isCheckingWeather={isCheckingWeather} />
  )
  const { container, rerender } = render(show(true))
  expect(lines(container)).toEqual(['Checking weather', checkpoint.arrival_text])
  expect(container.querySelector('[aria-hidden]')).toBeNull()

  // Such as when the weather service is busy.
  rerender(show(false))
  expect(lines(container)).toEqual([checkpoint.arrival_text])
})
