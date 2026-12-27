import Box from '@mui/material/Box'
import Radio from '@mui/material/Radio'
import Typography from '@mui/material/Typography'
import { useId } from 'react'
import type { TruckRoute } from '../../api/tripApi'
import { ROUTE_OUTLINE_COLOR } from '../../common/levels'

type Props = {
  route: TruckRoute
  extraTimeText?: string
  isSelected: boolean
  onSelect: () => void
}

// One radio button of a group. The label is all of it, so a tap anywhere selects the route.
export default function RouteSummary({ route, extraTimeText, isSelected, onSelect }: Props) {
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
        onChange={onSelect}
        // Only the name names it, or all the text would be read out as one long name.
        slotProps={{ input: { 'aria-labelledby': nameId, 'aria-describedby': detailsId } }}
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
        </Box>
      </Box>
    </Box>
  )
}
