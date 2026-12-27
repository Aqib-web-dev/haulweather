import Box from '@mui/material/Box'
import CssBaseline from '@mui/material/CssBaseline'
import Stack from '@mui/material/Stack'
import { ThemeProvider } from '@mui/material/styles'
import Typography from '@mui/material/Typography'
import { useRef } from 'react'
import { flushSync } from 'react-dom'
import MapArea from '../features/map/MapArea'
import RecommendationCard from '../features/results/RecommendationCard'
import Results from '../features/results/Results'
import SearchProgress from '../features/trip/SearchProgress'
import { useTripSearch } from '../features/trip/useTripSearch'
import TripForm from '../features/tripForm/TripForm'
import { theme } from './theme'

export default function App() {
  const search = useTripSearch()
  const isPlanning = search.step !== 'idle' && search.step !== 'ready'
  const planButtonRef = useRef<HTMLButtonElement>(null)

  // Cancel goes away, so a driver on a keyboard is taken to Plan. It has to be on again first.
  function cancel() {
    flushSync(search.cancel)
    planButtonRef.current?.focus()
  }

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {/* On a phone, one under the other. From 900 px, the map is beside the rest. */}
      <Box
        component="main"
        sx={{
          p: 2,
          display: 'grid',
          gap: 2,
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 420px) minmax(0, 1fr)' },
          // The form keeps its own height, however tall the map is.
          gridTemplateRows: { md: 'auto 1fr' },
        }}
      >
        <Stack spacing={2}>
          <Typography variant="h5" component="h1">
            haulweather
          </Typography>
          <TripForm
            serverError={search.error}
            isPlanning={isPlanning}
            planButtonRef={planButtonRef}
          />
          {/* Together, so that the empty card leaves no gap. */}
          <Box>
            <SearchProgress {...search} cancel={cancel} />
            <RecommendationCard weather={search.weather} />
          </Box>
        </Stack>
        <Box sx={{ gridColumn: { md: 2 }, gridRow: { md: '1 / span 2' } }}>
          <MapArea />
        </Box>
        <Results />
      </Box>
    </ThemeProvider>
  )
}
