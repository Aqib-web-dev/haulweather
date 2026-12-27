import Autocomplete from '@mui/material/Autocomplete'
import Box from '@mui/material/Box'
import TextField from '@mui/material/TextField'
import { useEffect, useRef, useState } from 'react'
import { useLazySearchPlacesQuery, type Place } from '../../api/tripApi'
import { errorMessage } from '../../common/errorMessage'
import MessageWithRetry from '../../common/MessageWithRetry'

const MINIMUM_LETTERS = 3
const TYPING_PAUSE_MS = 300

type Props = {
  label: string
  value: Place | null
  onChange: (place: Place | null) => void
  error?: string
}

export default function PlaceField({ label, value, onChange, error }: Props) {
  const [text, setText] = useState(value?.label ?? '')
  const [pausedText, setPausedText] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // A picked place is not searched for again.
  const trimmedText = value ? '' : text.trim()
  const isSearchable = trimmedText.length >= MINIMUM_LETTERS

  const [searchPlaces, search] = useLazySearchPlacesQuery()

  useEffect(() => {
    const timer = setTimeout(() => {
      // Asked before the text counts as paused, so an old failure never shows again.
      // true: an answered text comes from memory.
      if (isSearchable) searchPlaces(trimmedText, true)
      setPausedText(trimmedText)
    }, TYPING_PAUSE_MS)
    return () => {
      clearTimeout(timer)
      // Forgotten on any change, so going back to an earlier text waits the full pause too.
      setPausedText('')
    }
  }, [trimmedText, isSearchable, searchPlaces])

  const isPaused = isSearchable && pausedText === trimmedText
  // currentData only ever belongs to the text asked for now, so a slow older reply can't show.
  const places = (isPaused && search.currentData?.places) || []
  const isSearching = isSearchable && (!isPaused || search.isFetching)
  const hasFailed = isPaused && search.isError
  const status = (search.error as { status?: unknown } | undefined)?.status
  // Asking again can't help with a limit or with text the server refuses.
  const canRetry = status !== 400 && status !== 429

  function retry() {
    searchPlaces(trimmedText)
    // Back to the box, where the list shows the search and its results.
    inputRef.current?.focus()
    setIsOpen(true)
  }

  return (
    <Box>
      <Autocomplete<Place>
        open={isOpen && isSearchable && !hasFailed}
        onOpen={() => setIsOpen(true)}
        onClose={() => setIsOpen(false)}
        // onClose is not called if the driver leaves while the list is hidden, as after a failure.
        onBlur={() => setIsOpen(false)}
        value={value}
        onChange={(_event, place) => {
          setText(place?.label ?? '')
          onChange(place)
        }}
        inputValue={text}
        onInputChange={(_event, newText, reason) => {
          // The other reasons would wipe what the driver typed. Clear is handled by onChange.
          if (reason !== 'input') return
          setText(newText)
          if (value) onChange(null)
        }}
        options={places}
        filterOptions={(options) => options}
        getOptionKey={(place) => `${place.label} ${place.latitude} ${place.longitude}`}
        loading={isSearching}
        loadingText={<span role="alert">Searching…</span>}
        noOptionsText={<span role="alert">No match for '{trimmedText}'</span>}
        forcePopupIcon={false}
        renderInput={(params) => (
          <TextField
            {...params}
            inputRef={inputRef}
            label={label}
            placeholder="Address, city or ZIP"
            error={Boolean(error)}
            helperText={error}
            // The label stays above the box, or it would cover the hint.
            slotProps={{
              ...params.slotProps,
              inputLabel: { ...params.slotProps.inputLabel, shrink: true },
              formHelperText: { role: 'alert' },
            }}
          />
        )}
      />
      {hasFailed && (
        <MessageWithRetry
          message={errorMessage(search.error, "Can't search places right now")}
          onRetry={canRetry ? retry : undefined}
        />
      )}
    </Box>
  )
}
