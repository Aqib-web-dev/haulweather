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

// Named by its place in the route's list, as two checkpoints can be at the same place on the map.
export type CheckpointPlace = { routeId: string; index: number }

type TripState = {
  searchNumber: number
  trip: Trip | null
  // Null until the driver chooses one.
  selectedRouteId: string | null
  // The one whose card is open. Always the selected route's.
  openCheckpoint: CheckpointPlace | null
}

const initialState: TripState = {
  searchNumber: 0,
  trip: null,
  selectedRouteId: null,
  openCheckpoint: null,
}

export const tripSlice = createSlice({
  name: 'trip',
  initialState,
  reducers: {
    startSearch(state, action: PayloadAction<Trip>) {
      state.searchNumber += 1
      state.trip = action.payload
      state.selectedRouteId = null
      state.openCheckpoint = null
    },
    // The number stays, so the next search never gets a cancelled one's.
    clearTrip(state) {
      state.trip = null
      state.selectedRouteId = null
      state.openCheckpoint = null
    },
    selectRoute(state, action: PayloadAction<string>) {
      state.selectedRouteId = action.payload
      state.openCheckpoint = null
    },
    openCheckpoint(state, action: PayloadAction<CheckpointPlace>) {
      state.selectedRouteId = action.payload.routeId
      state.openCheckpoint = action.payload
    },
    closeCheckpoint(state) {
      state.openCheckpoint = null
    },
  },
})

export const { startSearch, clearTrip, selectRoute, openCheckpoint, closeCheckpoint } =
  tripSlice.actions
