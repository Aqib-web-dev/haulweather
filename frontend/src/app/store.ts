import { configureStore } from '@reduxjs/toolkit'
import { tripApi } from '../api/tripApi'
import { tripSlice } from '../features/trip/tripSlice'

// Kept in memory only: TomTom results must never be saved.
export function makeStore() {
  return configureStore({
    reducer: { [tripApi.reducerPath]: tripApi.reducer, trip: tripSlice.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(tripApi.middleware),
  })
}

export type AppStore = ReturnType<typeof makeStore>
export type RootState = ReturnType<AppStore['getState']>
export type AppDispatch = AppStore['dispatch']
