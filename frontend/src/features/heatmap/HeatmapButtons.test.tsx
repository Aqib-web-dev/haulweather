import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { Provider } from 'react-redux'
import { makeStore } from '../../app/store'
import { chooseHeatmapButton } from '../trip/tripSlice'
import HeatmapButtons from './HeatmapButtons'

function openButtons({ isReady = true } = {}) {
  const store = makeStore()
  render(
    <Provider store={store}>
      <HeatmapButtons isReady={isReady} />
    </Provider>,
  )
  return { store, chosen: () => store.getState().trip.heatmapButton }
}
const group = () => screen.getByRole('group', { name: 'Heatmap shows' })
const buttons = () => within(group()).getAllByRole<HTMLButtonElement>('button')
const button = (name: string) => within(group()).getByRole('button', { name })
const pressed = () =>
  buttons()
    .filter((each) => each.getAttribute('aria-pressed') === 'true')
    .map((each) => each.textContent)

test('has the four in order, and starts on Overall', () => {
  openButtons()
  expect(buttons().map((each) => each.textContent)).toEqual(['Overall', 'Wind', 'Rain', 'Snow'])
  expect(pressed()).toEqual(['Overall'])
})

test.each([
  ['Wind', 'wind'],
  ['Rain', 'rain'],
  ['Snow', 'snow'],
])('%s is chosen with a press, and Overall again with another', (name, value) => {
  const { chosen } = openButtons()

  fireEvent.click(button(name))
  expect(chosen()).toBe(value)
  expect(pressed()).toEqual([name])

  fireEvent.click(button('Overall'))
  expect(chosen()).toBe('overall')
  expect(pressed()).toEqual(['Overall'])
})

test('a press on the chosen one keeps it', () => {
  const { chosen } = openButtons()
  fireEvent.click(button('Overall'))
  expect(chosen()).toBe('overall')

  fireEvent.click(button('Rain'))
  fireEvent.click(button('Rain'))
  expect(chosen()).toBe('rain')
  expect(pressed()).toEqual(['Rain'])
})

test('shows what the store says', () => {
  const { store } = openButtons()
  act(() => store.dispatch(chooseHeatmapButton('snow')))
  expect(pressed()).toEqual(['Snow'])
})

test('is one stop for Tab, and the arrow keys go from one to the next', () => {
  const { chosen } = openButtons()
  const stops = () => buttons().filter((each) => each.tabIndex === 0).map((each) => each.textContent)
  expect(stops()).toEqual(['Overall'])
  act(() => button('Overall').focus())

  for (const name of ['Wind', 'Rain', 'Snow', 'Overall']) {
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(button(name))
  }
  // Only Enter, Space or a tap chooses.
  expect(chosen()).toBe('overall')
})

test('is off until the heatmap is ready', () => {
  const { chosen } = openButtons({ isReady: false })
  expect(buttons().map(({ disabled }) => disabled)).toEqual([true, true, true, true])
  fireEvent.click(button('Wind'))
  expect(chosen()).toBe('overall')
})
