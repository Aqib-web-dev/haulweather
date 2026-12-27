import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useAppDispatch } from '../../app/hooks'
import { selectRoute } from '../trip/tripSlice'
import { useTripSearch } from '../trip/useTripSearch'
import CheckpointList from './CheckpointList'
import RouteSummary from './RouteSummary'

export default function Results() {
  const { step, routes, selectedRouteId, extraTimeTexts, weather } = useTripSearch()
  const dispatch = useAppDispatch()
  const selectedRoute = routes.find((route) => route.id === selectedRouteId)
  if (!selectedRoute) return null

  return (
    <Stack spacing={2}>
      <Box component="section">
        <Typography variant="h6" component="h2" id="routes-heading" sx={{ pb: 1 }}>
          Routes
        </Typography>
        <Stack role="radiogroup" aria-labelledby="routes-heading" spacing={1}>
          {routes.map((route) => (
            <RouteSummary
              key={route.id}
              route={route}
              extraTimeText={extraTimeTexts[route.id]}
              isSelected={route === selectedRoute}
              onSelect={() => dispatch(selectRoute(route.id))}
            />
          ))}
        </Stack>
      </Box>
      <CheckpointList
        route={selectedRoute}
        weather={weather?.routes.find(({ id }) => id === selectedRouteId)?.checkpoints}
        isCheckingWeather={step !== 'ready'}
      />
    </Stack>
  )
}
