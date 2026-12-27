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

const initialState: { searchNumber: number; trip: Trip | null } = { searchNumber: 0, trip: null }

export const tripSlice = createSlice({
  name: 'trip',
  initialState,
  reducers: {
    startSearch(state, action: PayloadAction<Trip>) {
      state.searchNumber += 1
      state.trip = action.payload
    },
  },
})

export const { startSearch } = tripSlice.actions
