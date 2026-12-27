import { skipToken } from '@reduxjs/toolkit/query/react'
import { useMemo } from 'react'
import {
  tripApi,
  type BackupsReply,
  type ForecastSearch,
  type Heatmap,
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
import { askAgain, forget } from './waitingRequests'

const { getRoutes, getBackups, getWeather, getHeatmap } = tripApi.endpoints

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
  sliderSteps?: RoutesReply['slider_steps']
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

  // The same three for the heatmap. It starts once the weather is there, when the step is already
  // 'ready'. Until one of the three is there, it is loading.
  heatmap?: Heatmap
  heatmapWait?: Wait
  heatmapError?: WaitingError

  retry: () => void
  // Asks only for the weather, where `retry` would also ask TomTom again for failed backups.
  retryWeather: () => void
  retryHeatmap: () => void
  // Stops everything that is running and clears the results.
  cancel: () => void
}

// What the weather and the heatmap are asked with, once the backups are there or have failed.
const forecastSearch = (
  searchNumber: number,
  trip: Trip,
  firstReply: RoutesReply,
  backupsReply?: BackupsReply,
): ForecastSearch => ({
  searchNumber,
  search_hour: firstReply.search_hour,
  depart_at: firstReply.depart_at,
  load_lb: trip.load_lb,
  routes: [...firstReply.routes, ...(backupsReply?.routes ?? [])],
  grid_points: (backupsReply ?? firstReply).heatmap_grid.points,
})

const NO_ROUTES: TruckRoute[] = []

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
  const search = forecastSearch(searchNumber, trip, firstReply, backupsReply)
  // The heatmap follows once the weather is done. See getWeather in tripApi.ts.
  void dispatch(getWeather.initiate(search, askAgainAfterWait))
}

function forgetForecasts(dispatch: AppDispatch) {
  dispatch(forget('getWeather'))
  dispatch(forget('getHeatmap'))
}

// Aborts the running request and removes the replies, which otherwise stay in memory for ever.
function forgetReplies(dispatch: AppDispatch, getState: () => RootState) {
  const { searchNumber, trip } = getState().trip
  if (!trip) return
  dispatch(forgetForecasts)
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

  const search = useMemo(
    () => trip && firstReply && forecastSearch(searchNumber, trip, firstReply, backupsReply),
    [searchNumber, trip, firstReply, backupsReply],
  )
  const routes = search?.routes ?? NO_ROUTES
  const error = useMemo(
    () => (trip && haveRoutesFailed ? readError(routesError, trip) : undefined),
    [trip, haveRoutesFailed, routesError],
  )

  const areBackupsMissing = firstReply?.needs_backups && !backupsReply && !haveBackupsFailed
  const finalSearch = search && !areBackupsMissing ? search : skipToken
  const { done: weather, wait: weatherWait, error: weatherError } = useWaitingQuery<Weather>(
    getWeather.useQueryState(finalSearch),
    'Something went wrong on our side',
  )
  const {
    done: heatmap,
    wait: heatmapWait,
    error: heatmapError,
  } = useWaitingQuery<Heatmap>(getHeatmap.useQueryState(finalSearch), "Couldn't load the heatmap")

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
    sliderSteps: firstReply?.slider_steps,
    extraTimeTexts: latestReply?.extra_time_texts ?? {},
    routeCountNote: haveBackupsFailed
      ? `Couldn't look for another route. Showing the ${routes.length} we found.`
      : (latestReply?.route_count_note ?? null),
    credit: firstReply?.credit,
    error,
    weather,
    weatherWait,
    weatherError,
    heatmap,
    heatmapWait,
    heatmapError,
    retry: () => {
      dispatch(forgetForecasts)
      void dispatch(askForMissingReplies)
    },
    retryWeather: () => dispatch(askAgain('getWeather', getWeather.initiate)),
    retryHeatmap: () => dispatch(askAgain('getHeatmap', getHeatmap.initiate)),
    cancel: () => {
      dispatch(forgetReplies)
      dispatch(clearTrip())
    },
  }
}
