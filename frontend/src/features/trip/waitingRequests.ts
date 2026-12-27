import type { ThunkAction, UnknownAction } from '@reduxjs/toolkit'
import { tripApi, type ForecastSearch } from '../../api/tripApi'
import type { AppDispatch, RootState } from '../../app/store'
import { askAgainAfterWait } from '../../common/useWaitingQuery'

// The requests the server can answer with "waiting".
type WaitingRequest = 'getWeather' | 'getHeatmap'

const savedSearches = (state: RootState, name: WaitingRequest) =>
  tripApi.util.selectCachedArgsForQuery(state, name)

// Aborts it if it is running, stops asking again, and starts the count of refusals from 0.
export const forget =
  (name: WaitingRequest) => (dispatch: AppDispatch, getState: () => RootState) => {
    for (const search of savedSearches(getState(), name)) {
      dispatch(tripApi.util.removeQueryData(name, search))
    }
  }

// The endpoint's own `initiate`.
type Ask = (
  search: ForecastSearch,
  options: typeof askAgainAfterWait,
) => ThunkAction<unknown, RootState, unknown, UnknownAction>

export const askAgain =
  (name: WaitingRequest, ask: Ask) => (dispatch: AppDispatch, getState: () => RootState) => {
    const { select } = tripApi.endpoints[name]
    const searches = savedSearches(getState(), name)
    // A fast second click on Retry comes before the page redraws.
    if (searches.some((search) => select(search)(getState()).isLoading)) return
    dispatch(forget(name))
    for (const search of searches) void dispatch(ask(search, askAgainAfterWait))
  }
