import { madeUpTrip } from '../../api/madeUpReplies'
import {
  chooseHeatmapButton,
  clearTrip,
  closeCheckpoint,
  moveSlider,
  openCheckpoint,
  selectRoute,
  startSearch,
  tripSlice,
} from './tripSlice'

const { reducer } = tripSlice
const searching = reducer(undefined, startSearch(madeUpTrip))
const opened = reducer(searching, openCheckpoint({ routeId: 'route-2', index: 3 }))

test('opening a checkpoint selects its route too', () => {
  expect(searching.openCheckpoint).toBeNull()
  expect(opened).toMatchObject({
    openCheckpoint: { routeId: 'route-2', index: 3 },
    selectedRouteId: 'route-2',
  })
})

test('closing it keeps the route', () => {
  expect(reducer(opened, closeCheckpoint())).toEqual({ ...opened, openCheckpoint: null })
})

test.each([
  ['another route', selectRoute('route-1')],
  ['a new search', startSearch(madeUpTrip)],
  ['Cancel', clearTrip()],
])('%s closes it', (_what, action) => {
  expect(reducer(opened, action).openCheckpoint).toBeNull()
})

test("the slider's hour stays with its search, and the next one starts at the departure", () => {
  expect(searching.sliderHour).toBe(0)
  const moved = reducer(opened, moveSlider(24))
  // The card shows the risk on arrival, so it stays.
  expect(moved).toEqual({ ...opened, sliderHour: 24 })
  expect(reducer(moved, selectRoute('route-1')).sliderHour).toBe(24)
  expect(reducer(moved, closeCheckpoint()).sliderHour).toBe(24)

  expect(reducer(moved, startSearch(madeUpTrip)).sliderHour).toBe(0)
  expect(reducer(moved, clearTrip()).sliderHour).toBe(0)
})

test('the heatmap opens on Overall, and each search goes back to it', () => {
  expect(searching.heatmapButton).toBe('overall')
  const atHour24 = reducer(opened, moveSlider(24))
  const chosen = reducer(atHour24, chooseHeatmapButton('rain'))
  // The slider's hour and the open card stay.
  expect(chosen).toEqual({ ...atHour24, heatmapButton: 'rain' })
  expect(reducer(chosen, moveSlider(30)).heatmapButton).toBe('rain')
  expect(reducer(chosen, selectRoute('route-1')).heatmapButton).toBe('rain')

  expect(reducer(chosen, startSearch(madeUpTrip)).heatmapButton).toBe('overall')
  expect(reducer(chosen, clearTrip()).heatmapButton).toBe('overall')
})

test('a search after Cancel gets a new number, so it never shows the cancelled one', () => {
  const next = reducer(reducer(searching, clearTrip()), startSearch(madeUpTrip))
  expect(next.searchNumber).toBe(searching.searchNumber + 1)
})
