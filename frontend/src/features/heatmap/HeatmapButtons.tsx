import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import type { HeatmapButton } from '../../api/tripApi'
import { useAppDispatch, useAppSelector } from '../../app/hooks'
import { chooseHeatmapButton } from '../trip/tripSlice'

const BUTTONS: [HeatmapButton, string][] = [
  ['overall', 'Overall'],
  ['wind', 'Wind'],
  ['rain', 'Rain'],
  ['snow', 'Snow'],
]

export default function HeatmapButtons({ isReady }: { isReady: boolean }) {
  const chosen = useAppSelector((state) => state.trip.heatmapButton)
  const dispatch = useAppDispatch()

  return (
    <ToggleButtonGroup
      exclusive
      aria-label="Heatmap shows"
      value={chosen}
      disabled={!isReady}
      // Null is a press on the chosen one, which stays.
      onChange={(_event, button: HeatmapButton | null) => {
        if (button) dispatch(chooseHeatmapButton(button))
      }}
      sx={{
        display: 'flex',
        // One row, unless the driver's text is so large that it doesn't fit.
        flexWrap: 'wrap',
        my: 1,
        '& .MuiToggleButton-root': {
          // All as wide as each other, so the bold text moves nothing.
          flex: '1 1 0',
          minHeight: 44,
          px: 1,
          py: 0,
          textTransform: 'none',
        },
        // Not by its colour alone.
        '& .Mui-selected': { fontWeight: 'bold', boxShadow: 'inset 0 -4px currentColor' },
      }}
    >
      {BUTTONS.map(([button, word]) => (
        // At a slow phone's speed, the ripple held the first press's colours back to 0.15 s.
        <ToggleButton key={button} value={button} disableTouchRipple>
          {word}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
