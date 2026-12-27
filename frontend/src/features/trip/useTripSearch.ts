import { skipToken } from '@reduxjs/toolkit/query/react'
import { useMemo } from 'react'
import {
  tripApi,
  type BackupsReply,
  type HeatmapGrid,
  type RoutesReply,
  type TruckRoute,
  type Weather,
} from '../../api/tripApi'
import { useAppDispatch, useAppSelector } from '../../app/hooks'
import type { AppDispatch, RootState } from '../../app/store'
import { canAskAgain, errorMessage } from '../../common/errorMessage'
import {
  askAgainAfterWait,
  useWaitingQuery,
  type Wait,
  type WaitingError,
} from '../../common/useWaitingQuery'
import { clearTrip, startSearch, type Trip } from './tripSlice'

const { getRoutes, getBackups, getWeather } = tripApi.endpoints

export type SearchError = {
  // The box of the form at fault. The form shows these errors.
  field?: keyof Trip
  message: string
  canRetry: boolean
}

export type TripSearch = {
  step: 'idle' | 'routes' | 'backups' | 'weather' | 'ready'
  routes: TruckRoute[]
  // The driver's choice, even one made before the weather was there. Until there is one, the best
  // route's, or before the weather the first route's. Undefined while there are no routes.
  selectedRouteId?: string
  heatmapGrid?: HeatmapGrid
  extraTimeTexts: Record<string, string>
  routeCountNote: string | null
  credit?: string
  // The same object until there is a new reply.
  error?: SearchError

  // Each is the same object until there is a new reply.
  // Only once all of it has arrived.
  weather?: Weather
  weatherWait?: Wait
  weatherError?: WaitingError

  retry: () => void
  // Asks only for the weather, where `retry` would also ask TomTom again for failed backups.
  retryWeather: () => void
  // Stops everything that is running and clears the results.
  cancel: () => void
}

const allRoutes = (firstReply?: RoutesReply, backupsReply?: BackupsReply) => [
  ...(firstReply?.routes ?? []),
  ...(backupsReply?.routes ?? []),
]

// Requests start here and never in useTripSearch. RTK Query's own hooks ask again for a failed
// reply whenever another part of the page starts using them, and each try can use up a TomTom
// request. Replies we already have, and requests still running, are not sent again.
async function askForMissingReplies(dispatch: AppDispatch, getState: () => RootState) {
  const { searchNumber, trip } = getState().trip
  if (!trip) return
  // The driver may have pressed Cancel or Plan during a request.
  const isCurrent = () => {
    const now = getState().trip
    return now.searchNumber === searchNumber && now.trip === trip
  }

  const { data: firstReply } = await dispatch(getRoutes.initiate({ searchNumber, trip }))
  if (!isCurrent() || !firstReply) return
  let backupsReply: BackupsReply | undefined
  if (firstReply.needs_backups) {
    const backups = await dispatch(getBackups.initiate({ searchNumber, trip, firstReply }))
    if (!isCurrent()) return
    backupsReply = backups.data
  }
  const search = {
    searchNumber,
    search_hour: firstReply.search_hour,
    load_lb: trip.load_lb,
    routes: allRoutes(firstReply, backupsReply),
  }
  void dispatch(getWeather.initiate(search, askAgainAfterWait))
}

const savedWeatherSearches = (state: RootState) =>
  tripApi.util.selectCachedArgsForQuery(state, 'getWeather')

// Also stops asking again, and starts the count of refusals from 0.
function forgetWeather(dispatch: AppDispatch, getState: () => RootState) {
  for (const search of savedWeatherSearches(getState())) {
    dispatch(tripApi.util.removeQueryData('getWeather', search))
  }
}

function askAgainForWeather(dispatch: AppDispatch, getState: () => RootState) {
  const searches = savedWeatherSearches(getState())
  // A fast second click on Retry comes before the page redraws.
  if (searches.some((search) => getWeather.select(search)(getState()).isLoading)) return
  dispatch(forgetWeather)
  for (const search of searches) void dispatch(getWeather.initiate(search, askAgainAfterWait))
}

