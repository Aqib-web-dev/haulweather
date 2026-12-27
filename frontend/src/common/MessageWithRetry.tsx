import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'

type Props = {
  message: string
  onRetry?: () => void
}

export default function MessageWithRetry({ message, onRetry }: Props) {
  return (
    <Alert
      severity="error"
      action={
        onRetry && (
          <Button color="inherit" onClick={onRetry}>
            Retry
          </Button>
        )
      }
    >
      {message}
    </Alert>
  )
}
