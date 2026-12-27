import Box from '@mui/material/Box'
import Radio from '@mui/material/Radio'
import Typography from '@mui/material/Typography'
import { Fragment, useId } from 'react'
import type { RouteWeather, TruckRoute } from '../../api/tripApi'
import { LEVELS, ROUTE_OUTLINE_COLOR } from '../../common/levels'
import LevelSwatch from '../../common/LevelSwatch'

type Props = {
  route: TruckRoute
  extraTimeText?: string
  weather?: RouteWeather
  isCheckingWeather: boolean
  isSelected: boolean
  onSelect: () => void
}

// One radio button of a group. The label is all of it, so a tap anywhere selects the route.
export default function RouteSummary({
  route,
  extraTimeText,
  weather,
  isCheckingWeather,
  isSelected,
  onSelect,
}: Props) {
  const nameId = useId()
  const detailsId = useId()

  return (
    <Box
      component="label"
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        p: 1,
        cursor: 'pointer',
        borderRadius: 1,
        // Thick and dark, like the selected line on the map. The shadow takes no room, so nothing
        // moves when another route is selected.
        border: 1,
        borderColor: isSelected ? ROUTE_OUTLINE_COLOR : 'divider',
        boxShadow: isSelected ? `inset 0 0 0 2px ${ROUTE_OUTLINE_COLOR}` : 'none',
        '&:has(:focus-visible)': {
          outline: '2px solid',
          outlineColor: 'primary.main',
          outlineOffset: '2px',
        },
      }}
    >
      <Radio
        name="route"
        checked={isSelected}
        slotProps={{
          input: {
            // Not onChange, which doesn't come when the route is already selected. That tap is the
            // driver's choice too. The arrow keys also click.
            onClick: onSelect,
            // Only the name names it, or all the text would be read out as one long name.
            'aria-labelledby': nameId,
            'aria-describedby': detailsId,
          },
        }}
      />
      <Box component="span" sx={{ flex: 1, minWidth: 0, py: 1, overflowWrap: 'anywhere' }}>
        <Typography id={nameId} component="span" variant="subtitle1" sx={{ display: 'block' }}>
          {route.name}
        </Typography>
        <Box component="span" id={detailsId} sx={{ '& > span': { display: 'block' } }}>
          <Typography component="span" sx={{ fontWeight: 'bold' }}>
            {route.total_text}
          </Typography>
          <Typography component="span">{extraTimeText}</Typography>
          <Typography component="span">{route.distance_text}</Typography>
          <Typography component="span">{route.time_text}</Typography>
          <Typography component="span" variant="body2" color="textSecondary">
            Estimate. Leaves out shorter breaks.
          </Typography>
          {isCheckingWeather && <Typography component="span">Checking weather</Typography>}
          {weather && (
            <>
              {weather.ruled_out_text && (
                <Typography component="span" sx={{ fontWeight: 'bold' }}>
                  {weather.ruled_out_text}
                </Typography>
              )}
              <Typography component="span">{weather.average_text}</Typography>
              {weather.missing_text && (
                <Typography component="span">{weather.missing_text}</Typography>
              )}
              <Typography component="span" variant="body2">
                {weather.miles_by_level.map(({ level, miles_text }) => (
                  <Fragment key={level}>
                    <Box component="span" sx={{ display: 'inline-block', mr: 1.5 }}>
                      <LevelSwatch level={level} />
                      {LEVELS[level].word}: {miles_text}
                    </Box>{' '}
                  </Fragment>
                ))}
              </Typography>
            </>
          )}
        </Box>
      </Box>
    </Box>
  )
}
