import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import type { TruckRoute } from '../../api/tripApi'

export default function CheckpointList({ route }: { route: TruckRoute }) {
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
        }}
      >
        {/* By their order, because two checkpoints can be at the same place. */}
        {route.checkpoints.map((checkpoint, index) => (
          <li key={index}>
            <div>{checkpoint.mile_text}</div>
            <div>{checkpoint.arrival_text}</div>
          </li>
        ))}
      </Box>
    </Box>
  )
}
