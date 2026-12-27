import Autocomplete from '@mui/material/Autocomplete'
import Box from '@mui/material/Box'
import TextField from '@mui/material/TextField'
import { useEffect, useRef, useState } from 'react'
import { useLazySearchPlacesQuery, type Place } from '../../api/tripApi'
import { canAskAgain, errorMessage } from '../../common/errorMessage'
import MessageWithRetry from '../../common/MessageWithRetry'

const MINIMUM_LETTERS = 3
const TYPING_PAUSE_MS = 300

// `choice` is where the picked match was in the list. With the text, it is enough to look the place
// up and pick it again after a refresh.
export type TypedPlace = { text: string; choice: number | null }

type Props = {
  label: string
  value: Place | null
  onChange: (place: Place | null) => void
  typed: TypedPlace
  onTypedChange: (typed: TypedPlace) => void
  error?: string
}

export default function PlaceField({
  label,
  value,
  onChange,
  typed,
  onTypedChange,
  error,
}: Props) {
  const [pausedText, setPausedText] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  // A picked place is not searched for again.
  const trimmedText = value ? '' : typed.text.trim()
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

  // Only after a refresh: a choice was made, but its place is gone.
  const chosenBefore = typed.choice === null ? undefined : places[typed.choice]
  useEffect(() => {
    if (chosenBefore) onChange(chosenBefore)
  }, [chosenBefore, onChange])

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
          onTypedChange(
            place
              ? { text: typed.text, choice: places.indexOf(place) }
              : { text: '', choice: null },
          )
          onChange(place)
        }}
        inputValue={value?.label ?? typed.text}
        onInputChange={(_event, newText, reason) => {
          // The other reasons would wipe what the driver typed. Clear is handled by onChange.
          if (reason !== 'input') return
          onTypedChange({ text: newText, choice: null })
          if (value) onChange(null)
        }}
        options={places}
        filterOptions={(options) => options}
        getOptionKey={(place) => `${place.label} ${place.latitude} ${place.longitude}`}
        loading={isSearching}
        // Material UI has both read out.
        loadingText="Searching…"
        noOptionsText={`No match for '${trimmedText}'`}
        forcePopupIcon={false}
        // Clear is large enough for a thumb, and the text stops before it.
        sx={{
          '& .MuiAutocomplete-clearIndicator': { width: 44, height: 44 },
          '&.MuiAutocomplete-hasClearIcon .MuiOutlinedInput-root': { pr: '55px' },
        }}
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
          onRetry={canAskAgain(search.error) ? retry : undefined}
        />
      )}
    </Box>
  )
}
