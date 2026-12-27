import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { Place } from '../../api/tripApi'

export type Trip = {
  origin: Place
  destination: Place
  // As typed, in the starting place's local time. The back end works out the time zone.
  departure_local: string
  load_lb: number
  interval_miles: number
}

type TripState = {
  searchNumber: number
  trip: Trip | null
  // Null until the driver chooses one.
  selectedRouteId: string | null
}

const initialState: TripState = { searchNumber: 0, trip: null, selectedRouteId: null }

export const tripSlice = createSlice({
  name: 'trip',
  initialState,
  reducers: {
    startSearch(state, action: PayloadAction<Trip>) {
      state.searchNumber += 1
      state.trip = action.payload
      state.selectedRouteId = null
    },
    // The number stays, so the next search never gets a cancelled one's.
    clearTrip(state) {
      state.trip = null
      state.selectedRouteId = null
    },
    selectRoute(state, action: PayloadAction<string>) {
      state.selectedRouteId = action.payload
    },
  },
})

export const { startSearch, clearTrip, selectRoute } = tripSlice.actions
