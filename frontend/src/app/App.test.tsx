import { render, screen } from '@testing-library/react'
import App from './App'

test('shows the app name as the heading', () => {
  render(<App />)

  screen.getByRole('heading', { level: 1, name: 'haulweather' })
})
