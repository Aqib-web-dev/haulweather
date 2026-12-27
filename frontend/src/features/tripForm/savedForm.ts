import type { TypedPlace } from './PlaceField'

const STORAGE_KEY = 'haulweather-form'

// As typed. TomTom's terms do not let us keep its results, so a picked place is never in here.
export type SavedForm = {
  origin: TypedPlace
  destination: TypedPlace
  departure: string
  load: string
  intervalMiles: number
}

const emptyForm: SavedForm = {
  origin: { text: '', choice: null },
  destination: { text: '', choice: null },
  departure: '',
  load: '',
  intervalMiles: 25,
}

// The tab's own storage: it lasts through a refresh and goes when the tab is closed.
// A browser can block it, and then the form only starts empty after a refresh.
export function readSavedForm(): SavedForm {
  try {
    return { ...emptyForm, ...JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') }
  } catch {
    return emptyForm
  }
}

export function saveForm(form: SavedForm) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(form))
  } catch {
    // Nothing for the driver to do.
  }
}
