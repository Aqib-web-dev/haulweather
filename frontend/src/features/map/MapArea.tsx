import Box from '@mui/material/Box'
import Link from '@mui/material/Link'
import Typography from '@mui/material/Typography'
import { lazy, Suspense, useRef, useState } from 'react'
import { useAppDispatch, useAppSelector } from '../../app/hooks'
import { errorMessage } from '../../common/errorMessage'
import MessageWithRetry from '../../common/MessageWithRetry'
import {
  closeCheckpoint,
  openCheckpoint,
  selectRoute,
  type CheckpointPlace,
} from '../trip/tripSlice'
import { useTripSearch } from '../trip/useTripSearch'
import HeatmapLegend from '../heatmap/HeatmapLegend'
import CheckpointCard, { CARD_BOTTOM_PX, CARD_TOP_PX } from './CheckpointCard'
import MapErrorBoundary from './MapErrorBoundary'
import { PLAIN_COLOR, PLAIN_STYLE } from './mapBackground'
import RouteSummaryCard from './RouteSummaryCard'
import { useMapBackground } from './useMapBackground'

// React keeps a failed load for good, so each Retry needs a new one.
const loadTripMap = () => lazy(() => import('./TripMap'))

function MapOfOneSearch() {
  const { step, routes, selectedRouteId, heatmapGrid, credit, error, weather } = useTripSearch()
  const open = useAppSelector((state) => state.trip.openCheckpoint)
  const intervalMiles = useAppSelector((state) => state.trip.trip?.interval_miles)
  const dispatch = useAppDispatch()
  const [TripMap, setTripMap] = useState(loadTripMap)
  const [hasDrawn, setHasDrawn] = useState(false)
  const [mapError, setMapError] = useState<Error>()
  const [cardPlace, setCardPlace] = useState({ isAtBottom: false, isAtRight: false })
  const mapBoxRef = useRef<HTMLDivElement>(null)

  const trip = selectedRouteId &&
    heatmapGrid &&
    intervalMiles && {
      routes,
      selectedRouteId,
      intervalMiles,
      spacingDegrees: heatmapGrid.spacing_degrees,
    }
  const background = useMapBackground(Boolean(trip))

  // An open checkpoint is always the selected route's.
  const selectedRoute = routes.find(({ id }) => id === selectedRouteId)
  const selectedWeather = weather?.routes.find(({ id }) => id === selectedRouteId)

  // The card goes where the circle isn't, both up or down and left or right.
  function openCard(checkpoint: CheckpointPlace, circle: { x: number; y: number }) {
    const { clientWidth, clientHeight } = mapBoxRef.current!
    setCardPlace({
      isAtBottom: circle.y < (CARD_TOP_PX + clientHeight - CARD_BOTTOM_PX) / 2,
      isAtRight: circle.x < clientWidth / 2,
    })
    dispatch(openCheckpoint(checkpoint))
  }

  function closeCard() {
    dispatch(closeCheckpoint())
    // The button goes away, and the keyboard's place with it.
    mapBoxRef.current?.querySelector('canvas')?.focus({ preventScroll: true })
  }

  function retryMap() {
    setTripMap(loadTripMap())
    setHasDrawn(false)
    setMapError(undefined)
  }

  const isCheckingWeather = step !== 'ready'
  const canDraw = mapError?.name !== 'GPUInitializationError'
  const isLoading = trip && !mapError && (!hasDrawn || background.step === 'loading')

  return (
    <Box
      component="section"
      aria-label="Map"
      sx={{
        position: { xs: 'relative', md: 'sticky' },
        // On a wide screen it fills the height, less the page's margins, and stays in view beside
        // the lists. The credits stay in view with it, so the map gets the height they leave.
        top: { md: 16 },
        height: { md: 'calc(100svh - 32px)' },
        display: { md: 'flex' },
        flexDirection: 'column',
      }}
    >
      {step === 'idle' && !error && (
        <Typography color="textSecondary">Enter a trip to see its routes here.</Typography>
      )}
      {selectedRoute && !mapError && (
        <RouteSummaryCard
          route={selectedRoute}
          weather={selectedWeather}
          isCheckingWeather={isCheckingWeather}
        />
      )}
      {/* The outer box takes no room, and keeps the message on the map and below the summary. */}
      <div>
        {/* Here before its text, or screen readers don't read it out. */}
        <Box role="status" sx={{ position: 'absolute', zIndex: 1, bgcolor: 'background.paper' }}>
          {isLoading && <Typography sx={{ px: 1 }}>Loading the map…</Typography>}
        </Box>
      </div>
      {trip && !mapError && (
        // On a phone, low enough for a thumb to scroll the page above or below it.
        <Box
          ref={mapBoxRef}
          sx={{
            position: 'relative',
            height: { xs: 'clamp(240px, 50vh, 420px)', md: 'auto' },
            flex: { md: 1 },
            minHeight: 0,
            bgcolor: PLAIN_COLOR,
          }}
        >
          <MapErrorBoundary onError={setMapError}>
            <Suspense>
              <TripMap
                {...trip}
                weather={weather}
                // MapLibre reports a mistake in its first style too late to replace it.
                background={hasDrawn ? background.style : PLAIN_STYLE}
                onDrawn={() => setHasDrawn(true)}
                onSelectRoute={(routeId) => dispatch(selectRoute(routeId))}
                onOpenCheckpoint={openCard}
                onCloseCheckpoint={() => dispatch(closeCheckpoint())}
                onBackgroundRefused={background.refuse}
                onBackgroundError={background.reportError}
                onMapError={setMapError}
              />
            </Suspense>
          </MapErrorBoundary>
          <CheckpointCard
            route={selectedRoute}
            checkpoint={open ? selectedRoute?.checkpoints[open.index] : undefined}
            weather={open ? selectedWeather?.checkpoints[open.index] : undefined}
            isCheckingWeather={isCheckingWeather}
            {...cardPlace}
            onClose={closeCard}
          />
        </Box>
      )}
      {trip && !mapError && (
        // Its place is kept from the start, so the page doesn't jump, or the map shrink in the
        // middle of a drag, when the weather arrives.
        <Box sx={{ visibility: weather ? 'visible' : 'hidden' }}>
          <HeatmapLegend />
        </Box>
      )}
      {trip && mapError && (
        <MessageWithRetry
          message={
            canDraw
              ? errorMessage(mapError, 'Something went wrong on our side')
              : "Your browser can't draw the map. The routes are still listed on this page."
          }
          onRetry={canDraw ? retryMap : undefined}
        />
      )}
      {trip && !mapError && background.step === 'failed' && (
        <MessageWithRetry message="Map background failed" onRetry={background.retry} />
      )}
      {credit && (
        <Typography variant="body2" color="textSecondary">
          {credit} ·{' '}
          {/* Its licence asks for the link. In a new tab, so the driver keeps the results. */}
          <Link
            href="https://open-meteo.com/"
            target="_blank"
            rel="noopener"
            color="inherit"
            aria-label="Weather data by Open-Meteo.com (opens in a new tab)"
          >
            Weather data by Open-Meteo.com
          </Link>
        </Typography>
      )}
    </Box>
  )
}

// A new search starts afresh, whatever became of the last one's map.
export default function MapArea() {
  const searchNumber = useAppSelector((state) => state.trip.searchNumber)
  return <MapOfOneSearch key={searchNumber} />
}
