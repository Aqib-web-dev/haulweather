import { skipToken } from '@reduxjs/toolkit/query/react'
import { useMemo } from 'react'
import { tripApi, type HeatmapGrid, type TruckRoute } from '../../api/tripApi'
import { useAppDispatch, useAppSelector } from '../../app/hooks'
import type { AppDispatch, RootState } from '../../app/store'
import { errorMessage } from '../../common/errorMessage'
import { clearTrip, startSearch, type Trip } from './tripSlice'

const { getRoutes, getBackups } = tripApi.endpoints

// Asking again can't help with a form error, no truck route or the daily limit.
const REFUSED_STATUSES: unknown[] = [400, 422, 429]

export type SearchError = {
  // The box of the form at fault. The form shows these errors.
  field?: keyof Trip
  message: string
  canRetry: boolean
}

export type TripSearch = {
  step: 'idle' | 'routes' | 'backups' | 'ready'
  routes: TruckRoute[]
  // The first route's until the driver chooses one. Undefined while there are no routes.
  selectedRouteId?: string
  heatmapGrid?: HeatmapGrid
  extraTimeTexts: Record<string, string>
  routeCountNote: string | null
  credit?: string
  // The same object until there is a new reply.
  error?: SearchError
  retry: () => void
  cancel: () => void
}

// Requests start here and never in useTripSearch. RTK Query's own hooks ask again for a failed
// reply whenever another part of the page starts using them, and each try can use up a TomTom
// request. Replies we already have, and requests still running, are not sent again.
async function askForMissingReplies(dispatch: AppDispatch, getState: () => RootState) {
  const { searchNumber, trip } = getState().trip
  if (!trip) return
  const { data } = await dispatch(getRoutes.initiate({ searchNumber, trip }))
  const isCurrent = getState().trip.trip === trip
  if (isCurrent && data?.needs_backups) {
    dispatch(getBackups.initiate({ searchNumber, trip, firstReply: data }))
  }
}

// Aborts the running request and removes the replies, which otherwise stay in memory for ever.
function forgetReplies(dispatch: AppDispatch, getState: () => RootState) {
  const { searchNumber, trip } = getState().trip
  if (!trip) return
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
  const { status, data } = error as { status?: unknown; data?: { field?: unknown } | null }
  const field = data?.field
  return {
    // Only a box the form has, or nobody would show the message.
    ...(typeof field === 'string' && field in trip && { field: field as keyof Trip }),
    message: errorMessage(error, "Couldn't get routes"),
    canRetry: !REFUSED_STATUSES.includes(status),
  }
}

// Only reads the search, so any number of components can use it.
export function useTripSearch(): TripSearch {
  const dispatch = useAppDispatch()
  const { searchNumber, trip, selectedRouteId } = useAppSelector((state) => state.trip)

  // currentData, because data can still be the last search's.
  const { currentData: firstReply, error: routesError, isError: haveRoutesFailed } =
    getRoutes.useQueryState(trip ? { searchNumber, trip } : skipToken)
  const { currentData: backupsReply, isError: haveBackupsFailed } = getBackups.useQueryState(
    trip && firstReply?.needs_backups ? { searchNumber, trip, firstReply } : skipToken,
  )

  const routes = useMemo(
    () => [...(firstReply?.routes ?? []), ...(backupsReply?.routes ?? [])],
    [firstReply, backupsReply],
  )
  const error = useMemo(
    () => (trip && haveRoutesFailed ? readError(routesError, trip) : undefined),
    [trip, haveRoutesFailed, routesError],
  )

  function findStep(): TripSearch['step'] {
    if (!trip || haveRoutesFailed) return 'idle'
    if (!firstReply) return 'routes'
    const isWaiting = firstReply.needs_backups && !backupsReply && !haveBackupsFailed
    return isWaiting ? 'backups' : 'ready'
  }

  // The backups reply's grid, texts and note cover every route, so they replace the first ones.
  const latestReply = backupsReply ?? firstReply
  return {
    step: findStep(),
    routes,
    selectedRouteId: selectedRouteId ?? routes[0]?.id,
    heatmapGrid: latestReply?.heatmap_grid,
    extraTimeTexts: latestReply?.extra_time_texts ?? {},
    routeCountNote: haveBackupsFailed
      ? `Couldn't look for another route. Showing the ${routes.length} we found.`
      : (latestReply?.route_count_note ?? null),
    credit: firstReply?.credit,
    error,
    retry: () => void dispatch(askForMissingReplies),
    cancel: () => {
      dispatch(forgetReplies)
      dispatch(clearTrip())
    },
  }
}
