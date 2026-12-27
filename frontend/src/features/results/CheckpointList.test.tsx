import { render, screen, within } from '@testing-library/react'
import { madeUpRoutesReply, madeUpWeatherReply } from '../../api/madeUpReplies'
import CheckpointList from './CheckpointList'

const [madeUpRoute] = madeUpRoutesReply(1).routes
const [first, second, third] = madeUpRoute.checkpoints

const listed = () => within(screen.getByRole('list')).getAllByRole('listitem')
const rows = () => listed().map((row) => [...row.children].map((text) => text.textContent))

test('shows each mile and arrival text of the reply unchanged, in order', () => {
  render(
    <CheckpointList
      isCheckingWeather={false}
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
      isCheckingWeather={false}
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

test('adds the level, cause and readings of each checkpoint in the reply', () => {
  const [{ checkpoints: weather }] = madeUpWeatherReply([madeUpRoute]).routes
  render(<CheckpointList route={madeUpRoute} weather={weather} isCheckingWeather={false} />)

  expect(rows()).toHaveLength(madeUpRoute.checkpoints.length)
  listed().forEach((row, index) => {
    const { cause_text, gust_text, wind_text, rain_text, snow_text } = weather[index]
    const { mile_text, arrival_text } = madeUpRoute.checkpoints[index]
    const [mile, details] = row.children
    expect(mile.textContent).toBe(mile_text)
    const [cause, arrival, readings] = details.children
    expect([cause.textContent, arrival.textContent]).toEqual([cause_text, arrival_text])
    const texts = (role: string) =>
      within(readings as HTMLElement).getAllByRole(role).map((text) => text.textContent)
    expect(texts('term')).toEqual(['Gusts', 'Sustained wind', 'Rain', 'Snow'])
    expect(texts('definition')).toEqual([gust_text, wind_text, rain_text, snow_text])
  })
})

test('says "Checking weather" on each one while it is checked, with no readings', () => {
  render(<CheckpointList route={madeUpRoute} isCheckingWeather />)

  expect(screen.getAllByText('Checking weather')).toHaveLength(madeUpRoute.checkpoints.length)
  expect(screen.queryAllByRole('term')).toEqual([])
})

// The map is where a checkpoint is tapped.
test('has nothing to tap', () => {
  const [{ checkpoints: weather }] = madeUpWeatherReply([madeUpRoute]).routes
  render(<CheckpointList route={madeUpRoute} weather={weather} isCheckingWeather={false} />)

  expect(screen.queryAllByRole('button')).toEqual([])
  expect(screen.queryAllByRole('link')).toEqual([])
})
