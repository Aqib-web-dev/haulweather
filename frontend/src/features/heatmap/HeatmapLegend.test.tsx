import { render, screen } from '@testing-library/react'
import { LEVELS, type Level } from '../../common/levels'
import LevelSwatch from '../../common/LevelSwatch'
import HeatmapLegend from './HeatmapLegend'

test('shows the word and swatch of every level, from the lowest, with Unknown last', () => {
  render(<HeatmapLegend />)

  const legend = screen.getByRole('group', { name: 'Risk levels' })
  expect([...legend.children].map((item) => item.textContent)).toEqual([
    'Low',
    'Moderate',
    'High',
    'Severe',
    'No Travel',
    'Unknown',
  ])
  for (const level of Object.keys(LEVELS) as Level[]) {
    const swatch = render(<LevelSwatch level={level} />).container.innerHTML
    expect(screen.getByText(LEVELS[level].word).innerHTML).toContain(swatch)
  }
})
