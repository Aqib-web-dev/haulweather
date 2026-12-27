import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import type { HeatmapButton, Place } from '../../api/tripApi'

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
  // Hours after departure, 0 to 48. Only the heatmap and the truck on the map follow it.
  sliderHour: number
  // Which levels the heatmap shows. Nothing else follows it.
  heatmapButton: HeatmapButton
}

const initialState: TripState = {
  searchNumber: 0,
  trip: null,
  selectedRouteId: null,
  openCheckpoint: null,
  sliderHour: 0,
  heatmapButton: 'overall',
}

export const tripSlice = createSlice({
  name: 'trip',
  initialState,
  reducers: {
    startSearch: ({ searchNumber }, action: PayloadAction<Trip>) => ({
      ...initialState,
      searchNumber: searchNumber + 1,
      trip: action.payload,
    }),
    // The number stays, so the next search never gets a cancelled one's.
    clearTrip: ({ searchNumber }) => ({ ...initialState, searchNumber }),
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
    moveSlider(state, action: PayloadAction<number>) {
      state.sliderHour = action.payload
    },
    chooseHeatmapButton(state, action: PayloadAction<HeatmapButton>) {
      state.heatmapButton = action.payload
    },
  },
})

export const {
  startSearch,
  clearTrip,
  selectRoute,
  openCheckpoint,
  closeCheckpoint,
  moveSlider,
  chooseHeatmapButton,
} = tripSlice.actions
