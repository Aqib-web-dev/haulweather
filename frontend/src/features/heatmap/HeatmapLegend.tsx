import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { LEVELS, type Level } from '../../common/levels'
import LevelSwatch from '../../common/LevelSwatch'

const LOWEST_FIRST: Level[] = ['low', 'moderate', 'high', 'severe', 'no_travel', 'unknown']

export default function HeatmapLegend() {
  return (
    <Box
      role="group"
      aria-label="Risk levels"
      sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, py: 0.5 }}
    >
      {LOWEST_FIRST.map((level) => (
        <Typography key={level} variant="body2" component="span">
          <LevelSwatch level={level} />
          {LEVELS[level].word}
        </Typography>
      ))}
    </Box>
  )
}
