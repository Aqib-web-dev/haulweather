import { render } from '@testing-library/react'
import { LEVELS, type Level } from './levels'
import LevelSwatch from './LevelSwatch'

test.each(Object.keys(LEVELS) as Level[])('shows the colour of %s, and says nothing', (level) => {
  const swatch = render(<LevelSwatch level={level} />).container.firstElementChild as HTMLElement

  // The browser writes colours its own way.
  const expected = document.createElement('i')
  expected.style.backgroundColor = LEVELS[level].color
  expect(swatch.style.backgroundColor).toBe(expected.style.backgroundColor)
  expect(swatch.getAttribute('aria-hidden')).toBe('true')
  expect(swatch.textContent).toBe('')
})
