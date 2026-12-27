import Box from '@mui/material/Box'
import Link from '@mui/material/Link'
import Typography from '@mui/material/Typography'
import { lazy, Suspense, useRef, useState } from 'react'
import { useAppDispatch, useAppSelector } from '../../app/hooks'
import { errorMessage } from '../../common/errorMessage'
import MessageWithRetry from '../../common/MessageWithRetry'
import WaitingMessage from '../../common/WaitingMessage'
import {
  closeCheckpoint,
  openCheckpoint,
  selectRoute,
  type CheckpointPlace,
} from '../trip/tripSlice'
import { useTripSearch } from '../trip/useTripSearch'
import HeatmapLegend from '../heatmap/HeatmapLegend'
import HeatmapSlider from '../heatmap/HeatmapSlider'
import CheckpointCard, { CARD_BOTTOM_PX, CARD_TOP_PX } from './CheckpointCard'
import MapErrorBoundary from './MapErrorBoundary'
import { PLAIN_COLOR, PLAIN_STYLE } from './mapBackground'
import RouteSummaryCard from './RouteSummaryCard'
import type { TripMapProps } from './TripMap'
import { useMapBackground } from './useMapBackground'

// The wide layout, which starts at 900 px, on a large phone held sideways. Up to 580 px tall, a
// message can leave the map too little room for an open card. That depends on the height of
// everything around the map, so measure it again when a row is added there.
const WIDE_BUT_SHORT = '@media (min-width: 900px) and (max-height: 580px)'

// React keeps a failed load for good, so each Retry needs a new one.
const loadTripMap = () => lazy(() => import('./TripMap'))

// Reads the slider's hour by itself, so that a step of the slider draws only this and the slider
// again, and not the card, the messages or the lists.
function MapAtSliderHour({
  TripMap,
  ...props
}: Omit<TripMapProps, 'hour'> & { TripMap: ReturnType<typeof loadTripMap> }) {
  const hour = useAppSelector((state) => state.trip.sliderHour)
  return <TripMap {...props} hour={hour} />
}

function MapOfOneSearch() {
  const {
    step,
    routes,
    selectedRouteId,
    heatmapGrid,
    sliderSteps,
    credit,
    error,
    weather,
    heatmap,
    heatmapWait,
    heatmapError,
    retryHeatmap,
  } = useTripSearch()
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
      heatmapGrid,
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

  function heatmapStatus() {
    if (!weather || heatmapError) return null
    if (heatmap) {
      return (
        heatmapGrid?.is_approximate &&
        'The heatmap is approximate on long trips. Zoom in for more detail.'
      )
    }
    const loading = 'Loading the heatmap…'
    if (!heatmapWait) return loading
    return (
      <WaitingMessage text="Getting the rest of the heatmap" wait={heatmapWait}>
        {loading}
      </WaitingMessage>
    )
  }

  const isCheckingWeather = step !== 'ready'
  const canDraw = mapError?.name !== 'GPUInitializationError'
  const isMapShown = trip && !mapError
  const isLoading = isMapShown && (!hasDrawn || background.step === 'loading')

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
        // Its parts can be taller than the screen, so it scrolls with the page, or its last parts
        // could be out of reach.
        [WIDE_BUT_SHORT]: { position: 'relative', top: 0 },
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
      {isMapShown && (
        // On a phone, low enough for a thumb to scroll the page above or below it.
        <Box
          ref={mapBoxRef}
          sx={{
            position: 'relative',
            height: { xs: 'clamp(240px, 50vh, 420px)', md: 'auto' },
            flex: { md: 1 },
            minHeight: 0,
            // Room for an open card above or below a circle in the middle.
            [WIDE_BUT_SHORT]: { minHeight: 270 },
            bgcolor: PLAIN_COLOR,
          }}
        >
          <MapErrorBoundary onError={setMapError}>
            <Suspense>
              <MapAtSliderHour
                TripMap={TripMap}
                {...trip}
                weather={weather}
                heatmap={heatmap}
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
      {isMapShown && sliderSteps && (
        // Off, but there from the start, for the same reason as the legend below.
        <HeatmapSlider steps={sliderSteps} isReady={Boolean(heatmap)} />
      )}
      {isMapShown && (
        // Its place is kept from the start, so the page doesn't jump, or the map shrink in the
        // middle of a drag, when the weather arrives.
        <Box sx={{ visibility: weather ? 'visible' : 'hidden' }}>
          <HeatmapLegend />
        </Box>
      )}
      {isMapShown && (
        // Here before its text, or screen readers don't read it out. Its room is kept for the same
        // reason as the legend's: the message for long trips takes two lines on a phone.
        <Typography
          component="div"
          variant="body2"
          aria-live="polite"
          sx={{ minHeight: heatmapGrid.is_approximate ? { xs: '2lh', lg: '1lh' } : '1lh' }}
        >
          {heatmapStatus()}
        </Typography>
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
      {/* A second tap on the heatmap's Retry must not land on this one. On a phone this one is above
          it, or it would move up. On a wide screen it is below, or it would move down, because the
          map grows. */}
      {isMapShown && background.step === 'failed' && (
        <Box sx={{ order: { md: 1 } }}>
          <MessageWithRetry message="Map background failed" onRetry={background.retry} />
        </Box>
      )}
      {isMapShown && heatmapError && (
        <MessageWithRetry
          message={heatmapError.message}
          onRetry={heatmapError.canRetry ? retryHeatmap : undefined}
        />
      )}
      {credit && (
        <Typography variant="body2" color="textSecondary" sx={{ order: { md: 1 } }}>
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
