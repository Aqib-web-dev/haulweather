import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useEffect, useState } from 'react'
import MessageWithRetry from '../../common/MessageWithRetry'
import type { TripSearch } from './useTripSearch'

const LONG_TRIP_MS = 10_000
const STEP_TEXTS: Partial<Record<TripSearch['step'], string>> = {
  routes: 'Finding truck routes',
  backups: 'Looking for another route',
}

type Props = Pick<TripSearch, 'step' | 'routeCountNote' | 'error' | 'retry' | 'cancel'>

// On the page from the start of a search to its end, so the time covers every step.
function LongTripMessage() {
  const [isLong, setIsLong] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setIsLong(true), LONG_TRIP_MS)
    return () => clearTimeout(timer)
  }, [])

  return (
    isLong && (
      <Typography color="textSecondary">Long trips can take 30 seconds or more</Typography>
    )
  )
}

export default function SearchProgress({ step, routeCountNote, error, retry, cancel }: Props) {
  const stepText = STEP_TEXTS[step]

  return (
    <Box>
      <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
        {/* Always here, as screen readers only read out changes to what they already know.
            Not atomic, or each new line would have the others read out again. */}
        <Box role="status" aria-atomic="false" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          {stepText && (
            <>
              <Typography>{stepText}</Typography>
              <LongTripMessage />
            </>
          )}
          {routeCountNote && <Typography>{routeCountNote}</Typography>}
        </Box>
        {stepText && <Button onClick={cancel}>Cancel</Button>}
      </Stack>
      {error && !error.field && (
        <MessageWithRetry message={error.message} onRetry={error.canRetry ? retry : undefined} />
      )}
    </Box>
  )
}
