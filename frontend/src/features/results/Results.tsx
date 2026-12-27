import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { TruckRoute } from '../../api/tripApi'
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

  const order = weather?.route_order ?? routes.map(({ id }) => id)
  const bestFirst = [...routes].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  const weatherOf = ({ id }: TruckRoute) => weather?.routes.find((route) => route.id === id)
  const isCheckingWeather = step !== 'ready'

  return (
    <Stack spacing={2}>
      <Box component="section">
        <Typography variant="h6" component="h2" id="routes-heading" sx={{ pb: 1 }}>
          Routes
        </Typography>
        <Stack role="radiogroup" aria-labelledby="routes-heading" spacing={1}>
          {bestFirst.map((route) => (
            <RouteSummary
              key={route.id}
              route={route}
              extraTimeText={extraTimeTexts[route.id]}
              weather={weatherOf(route)}
              isCheckingWeather={isCheckingWeather}
              isSelected={route === selectedRoute}
              onSelect={() => dispatch(selectRoute(route.id))}
            />
          ))}
        </Stack>
      </Box>
      <CheckpointList
        route={selectedRoute}
        weather={weatherOf(selectedRoute)?.checkpoints}
        isCheckingWeather={isCheckingWeather}
      />
    </Stack>
  )
}
