import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import { useEffect, useState, type FormEvent, type Ref } from 'react'
import { flushSync } from 'react-dom'
import type { Place } from '../../api/tripApi'
import { useAppDispatch } from '../../app/hooks'
import type { Trip } from '../trip/tripSlice'
import { planTrip } from '../trip/useTripSearch'
import PlaceField from './PlaceField'
import { readSavedForm, saveForm } from './savedForm'

const INTERVALS_MILES = [10, 25, 50]
const MAXIMUM_LOAD_LB = 50_000

// The body of an error reply. `field` names the box at fault.
export type FormError = { field?: keyof Trip; message: string }

type Errors = Partial<Record<keyof Trip, string>>

type Props = {
  // Pass the same object until there is a new reply, or a cleared error comes back.
  serverError?: FormError
  isPlanning?: boolean
  planButtonRef?: Ref<HTMLButtonElement>
}

// Null if the text is not a whole number of pounds that a truck can carry. "12,000" is fine.
function readLoad(text: string): number | null {
  const trimmed = text.trim()
  if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(trimmed)) return null
  const pounds = Number(trimmed.replaceAll(',', ''))
  return pounds <= MAXIMUM_LOAD_LB ? pounds : null
}

// Under a box: its error, if it has one, and then its hint, which stays.
function helperText(error: string | undefined, hint?: string) {
  if (!error) return hint
  return (
    <>
      <Box component="span" role="alert" sx={{ display: 'block' }}>
        {error}
      </Box>
      {hint && (
        <Box component="span" sx={{ color: 'text.secondary' }}>
          {hint}
        </Box>
      )}
    </>
  )
}

export default function TripForm({ serverError, isPlanning, planButtonRef }: Props) {
  const dispatch = useAppDispatch()
  const [origin, setOrigin] = useState<Place | null>(null)
  const [destination, setDestination] = useState<Place | null>(null)
  const [saved] = useState(readSavedForm)
  const [typedOrigin, setTypedOrigin] = useState(saved.origin)
  const [typedDestination, setTypedDestination] = useState(saved.destination)
  const [departure, setDeparture] = useState(saved.departure)
  const [load, setLoad] = useState(saved.load)
  const [intervalMiles, setIntervalMiles] = useState(saved.intervalMiles)
  const [errors, setErrors] = useState<Errors>({})

  useEffect(() => {
    saveForm({
      origin: typedOrigin,
      destination: typedDestination,
      departure,
      load,
      intervalMiles,
    })
  }, [typedOrigin, typedDestination, departure, load, intervalMiles])

  // A new server error joins the others, so that changing its box can clear it.
  const [seenServerError, setSeenServerError] = useState<FormError>()
  if (serverError !== seenServerError) {
    setSeenServerError(serverError)
    const field = serverError?.field
    if (field) setErrors((current) => ({ ...current, [field]: serverError.message }))
  }

  function clearError(field: keyof Trip) {
    setErrors((current) => ({ ...current, [field]: undefined }))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const loadPounds = readLoad(load)
    // The same words as the back end's, in serializers.py.
    // Put on the page at once, so the wrong boxes are marked before one is looked for.
    flushSync(() =>
      setErrors({
        origin: origin ? undefined : 'Pick a starting place from the list',
        destination: destination ? undefined : 'Pick a destination from the list',
        departure_local: departure ? undefined : 'Enter the departure date and time',
        load_lb: loadPounds === null ? 'Enter a whole number from 0 to 50,000 lb' : undefined,
      }),
    )
    if (!origin || !destination || !departure || loadPounds === null) {
      // Brings the first wrong box into view and has its message read out.
      event.currentTarget.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      return
    }
    dispatch(
      planTrip({
        origin,
        destination,
        departure_local: departure,
        load_lb: loadPounds,
        interval_miles: intervalMiles,
      }),
    )
  }

  return (
    // noValidate: the browser's own popups would hide the messages here.
    <Stack component="form" noValidate onSubmit={submit} spacing={2}>
      {/* onChange on the Box also hears typing that has not picked a place yet. */}
      <Box onChange={() => clearError('origin')}>
        <PlaceField
          label="From"
          value={origin}
          typed={typedOrigin}
          onTypedChange={setTypedOrigin}
          error={errors.origin}
          onChange={(place) => {
            setOrigin(place)
            clearError('origin')
          }}
        />
      </Box>
      <Box onChange={() => clearError('destination')}>
        <PlaceField
          label="To"
          value={destination}
          typed={typedDestination}
          onTypedChange={setTypedDestination}
          error={errors.destination}
          onChange={(place) => {
            setDestination(place)
            clearError('destination')
          }}
        />
      </Box>
      <TextField
        type="datetime-local"
        label="Departure"
        value={departure}
        onChange={(event) => {
          setDeparture(event.target.value)
          clearError('departure_local')
        }}
        error={Boolean(errors.departure_local)}
        helperText={helperText(errors.departure_local, 'Local time at the starting place')}
        slotProps={{ inputLabel: { shrink: true } }}
      />
      {/* A text box, because a number box hides text like "1e3" from the check. */}
      <TextField
        label="Load"
        value={load}
        onChange={(event) => {
          setLoad(event.target.value)
          clearError('load_lb')
        }}
        error={Boolean(errors.load_lb)}
        helperText={helperText(errors.load_lb, 'Cargo only, in lb')}
        slotProps={{ inputLabel: { shrink: true }, htmlInput: { inputMode: 'numeric' } }}
      />
      <TextField
        select
        label="Checkpoints every"
        value={intervalMiles}
        onChange={(event) => {
          setIntervalMiles(Number(event.target.value))
          clearError('interval_miles')
        }}
        error={Boolean(errors.interval_miles)}
        helperText={helperText(errors.interval_miles)}
        slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
      >
        {INTERVALS_MILES.map((miles) => (
          <option key={miles} value={miles}>
            {miles} miles
          </option>
        ))}
      </TextField>
      {/* Off while planning, which also stops Enter in a box from starting another search. */}
      <Button
        ref={planButtonRef}
        type="submit"
        variant="contained"
        size="large"
        disabled={isPlanning}
      >
        {isPlanning ? 'Planning…' : 'Plan'}
      </Button>
    </Stack>
  )
}
