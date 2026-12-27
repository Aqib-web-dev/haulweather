import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'

export type Place = {
  label: string
  latitude: number
  longitude: number
  state_code: string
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
  }),
})

export const { useLazySearchPlacesQuery } = tripApi
