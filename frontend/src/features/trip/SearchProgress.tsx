import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useEffect, useState } from 'react'
import MessageWithRetry from '../../common/MessageWithRetry'
import WaitingMessage from '../../common/WaitingMessage'
import type { TripSearch } from './useTripSearch'

const LONG_TRIP_MS = 10_000
const STEP_TEXTS: Partial<Record<TripSearch['step'], string>> = {
  routes: 'Finding truck routes',
  backups: 'Looking for another route',
  weather: 'Checking the weather',
}

type Props = Pick<
  TripSearch,
  | 'step'
  | 'routeCountNote'
  | 'error'
  | 'weatherWait'
  | 'weatherError'
  | 'retry'
  | 'retryWeather'
  | 'cancel'
>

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

export default function SearchProgress({
  step,
  routeCountNote,
  error,
  weatherWait,
  weatherError,
  retry,
  retryWeather,
  cancel,
}: Props) {
  const stepText = STEP_TEXTS[step]

  return (
    <Box>
      {/* Cancel is on the left, because a second tap on Retry, on the right, would hit it there. */}
      <Stack sx={{ alignItems: 'flex-start' }}>
        {/* Always here, as screen readers only read out changes to what they already know.
            Not atomic, or each new line would have the others read out again. */}
        <Box role="status" aria-atomic="false" sx={{ maxWidth: '100%', overflowWrap: 'anywhere' }}>
          {stepText && (
            <>
              <Typography>{stepText}</Typography>
              {weatherWait && (
                <WaitingMessage text="Getting the rest of the weather" wait={weatherWait} />
              )}
              <LongTripMessage />
            </>
          )}
          {routeCountNote && <Typography>{routeCountNote}</Typography>}
        </Box>
        {stepText && (
          // Moved by its own padding, so its word lines up with the text above.
          <Button onClick={cancel} sx={{ ml: -1 }}>
            Cancel
          </Button>
        )}
      </Stack>
      {error && !error.field && (
        <MessageWithRetry message={error.message} onRetry={error.canRetry ? retry : undefined} />
      )}
      {weatherError && (
        <MessageWithRetry
          message={weatherError.message}
          onRetry={weatherError.canRetry ? retryWeather : undefined}
        />
      )}
    </Box>
  )
}
