import Box from '@mui/material/Box'
import Link from '@mui/material/Link'
import Typography from '@mui/material/Typography'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useAppDispatch, useAppSelector } from '../../app/hooks'
import { errorMessage } from '../../common/errorMessage'
import MessageWithRetry from '../../common/MessageWithRetry'
import { selectRoute } from '../trip/tripSlice'
import { useTripSearch } from '../trip/useTripSearch'
import MapErrorBoundary from './MapErrorBoundary'
import { getMapBackground, PLAIN_COLOR, PLAIN_STYLE } from './mapBackground'

// React keeps a failed load for good, so each Retry needs a new one.
const loadTripMap = () => lazy(() => import('./TripMap'))

const LOADING_BACKGROUND = { step: 'loading' as 'loading' | 'ready' | 'failed', style: PLAIN_STYLE }

function MapOfOneSearch() {
  const { step, routes, selectedRouteId, heatmapGrid, credit, error } = useTripSearch()
  const intervalMiles = useAppSelector((state) => state.trip.trip?.interval_miles)
  const dispatch = useAppDispatch()
  const [TripMap, setTripMap] = useState(loadTripMap)
  const [hasDrawn, setHasDrawn] = useState(false)
  const [mapError, setMapError] = useState<Error>()
  const [background, setBackground] = useState(LOADING_BACKGROUND)

  const trip = selectedRouteId &&
    heatmapGrid &&
    intervalMiles && {
      routes,
      selectedRouteId,
      intervalMiles,
      spacingDegrees: heatmapGrid.spacing_degrees,
    }
  const isBackgroundNeeded = Boolean(trip) && background.step === 'loading'

  useEffect(() => {
    if (!isBackgroundNeeded) return
    let isWanted = true
    void getMapBackground().then(({ style, hasFailed }) => {
      if (isWanted) setBackground({ step: hasFailed ? 'failed' : 'ready', style })
    })
    return () => {
      isWanted = false
    }
  }, [isBackgroundNeeded])

  function retryMap() {
    setTripMap(loadTripMap())
    setHasDrawn(false)
    setMapError(undefined)
  }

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
      {/* Here before its text, or screen readers don't read it out. */}
      <Box role="status" sx={{ position: 'absolute', zIndex: 1, bgcolor: 'background.paper' }}>
        {isLoading && <Typography sx={{ px: 1 }}>Loading the map…</Typography>}
      </Box>
      {trip && !mapError && (
        // On a phone, low enough for a thumb to scroll the page above or below it.
        <Box
          sx={{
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
                // MapLibre reports a mistake in its first style too late to replace it.
                background={hasDrawn ? background.style : PLAIN_STYLE}
                onDrawn={() => setHasDrawn(true)}
                onSelectRoute={(routeId) => dispatch(selectRoute(routeId))}
                onBackgroundRefused={() => setBackground({ step: 'failed', style: PLAIN_STYLE })}
                onBackgroundError={() =>
                  setBackground((latest) =>
                    latest.step === 'ready' ? { ...latest, step: 'failed' } : latest,
                  )
                }
                onMapError={setMapError}
              />
            </Suspense>
          </MapErrorBoundary>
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
        <MessageWithRetry
          message="Map background failed"
          // The plain one first, as MapLibre doesn't ask again for tiles it already has a list of.
          onRetry={() => setBackground(LOADING_BACKGROUND)}
        />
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
