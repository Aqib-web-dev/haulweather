import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import type { Checkpoint, CheckpointWeather, TruckRoute } from '../../api/tripApi'
import CheckpointDetails from '../results/CheckpointDetails'

// Clear of "Loading the map…" at the top, and of two lines of the map's credits at the bottom.
export const CARD_TOP_PX = 24
export const CARD_BOTTOM_PX = 46

type CheckpointCardProps = {
  route?: TruckRoute
  // None while the card is closed.
  checkpoint?: Checkpoint
  weather?: CheckpointWeather
  isCheckingWeather: boolean
  // At the bottom of the map instead of the top.
  isAtBottom?: boolean
  // At the right instead of the left. On a phone held upright it fills the width.
  isAtRight?: boolean
  onClose: () => void
}

export default function CheckpointCard({
  route,
  checkpoint,
  weather,
  isCheckingWeather,
  isAtBottom,
  isAtRight,
  onClose,
}: CheckpointCardProps) {
  return (
    <Box
      role={checkpoint && 'group'}
      aria-label={checkpoint && `${route?.name}, ${checkpoint.mile_text}`}
      sx={
        checkpoint && {
          position: 'absolute',
          // Over MapLibre's own corners, which are at 2.
          zIndex: 3,
          left: 8,
          right: 8,
          // On a phone held sideways the map is too short for a card above or below a circle in its
          // middle, so the card keeps to its half.
          maxWidth: { xs: 360, sm: 'min(360px, calc(50% - 22px))', md: 360 },
          ml: isAtRight ? 'auto' : 0,
          top: isAtBottom ? 'auto' : CARD_TOP_PX,
          bottom: isAtBottom ? CARD_BOTTOM_PX : 'auto',
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          py: 0.5,
          pl: 1.5,
          borderRadius: 1,
          boxShadow: 3,
          bgcolor: 'background.paper',
          typography: 'body2',
          // Tight, so that the longest cause leaves the circle clear on the smallest phone.
          lineHeight: 1.3,
          overflowWrap: 'anywhere',
        }
      }
    >
      {/* Here before its text, or screen readers don't read it out. */}
      <Box aria-live="polite" aria-atomic="true" sx={{ flex: 1, minWidth: 0 }}>
        {checkpoint && (
          <CheckpointDetails
            checkpoint={checkpoint}
            weather={weather}
            isCheckingWeather={isCheckingWeather}
          />
        )}
      </Box>
      {checkpoint && <Button onClick={onClose}>Close</Button>}
    </Box>
  )
}
