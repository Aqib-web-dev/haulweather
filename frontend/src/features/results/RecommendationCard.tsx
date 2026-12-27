import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import type { Weather } from '../../api/tripApi'
import { ROUTE_OUTLINE_COLOR } from '../../common/levels'

// Which route is best and why, or why none is. The back end words all of it.
export default function RecommendationCard({ weather }: { weather?: Weather }) {
  return (
    // Here before its text, or screen readers don't read it out.
    <Box aria-live="polite" aria-atomic="true">
      {weather && (
        <Box
          sx={{
            mt: 2,
            px: 1.5,
            py: 1,
            border: 2,
            borderColor: ROUTE_OUTLINE_COLOR,
            borderRadius: 1,
            overflowWrap: 'anywhere',
          }}
        >
          <Typography variant="h6" component="h2">
            {weather.recommendation.headline}
          </Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {weather.recommendation.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </Box>
          {weather.runs_past_forecast_note && (
            <Typography sx={{ mt: 1 }}>{weather.runs_past_forecast_note}</Typography>
          )}
        </Box>
      )}
    </Box>
  )
}
