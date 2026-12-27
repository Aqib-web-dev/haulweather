import { render, screen, within } from '@testing-library/react'
import { madeUpRoutesReply } from '../../api/madeUpReplies'
import CheckpointList from './CheckpointList'

const [madeUpRoute] = madeUpRoutesReply(1).routes
const [first, second, third] = madeUpRoute.checkpoints

const rows = () =>
  within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .map((row) => [...row.children].map((text) => text.textContent))

test('shows each mile and arrival text of the reply unchanged, in order', () => {
  render(
    <CheckpointList
      route={{
        ...madeUpRoute,
        name: 'Route seven',
        checkpoints: [
          { ...first, mile_text: 'Made-up mile A', arrival_text: 'Made-up time A' },
          { ...second, mile_text: 'Made-up mile B', arrival_text: 'Made-up time B' },
        ],
      }}
    />,
  )

  screen.getByRole('heading', { level: 2, name: 'Checkpoints on Route seven' })
  expect(rows()).toEqual([
    ['Made-up mile A', 'Made-up time A'],
    ['Made-up mile B', 'Made-up time B'],
  ])
})

test('keeps checkpoints apart that are at the same place', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const { longitude, latitude } = first
  const samePlace = { longitude, latitude, mile_text: 'Mile 100' }

  render(
    <CheckpointList
      route={{
        ...madeUpRoute,
        checkpoints: [{ ...second, ...samePlace }, { ...third, ...samePlace }],
      }}
    />,
  )

  expect(rows()).toEqual([
    ['Mile 100', second.arrival_text],
    ['Mile 100', third.arrival_text],
  ])
  expect(logged).not.toHaveBeenCalled()
  logged.mockRestore()
})

// Tapping a checkpoint comes with Feature 4.
test('has nothing to tap', () => {
  render(<CheckpointList route={madeUpRoute} />)

  expect(screen.queryAllByRole('button')).toEqual([])
  expect(screen.queryAllByRole('link')).toEqual([])
})
