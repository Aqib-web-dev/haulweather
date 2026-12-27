import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { madeUpRoutesReply } from '../../api/madeUpReplies'
import type { RouteWeather } from '../../api/tripApi'
import RouteSummary from './RouteSummary'

// Texts that nobody could work out from the numbers, so they must come from the reply.
const route = {
  ...madeUpRoutesReply(1).routes[0],
  id: 'route-7',
  name: 'Route seven',
  distance_text: '1 made-up mile',
  time_text: '2 h made-up driving + 3 h rest',
  total_text: '4 h made-up total',
}
const estimate = 'Estimate. Leaves out shorter breaks.'
const weather: RouteWeather = {
  id: 'route-7',
  average_text: 'Average risk made up',
  short_average_text: 'average risk made up, but short',
  miles_by_level: [
    { level: 'no_travel', miles_text: '11 made-up miles' },
    { level: 'severe', miles_text: '12 made-up miles' },
    { level: 'high', miles_text: '13 made-up miles' },
    { level: 'moderate', miles_text: '14 made-up miles' },
    { level: 'low', miles_text: '15 made-up miles' },
    { level: 'unknown', miles_text: '16 made-up miles' },
  ],
  missing_text: 'Weather missing for some made-up miles',
  ruled_out_text: 'Ruled out for a made-up reason',
  checkpoints: [],
}
const levelMiles = [
  'No Travel: 11 made-up miles',
  'Severe: 12 made-up miles',
  'High: 13 made-up miles',
  'Moderate: 14 made-up miles',
  'Low: 15 made-up miles',
  'Unknown: 16 made-up miles',
].join(' ')

function renderSummary(props: Partial<ComponentProps<typeof RouteSummary>> = {}) {
  const onSelect = vi.fn()
  render(
    <RouteSummary
      route={route}
      extraTimeText="6 made-up hours longer"
      isSelected={false}
      isCheckingWeather={false}
      onSelect={onSelect}
      {...props}
    />,
  )
  return onSelect
}

const details = () => {
  const description = document.getElementById(radio().getAttribute('aria-describedby')!)!
  return [...description.children].map((line) => line.textContent!.trim())
}
const radio = () => screen.getByRole<HTMLInputElement>('radio', { name: 'Route seven' })

test('shows every text of the reply unchanged, and that it is an estimate', () => {
  renderSummary()

  for (const text of [
    route.name,
    route.total_text,
    '6 made-up hours longer',
    route.distance_text,
    route.time_text,
    estimate,
  ]) {
    expect(screen.getAllByText(text, { exact: true })).toHaveLength(1)
  }
  expect(details()).toHaveLength(5)
})

test('is named after its route, with the rest read out after it', () => {
  renderSummary()

  expect(details()).toEqual([
    route.total_text,
    '6 made-up hours longer',
    route.distance_text,
    route.time_text,
    estimate,
  ])
})

test.each([route.name, route.total_text, estimate])('is selected by a tap on "%s"', (text) => {
  const onSelect = renderSummary()

  fireEvent.click(screen.getByText(text))

  expect(onSelect).toHaveBeenCalledTimes(1)
})

test.each([true, false])('says whether it is selected: %s', (isSelected) => {
  renderSummary({ isSelected })

  expect(radio().checked).toBe(isSelected)
})

test('adds the weather of the reply unchanged, with the miles in its order', () => {
  renderSummary({ weather })

  expect(details().slice(5)).toEqual([
    weather.ruled_out_text,
    weather.average_text,
    weather.missing_text,
    levelMiles,
  ])
})

test('leaves out what the reply leaves out', () => {
  renderSummary({ weather: { ...weather, missing_text: null, ruled_out_text: null } })

  expect(details().slice(5)).toEqual([weather.average_text, levelMiles])
})

test('says the weather is being checked only while it is', () => {
  renderSummary({ isCheckingWeather: true })

  expect(details().slice(5)).toEqual(['Checking weather'])
})

// It tells the page not to move the driver to the recommended route.
test('says so when the route that is already selected is tapped', () => {
  const onSelect = renderSummary({ isSelected: true })

  fireEvent.click(screen.getByText(route.name))

  expect(onSelect).toHaveBeenCalledTimes(1)
})
