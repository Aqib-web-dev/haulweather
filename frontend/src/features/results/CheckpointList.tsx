import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { memo } from 'react'
import type { CheckpointWeather, TruckRoute } from '../../api/tripApi'
import CheckpointDetails from './CheckpointDetails'

type CheckpointListProps = {
  route: TruckRoute
  // In the same order as the route's checkpoints.
  weather?: CheckpointWeather[]
  isCheckingWeather: boolean
}

// The labels are needed: rain and snow read the same, and a missing reading says only "Missing".
function Readings({ gust_text, wind_text, rain_text, snow_text }: CheckpointWeather) {
  return (
    <dl>
      <div>
        <dt>Gusts</dt>
        <dd>{gust_text}</dd>
      </div>
      <div>
        <dt>Sustained wind</dt>
        <dd>{wind_text}</dd>
      </div>
      <div>
        <dt>Rain</dt>
        <dd>{rain_text}</dd>
      </div>
      <div>
        <dt>Snow</dt>
        <dd>{snow_text}</dd>
      </div>
    </dl>
  )
}

function CheckpointList({ route, weather, isCheckingWeather }: CheckpointListProps) {
  return (
    <Box component="section" sx={{ overflowWrap: 'anywhere' }}>
      {/* Stays in view, as a tap on the map can change the list from far down it. */}
      <Typography
        variant="h6"
        component="h2"
        sx={{ position: 'sticky', top: 0, py: 1, bgcolor: 'background.default' }}
      >
        Checkpoints on {route.name}
      </Typography>
      {/* Styled from here, as a long trip has hundreds of rows. The role is for Safari, which
          doesn't call it a list without its numbers. */}
      <Box
        component="ol"
        role="list"
        sx={{
          m: 0,
          p: 0,
          listStyle: 'none',
          '& > li': {
            display: 'flex',
            // On a narrow screen the whole arrival text goes under the mile, not just its end.
            flexWrap: 'wrap',
            columnGap: 2,
            py: 1,
            borderTop: 1,
            borderColor: 'divider',
          },
          '& > li > :first-of-type': { flex: '0 0 6rem', fontWeight: 'bold' },
          '& dl': { display: 'flex', flexWrap: 'wrap', columnGap: 2, m: 0, typography: 'body2' },
          '& dl > div': { display: 'flex', columnGap: 0.5 },
          '& dt': { color: 'text.secondary' },
          '& dd': { m: 0 },
        }}
      >
        {/* By their order, because two checkpoints can be at the same place. */}
        {route.checkpoints.map((checkpoint, index) => (
          <li key={index}>
            <div>{checkpoint.mile_text}</div>
            <div>
              <CheckpointDetails
                checkpoint={checkpoint}
                weather={weather?.[index]}
                isCheckingWeather={isCheckingWeather}
              />
              {weather?.[index] && <Readings {...weather[index]} />}
            </div>
          </li>
        ))}
      </Box>
    </Box>
  )
}

// A long trip has hundreds of rows, and opening a checkpoint's card changes none of them.
export default memo(CheckpointList)
