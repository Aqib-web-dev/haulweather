import { render, screen, within } from '@testing-library/react'
import {
  madeUpMissingReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpWeatherReply,
} from '../../api/madeUpReplies'
import type { Weather } from '../../api/tripApi'
import RecommendationCard from './RecommendationCard'

const region = (container: HTMLElement) => container.querySelector('[aria-live="polite"]')!
const reasons = () =>
  within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.textContent)

// Texts that the page could not make up itself.
const weather: Weather = {
  ...madeUpRecommendedReply(),
  runs_past_forecast_note: 'A made-up note',
  recommendation: {
    route_id: 'route-2',
    headline: 'A made-up headline',
    reasons: ['the last made-up reason', 'A first one, with a comma'],
    tag_checkpoint_index: 6,
  },
}

test('shows every text of the reply unchanged, in its order', () => {
  const { container } = render(<RecommendationCard weather={weather} />)

  screen.getByRole('heading', { level: 2, name: 'A made-up headline' })
  expect(reasons()).toEqual(['the last made-up reason', 'A first one, with a comma'])
  expect(region(container).textContent).toBe(
    'A made-up headlinethe last made-up reasonA first one, with a commaA made-up note',
  )
})

test.each([
  ['no route is safe', madeUpWeatherReply(madeUpRoutesReply(3).routes)],
  ['the weather is missing', madeUpMissingReply()],
])('says why there is no recommendation when %s, with no Retry', (_when, reply) => {
  render(<RecommendationCard weather={reply} />)

  screen.getByRole('heading', { name: reply.recommendation.headline })
  expect(reasons()).toEqual(reply.recommendation.reasons)
  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryAllByText(/leaving earlier/)).toHaveLength(reply.runs_past_forecast_note ? 1 : 0)
})

// Screen readers only read out what is added to something they already know.
test('is on the page and empty before the weather, and is then read out as a whole', () => {
  const { container, rerender } = render(<RecommendationCard />)
  const before = region(container)
  expect(before.textContent).toBe('')
  expect(before.getAttribute('aria-atomic')).toBe('true')

  rerender(<RecommendationCard weather={weather} />)

  expect(region(container)).toBe(before)
  expect(before.textContent).toContain('A made-up headline')
})