// Aborts the running request and removes the replies, which otherwise stay in memory for ever.
function forgetReplies(dispatch: AppDispatch, getState: () => RootState) {
  const { searchNumber, trip } = getState().trip
  if (!trip) return
  dispatch(forgetWeather)
  const firstReply = getRoutes.select({ searchNumber, trip })(getState()).data
  if (firstReply) {
    dispatch(tripApi.util.removeQueryData('getBackups', { searchNumber, trip, firstReply }))
  }
  dispatch(tripApi.util.removeQueryData('getRoutes', { searchNumber, trip }))
}

export const planTrip = (trip: Trip) => (dispatch: AppDispatch) => {
  dispatch(forgetReplies)
  dispatch(startSearch(trip))
  void dispatch(askForMissingReplies)
}

function readError(error: unknown, trip: Trip): SearchError {
  const field = (error as { data?: { field?: unknown } | null }).data?.field
  return {
    // Only a box the form has, or nobody would show the message.
    ...(typeof field === 'string' && field in trip && { field: field as keyof Trip }),
    message: errorMessage(error, "Couldn't get routes"),
    canRetry: canAskAgain(error),
  }
}

// Only reads the search, so any number of components can use it.
export function useTripSearch(): TripSearch {
  const dispatch = useAppDispatch()
  // One at a time, so a change to the rest of the state, such as the open card, redraws nothing.
  const searchNumber = useAppSelector((state) => state.trip.searchNumber)
  const trip = useAppSelector((state) => state.trip.trip)
  const selectedRouteId = useAppSelector((state) => state.trip.selectedRouteId)

  // currentData, because data can still be the last search's.
  const { currentData: firstReply, error: routesError, isError: haveRoutesFailed } =
    getRoutes.useQueryState(trip ? { searchNumber, trip } : skipToken)
  const { currentData: backupsReply, isError: haveBackupsFailed } = getBackups.useQueryState(
    trip && firstReply?.needs_backups ? { searchNumber, trip, firstReply } : skipToken,
  )

  const routes = useMemo(() => allRoutes(firstReply, backupsReply), [firstReply, backupsReply])
  const error = useMemo(
    () => (trip && haveRoutesFailed ? readError(routesError, trip) : undefined),
    [trip, haveRoutesFailed, routesError],
  )

  const areBackupsMissing = firstReply?.needs_backups && !backupsReply && !haveBackupsFailed
  const { done: weather, wait: weatherWait, error: weatherError } = useWaitingQuery<Weather>(
    getWeather.useQueryState(
      trip && firstReply && !areBackupsMissing
        ? { searchNumber, search_hour: firstReply.search_hour, load_lb: trip.load_lb, routes }
        : skipToken,
    ),
    'Something went wrong on our side',
  )

  function findStep(): TripSearch['step'] {
    if (!trip || haveRoutesFailed) return 'idle'
    if (!firstReply) return 'routes'
    if (areBackupsMissing) return 'backups'
    return weather || weatherError ? 'ready' : 'weather'
  }

  // The backups reply's grid, texts and note cover every route, so they replace the first ones.
  const latestReply = backupsReply ?? firstReply
  return {
    step: findStep(),
    routes,
    // The recommended route, if there is one, is always the first in the order.
    selectedRouteId: selectedRouteId ?? weather?.route_order[0] ?? routes[0]?.id,
    heatmapGrid: latestReply?.heatmap_grid,
    extraTimeTexts: latestReply?.extra_time_texts ?? {},
    routeCountNote: haveBackupsFailed
      ? `Couldn't look for another route. Showing the ${routes.length} we found.`
      : (latestReply?.route_count_note ?? null),
    credit: firstReply?.credit,
    error,
    weather,
    weatherWait,
    weatherError,
    retry: () => {
      dispatch(forgetWeather)
      void dispatch(askForMissingReplies)
    },
    retryWeather: () => dispatch(askAgainForWeather),
    cancel: () => {
      dispatch(forgetReplies)
      dispatch(clearTrip())
    },
  }
}
