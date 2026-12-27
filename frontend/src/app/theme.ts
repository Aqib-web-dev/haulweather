import { createTheme } from '@mui/material/styles'

export const theme = createTheme({
  components: {
    // As typed, not in capitals, and tall enough for a thumb.
    MuiButton: { styleOverrides: { root: { textTransform: 'none', minHeight: 44 } } },
  },
})
