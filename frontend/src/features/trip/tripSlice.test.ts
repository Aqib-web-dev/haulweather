import { madeUpTrip } from '../../api/madeUpReplies'
import {
  clearTrip,
  closeCheckpoint,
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
