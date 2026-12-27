import Box from '@mui/material/Box'
import Slider from '@mui/material/Slider'
import Typography from '@mui/material/Typography'
import { useRef, type PointerEvent } from 'react'
import type { RoutesReply } from '../../api/tripApi'
import { useAppDispatch, useAppSelector } from '../../app/hooks'
import { ROUTE_OUTLINE_COLOR } from '../../common/levels'
import { moveSlider } from '../trip/tripSlice'

const LAST_HOUR = 48
// A finger that moves less than this has tapped.
const TAP_PX = 10

// Two texts, side by side where there is room.
const PAIR_STYLE = { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between' }
// Each keeps the width of its longest text. Without that, a step of the slider could break the line
// and change the map's size.
const keepWidth = (rem: number) => ({ minWidth: `min(100%, ${rem}rem)` })

// A square for the heatmap and a line for the route.
function LabelSymbol({ heightEm }: { heightEm: number }) {
  return (
    <Box
      component="span"
      aria-hidden="true"
      sx={{
        display: 'inline-block',
        width: '0.8em',
        height: `${heightEm}em`,
        mr: '0.4em',
        verticalAlign: heightEm < 0.8 ? 'middle' : undefined,
        bgcolor: ROUTE_OUTLINE_COLOR,
      }}
    />
  )
}

export default function HeatmapSlider({
  steps,
  isReady,
}: {
  steps: RoutesReply['slider_steps']
  isReady: boolean
}) {
  const hour = useAppSelector((state) => state.trip.sliderHour)
  const dispatch = useAppDispatch()
  const touch = useRef<{ x: number; y: number; isDragging: boolean }>(null)
  const { day_time_text: dayTime, time_text: time } = steps[hour]
  const afterDeparture = `${hour} h after departure`

  // The slider moves at the first touch by itself, even when the finger is only scrolling the
  // page past it. So for a finger it waits here for a sideways drag or a tap.
  function startTouch(event: PointerEvent) {
    if (event.pointerType !== 'touch') return
    event.preventDefault()
    touch.current = { x: event.clientX, y: event.clientY, isDragging: false }
  }

  function followTouch(event: PointerEvent) {
    if (!touch.current) return
    const acrossPx = Math.abs(event.clientX - touch.current.x)
    const downPx = Math.abs(event.clientY - touch.current.y)
    if (acrossPx > downPx && acrossPx >= TAP_PX) touch.current.isDragging = true
    const isTap = event.type === 'pointerup' && Math.max(acrossPx, downPx) < TAP_PX
    if (touch.current.isDragging || isTap) {
      const { left, width } = event.currentTarget.getBoundingClientRect()
      const nearest = Math.round(((event.clientX - left) / width) * LAST_HOUR)
      dispatch(moveSlider(Math.min(LAST_HOUR, Math.max(0, nearest))))
    }
    if (event.type === 'pointerup') touch.current = null
  }

  return (
    <div>
      <Typography component="div" variant="body2" sx={PAIR_STYLE}>
        <Box sx={{ ...keepWidth(12.5), fontWeight: 'bold' }}>{dayTime}</Box>
        <Box sx={keepWidth(8)}>{afterDeparture}</Box>
      </Typography>
      <Slider
        aria-label="Forecast time"
        aria-valuetext={`${dayTime}, ${afterDeparture}`}
        value={hour}
        max={LAST_HOUR}
        disabled={!isReady}
        onChange={(_event, value) => dispatch(moveSlider(value))}
        onPointerDown={startTouch}
        onPointerMove={followTouch}
        onPointerUp={followTouch}
        // The browser is scrolling the page.
        onPointerCancel={() => {
          touch.current = null
        }}
        sx={{
          display: 'block',
          // Room for the thumb at both ends.
          width: 'auto',
          mx: '14px',
          // 44 pixels tall in all, for a finger. Round corners would take no taps.
          py: '20px',
          borderRadius: 0,
          touchAction: 'pan-y pinch-zoom',
          // Material UI stops this glide only for its own drags, and a finger's are ours.
          '& .MuiSlider-thumb, & .MuiSlider-track': { transition: 'none' },
        }}
      />
      <Typography component="div" variant="body2" sx={PAIR_STYLE}>
        <Box sx={keepWidth(9.5)}>
          <LabelSymbol heightEm={0.8} />
          Weather at {time}
        </Box>
        <Box sx={keepWidth(9.5)}>
          <LabelSymbol heightEm={0.25} />
          Risk when you arrive
        </Box>
      </Typography>
    </div>
  )
}
