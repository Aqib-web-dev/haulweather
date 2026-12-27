import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import { useEffect, useState, type ReactNode } from 'react'
import type { Wait } from './useWaitingQuery'

// The server can ask for many waits of 1 second in a row, which would only flicker.
const SHORTEST_SHOWN_SECONDS = 5

type Props = { text: string; wait: Wait; children?: ReactNode }

const waitText = (text: string, seconds: number) =>
  `${text} in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`

function Countdown({ text, wait: { seconds, until } }: Omit<Props, 'children'>) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  // From the clock, because a phone stops the timer while another app is open.
  const secondsLeft = Math.max(Math.ceil((until - now) / 1000), 1)
  return (
    <>
      <Typography variant="inherit" aria-hidden="true">
        {waitText(text, secondsLeft)}
      </Typography>
      {/* For screen readers. It never changes, so they read the wait out once. */}
      <Box
        component="p"
        sx={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          m: '-1px',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          clipPath: 'inset(50%)',
        }}
      >
        {waitText(text, seconds)}
      </Box>
    </>
  )
}

// Such as "Getting the rest of the weather in 40 seconds", counting down. `children` are shown
// instead when the wait is too short for that.
export default function WaitingMessage({ text, wait, children }: Props) {
  if (wait.seconds < SHORTEST_SHOWN_SECONDS) return children
  return <Countdown key={wait.until} text={text} wait={wait} />
}
