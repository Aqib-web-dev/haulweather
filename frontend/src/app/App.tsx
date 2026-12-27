import Box from '@mui/material/Box'
import CssBaseline from '@mui/material/CssBaseline'
import Stack from '@mui/material/Stack'
import { ThemeProvider } from '@mui/material/styles'
import Typography from '@mui/material/Typography'
import TripForm from '../features/tripForm/TripForm'
import { theme } from './theme'

export default function App() {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box component="main" sx={{ p: 2, maxWidth: 480 }}>
        <Stack spacing={2}>
          <Typography variant="h5" component="h1">
            haulweather
          </Typography>
          <TripForm />
          <Typography color="textSecondary">Enter a trip to see its routes here.</Typography>
        </Stack>
      </Box>
    </ThemeProvider>
  )
}
