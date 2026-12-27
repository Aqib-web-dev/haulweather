import { render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import App from './App'
import { makeStore } from './store'

test('shows the app name, the form and what the map area is for', () => {
  render(
    <Provider store={makeStore()}>
      <App />
    </Provider>,
  )

  screen.getByRole('heading', { level: 1, name: 'haulweather' })
  screen.getByRole('button', { name: 'Plan' })
  screen.getByText('Enter a trip to see its routes here.')
})
