import Typography from '@mui/material/Typography'
import type { RouteWeather, TruckRoute } from '../../api/tripApi'

type Props = {
  route: TruckRoute
  weather?: RouteWeather
  isCheckingWeather: boolean
}

// The selected route in one sentence, along the map's top edge. Not over the map: on a small phone
// there is no room left there beside an open checkpoint's card.
export default function RouteSummaryCard({ route, weather, isCheckingWeather }: Props) {
  const risk = isCheckingWeather ? 'Checking weather' : weather?.short_average_text
  return (
    <Typography
      role="group"
      aria-label={`Summary of ${route.name}`}
      variant="body2"
      sx={{
        display: 'flex',
        alignItems: 'flex-end',
        pb: 0.5,
        // Room for two lines from the start, or the map beside it would shrink in the middle of a
        // drag when the weather arrives.
        minHeight: { md: 'calc(2lh + 4px)' },
        overflowWrap: 'anywhere',
      }}
    >
      {[route.total_text, route.distance_text, risk].filter(Boolean).join(', ')}
    </Typography>
  )
}
