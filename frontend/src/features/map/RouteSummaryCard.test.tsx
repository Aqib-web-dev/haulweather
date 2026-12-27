import { render, screen } from '@testing-library/react'
import { madeUpRecommendedReply, madeUpRoutesReply } from '../../api/madeUpReplies'
import RouteSummaryCard from './RouteSummaryCard'

// Texts that the page could not work out from the numbers.
const route = {
  ...madeUpRoutesReply(1).routes[0],
  name: 'Route seven',
  distance_text: '1 made-up mile',
  total_text: '4 h made-up total',
}
const weather = {
  ...madeUpRecommendedReply().routes[0],
  average_text: 'The long text',
  short_average_text: 'the short made-up text',
}
const summary = () => screen.getByRole('group', { name: 'Summary of Route seven' }).textContent

test("shows the reply's total time, miles and average risk", () => {
  render(<RouteSummaryCard route={route} weather={weather} isCheckingWeather={false} />)
  expect(summary()).toBe('4 h made-up total, 1 made-up mile, the short made-up text')
})

test('says the weather is being checked until it is there', () => {
  render(<RouteSummaryCard route={route} isCheckingWeather />)
  expect(summary()).toBe('4 h made-up total, 1 made-up mile, Checking weather')
})

test('has only the time and the miles when the weather failed', () => {
  render(<RouteSummaryCard route={route} isCheckingWeather={false} />)
  expect(summary()).toBe('4 h made-up total, 1 made-up mile')
})
