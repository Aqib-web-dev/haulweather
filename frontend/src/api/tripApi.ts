import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import type { Level } from '../common/levels'
import { askAgainAfterWait, countRefusals, type ReplyOrWait } from '../common/useWaitingQuery'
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
  // Where the truck is at each hour on the slider, from 0 to 48.
  truck_positions: LongitudeLatitude[]
  // The trip takes longer than the slider's 48 hours.
  arrives_after_slider: boolean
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

export type CheckpointWeather = {
  level: Level
  cause_text: string
  gust_text: string
  wind_text: string
  rain_text: string
  snow_text: string
}

export type RouteWeather = {
  id: string
  average_text: string
  // For the middle of a sentence.
  short_average_text: string
  // All six levels, the worst first and unknown last.
  miles_by_level: { level: Level; miles_text: string }[]
  missing_text: string | null
  ruled_out_text: string | null
  checkpoints: CheckpointWeather[]
}

export type Recommendation = {
  // Null when no route is recommended. The headline and reasons then say why.
  route_id: string | null
  headline: string
  reasons: string[]
  // Where on the recommended route its tag goes.
  tag_checkpoint_index: number | null
}

// The routes and their checkpoints are in the order they were sent.
export type Weather = {
  status: 'done'
  runs_past_forecast_note: string | null
  // The ids, the best first.
  route_order: string[]
  recommendation: Recommendation
  routes: RouteWeather[]
}

export type HeatmapButton = 'overall' | 'wind' | 'rain' | 'snow'
// One text for each place, in the order they were sent. Its 49 digits are the levels at each hour
// from the departure on.
type LevelDigits = Record<HeatmapButton, string[]>
export type Heatmap = {
  status: 'done'
  grid: LevelDigits
  checkpoints: LevelDigits
}

type RoutesSearch = { searchNumber: number; trip: Trip }
type BackupsSearch = RoutesSearch & { firstReply: RoutesReply }
// For the weather and then the heatmap, which cover the same routes.
export type ForecastSearch = {
  searchNumber: number
  search_hour: string
  depart_at: string
  load_lb: number
  routes: TruckRoute[]
  grid_points: LongitudeLatitude[]
}

// Not the whole search, which holds whole route lines.
const forecastKey = ({ queryArgs: { searchNumber, routes } }: { queryArgs: ForecastSearch }) => ({
  searchNumber,
  routeIds: routes.map((route) => route.id),
})
const countForecastRefusals = countRefusals('The weather service is busy')

// The whole route. Each piece starts with the point the one before ended on, so that is left out.
function joinLines(checkpoints: Checkpoint[]): LongitudeLatitude[] {
  return checkpoints.flatMap(({ line }, index) => (index === 0 ? line : line.slice(1)))
}

// A failed request is never sent again by itself, because a routes one can use up a TomTom lookup.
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
    // Start it with askAgainAfterWait, or it stops at the first wait.
    getWeather: build.query<ReplyOrWait<Weather>, ForecastSearch>({
      query: ({ search_hour, load_lb, routes }) => ({
        url: 'weather',
        method: 'POST',
        body: {
          search_hour,
          load_lb,
          routes: routes.map((route) => ({
            id: route.id,
            name: route.name,
            distance_miles: route.distance_miles,
            driving_seconds: route.driving_seconds,
            rest_seconds: route.rest_seconds,
            checkpoints: route.checkpoints.map(({ mile, latitude, longitude, arrive_at }) => ({
              mile,
              latitude,
              longitude,
              arrive_at,
            })),
          })),
        },
      }),
      serializeQueryArgs: forecastKey,
      merge: countForecastRefusals,
      // Runs once for each request, however many components read it. So the heatmap is asked for
      // once, and only when all of the weather is there. `initiate` finishes at the first wait.
      async onQueryStarted(search, { dispatch, queryFulfilled, getCacheEntry }) {
        await queryFulfilled.catch(() => {}) // failed, or no longer wanted
        // Undefined once the search is forgotten.
        const { data: reply, isSuccess } = getCacheEntry()
        if (!isSuccess || reply?.status !== 'done') return
        void dispatch(tripApi.endpoints.getHeatmap.initiate(search, askAgainAfterWait))
      },
    }),
    // Started by the weather, above.
    getHeatmap: build.query<ReplyOrWait<Heatmap>, ForecastSearch>({
      query: ({ search_hour, load_lb, depart_at, grid_points, routes }) => ({
        url: 'heatmap',
        method: 'POST',
        body: {
          search_hour,
          load_lb,
          depart_at,
          // As they came. The server looks up its saved forecasts by the exact place.
          grid_points,
          checkpoints: routes.flatMap(({ checkpoints }) =>
            checkpoints.map(({ longitude, latitude }) => [longitude, latitude]),
          ),
        },
      }),
      serializeQueryArgs: forecastKey,
      merge: countForecastRefusals,
    }),
  }),
})

export const { useLazySearchPlacesQuery } = tripApi
