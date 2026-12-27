import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { madeUpRoutesReply } from '../../api/madeUpReplies'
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

function renderSummary(props: Partial<ComponentProps<typeof RouteSummary>> = {}) {
  const onSelect = vi.fn()
  render(
    <RouteSummary
      route={route}
      extraTimeText="6 made-up hours longer"
      isSelected={false}
      onSelect={onSelect}
      {...props}
    />,
  )
  return onSelect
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
  expect(radio().closest('label')!.querySelectorAll('span[id] > span')).toHaveLength(5)
})

test('is named after its route, with the rest read out after it', () => {
  renderSummary()

  const description = document.getElementById(radio().getAttribute('aria-describedby')!)!
  expect([...description.children].map((line) => line.textContent)).toEqual([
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
