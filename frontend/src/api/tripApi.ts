import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import type { Trip } from '../features/trip/tripSlice'

export type Place = {
  label: string
  latitude: number
  longitude: number
  state_code: string
}

// As the map wants it: longitude first.
export type LongitudeLatitude = [longitude: number, latitude: number]

export type Checkpoint = {
  mile: number
  latitude: number
  longitude: number
  arrive_at: string
  mile_text: string
  arrival_text: string
  // The piece of road this checkpoint covers. It starts where the one before ends.
  line: LongitudeLatitude[]
}

export type Rest = {
  mile: number
  latitude: number
  longitude: number
  start_at: string
}

export type TruckRoute = {
  id: string
  name: string
  distance_miles: number
  driving_seconds: number
  rest_seconds: number
  distance_text: string
  time_text: string
  total_text: string
  checkpoints: Checkpoint[]
  rests: Rest[]
}

export type HeatmapGrid = {
  spacing_degrees: number
  is_approximate: boolean
  points: LongitudeLatitude[]
}

export type RoutesReply = {
  depart_at: string
  search_hour: string
  origin_time_zone: string
  needs_backups: boolean
  route_count_note: string | null
  credit: string
  slider_steps: { day_time_text: string; time_text: string }[]
  routes: TruckRoute[]
  extra_time_texts: Record<string, string>
  heatmap_grid: HeatmapGrid
}

// `routes` has only the new ones. The rest covers every route and replaces the first reply's.
export type BackupsReply = Pick<
  RoutesReply,
  'routes' | 'extra_time_texts' | 'route_count_note' | 'heatmap_grid'
>

type RoutesSearch = { searchNumber: number; trip: Trip }
type BackupsSearch = RoutesSearch & { firstReply: RoutesReply }

// The whole route. Each piece starts with the point the one before ended on, so that is left out.
function joinLines(checkpoints: Checkpoint[]): LongitudeLatitude[] {
  return checkpoints.flatMap(({ line }, index) => (index === 0 ? line : line.slice(1)))
}

// Never retried automatically, because each try can use up a TomTom lookup.
export const tripApi = createApi({
  reducerPath: 'tripApi',
  baseQuery: fetchBaseQuery({
    // A full address, because a relative one fails in the tests.
    baseUrl: `${window.location.origin}/api`,
    // Longer than the back end's 60 seconds: a sleeping server takes about a minute to wake.
    timeout: 150_000,
  }),
  endpoints: (build) => ({
    searchPlaces: build.query<{ places: Place[] }, string>({
      query: (text) => ({ url: 'places', params: { text } }),
    }),
    // Both are saved under the search number only, because the rest holds whole route lines.
    getRoutes: build.query<RoutesReply, RoutesSearch>({
      query: ({ trip }) => ({ url: 'routes', method: 'POST', body: trip }),
      serializeQueryArgs: ({ queryArgs }) => queryArgs.searchNumber,
    }),
    getBackups: build.query<BackupsReply, BackupsSearch>({
      query: ({ trip, firstReply }) => ({
        url: 'routes/backups',
        method: 'POST',
        body: {
          origin: trip.origin,
          destination: trip.destination,
          depart_at: firstReply.depart_at,
          interval_miles: trip.interval_miles,
          kept_routes: firstReply.routes.map((route) => ({
            id: route.id,
            driving_seconds: route.driving_seconds,
            line: joinLines(route.checkpoints),
          })),
        },
      }),
      serializeQueryArgs: ({ queryArgs }) => queryArgs.searchNumber,
    }),
  }),
})

export const { useLazySearchPlacesQuery } = tripApi
