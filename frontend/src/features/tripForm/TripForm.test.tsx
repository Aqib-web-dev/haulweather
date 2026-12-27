import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import type { Place } from '../../api/tripApi'
import { makeStore } from '../../app/store'
import TripForm, { type FormError } from './TripForm'

const dallas: Place = { label: 'Dallas, TX', latitude: 32.77, longitude: -96.79, state_code: 'TX' }
const chicago: Place = { label: 'Chicago, IL', latitude: 41.88, longitude: -87.63, state_code: 'IL' }

const originMessage = 'Pick a starting place from the list'
const destinationMessage = 'Pick a destination from the list'
const departureMessage = 'Enter the departure date and time'
const loadMessage = 'Enter a whole number from 0 to 50,000 lb'

const fetchFake = vi.fn(async (request: Request) => {
  const { pathname, searchParams } = new URL(request.url)
  // No test here is about the search that the form starts.
  if (pathname !== '/api/places') return new Promise<Response>(() => {})
  const text = searchParams.get('text')!
  return new Response(JSON.stringify({ places: [text === 'dall' ? dallas : chicago] }), {
    headers: { 'Content-Type': 'application/json' },
  })
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', fetchFake)
  fetchFake.mockClear()
  sessionStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function renderForm(serverError?: FormError) {
  const store = makeStore()
  const form = (error?: FormError) => (
    <Provider store={store}>
      <TripForm serverError={error} />
    </Provider>
  )
  const { rerender } = render(form(serverError))
  return { store, sendBack: (error: FormError) => rerender(form(error)) }
}

const from = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'From' })
const to = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'To' })
const departure = () => screen.getByLabelText<HTMLInputElement>('Departure')
const load = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Load' })
const interval = () =>
  screen.getByRole<HTMLSelectElement>('combobox', { name: 'Checkpoints every' })
const plan = () => fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
const change = (input: HTMLElement, value: string) =>
  fireEvent.change(input, { target: { value } })
const alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent)
// The message a screen reader reads out with the box.
const messageOf = (box: HTMLElement) =>
  document.getElementById(box.getAttribute('aria-describedby') ?? '')?.textContent

const focus = (box: HTMLElement) => act(() => box.focus())

async function wait(milliseconds: number) {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds))
}

// Types in a place box and waits for the matches, which show on the next animation frame.
async function search(box: HTMLInputElement, text: string) {
  focus(box)
  change(box, text)
  await wait(300)
  await wait(20)
}

async function pick(box: HTMLInputElement, text: string, place: Place) {
  await search(box, text)
  fireEvent.click(screen.getByRole('option', { name: place.label }))
}

async function fillIn(leaveEmpty?: 'From' | 'To' | 'Departure' | 'Load') {
  if (leaveEmpty !== 'From') await pick(from(), 'dall', dallas)
  if (leaveEmpty !== 'To') await pick(to(), 'chic', chicago)
  if (leaveEmpty !== 'Departure') change(departure(), '2026-12-28T14:20')
  if (leaveEmpty !== 'Load') change(load(), '42000')
}

test('labels every box, gives its hint and starts the checkpoints on 25 miles', () => {
  renderForm()

  expect(messageOf(departure())).toBe('Local time at the starting place')
  expect(departure().type).toBe('datetime-local')
  expect(messageOf(load())).toBe('Cargo only, in lb')
  expect(load().inputMode).toBe('numeric')
  expect(interval().value).toBe('25')
  expect([...interval().options].map((option) => option.text)).toEqual([
    '10 miles',
    '25 miles',
    '50 miles',
  ])
  expect(alerts()).toEqual([])
})

test('says how to fix each empty box, and starts no search', () => {
  const { store } = renderForm()

  plan()

  expect(alerts()).toEqual([originMessage, destinationMessage, departureMessage, loadMessage])
  for (const box of [from(), to(), departure(), load()]) {
    expect(box.getAttribute('aria-invalid')).toBe('true')
  }
  expect(store.getState().trip).toMatchObject({ searchNumber: 0, trip: null })
  expect(fetchFake).not.toHaveBeenCalled()
})

test.each([
  ['From', originMessage],
  ['To', destinationMessage],
  ['Departure', departureMessage],
  ['Load', loadMessage],
] as const)('starts no search when only %s is empty, and says so', async (empty, message) => {
  const { store } = renderForm()
  await fillIn(empty)

  plan()

  expect(alerts()).toEqual([message])
  expect(store.getState().trip.searchNumber).toBe(0)
})

test('keeps each hint beside its error, and reads out only the error', () => {
  renderForm()

  plan()

  expect(messageOf(departure())).toBe(`${departureMessage}Local time at the starting place`)
  expect(messageOf(load())).toBe(`${loadMessage}Cargo only, in lb`)
  expect(alerts()).toEqual([originMessage, destinationMessage, departureMessage, loadMessage])
})

test('starts a search with the trip as typed', async () => {
  const { store } = renderForm()
  await fillIn()

  plan()

  expect(store.getState().trip.searchNumber).toBe(1)
  expect(store.getState().trip.trip).toStrictEqual({
    origin: dallas,
    destination: chicago,
    departure_local: '2026-12-28T14:20',
    load_lb: 42000,
    interval_miles: 25,
  })
  expect(alerts()).toEqual([])
})

test('counts each search, and sends the chosen checkpoint interval', async () => {
  const { store } = renderForm()
  await fillIn()
  plan()

  change(interval(), '50')
  plan()

  expect(store.getState().trip.searchNumber).toBe(2)
  expect(store.getState().trip.trip?.interval_miles).toBe(50)
})

test.each([
  '-1',
  '50001',
  '50,001',
  '12.5',
  '1e3',
  '12,00',
  '1,2,000',
  ',500',
  '12,',
  '   ',
])('refuses a load of %j', async (text) => {
  const { store } = renderForm()
  await fillIn()
  change(load(), text)

  plan()

  expect(alerts()).toEqual([loadMessage])
  expect(store.getState().trip.searchNumber).toBe(0)
})

test.each([
  ['0', 0],
  ['50000', 50000],
  ['12,000', 12000],
  ['50,000', 50000],
])('accepts a load of %s', async (text, pounds) => {
  const { store } = renderForm()
  await fillIn()
  change(load(), text)

  plan()

  expect(store.getState().trip.trip?.load_lb).toBe(pounds)
})

test('asks for a pick when a place was typed, or edited after picking', async () => {
  const { store } = renderForm()
  await fillIn()
  change(from(), 'Dallas, T')
  focus(to())
  change(to(), 'somewhere')

  plan()

  expect(messageOf(from())).toBe(originMessage)
  expect(messageOf(to())).toBe(destinationMessage)
  expect(store.getState().trip.searchNumber).toBe(0)
})

test('clears the error of the box that changes, and keeps the others', async () => {
  renderForm()
  plan()

  change(load(), '1')
  expect(alerts()).toEqual([originMessage, destinationMessage, departureMessage])

  change(departure(), '2026-12-28T14:20')
  expect(alerts()).toEqual([originMessage, destinationMessage])

  // Typing is a change too, before anything is picked.
  focus(from())
  change(from(), 'da')
  expect(alerts()).toEqual([destinationMessage])
  expect(messageOf(to())).toBe(destinationMessage)

  focus(to())
  change(to(), 'ch')
  expect(alerts()).toEqual([])
})

test.each([
  ['From', from, 'dall', dallas, originMessage],
  ['To', to, 'chic', chicago, destinationMessage],
])("clears %s's error when a match is picked from the list", async (name, box, typed, place, message) => {
  renderForm()
  // Plan moves to the first wrong box, so From is filled to leave the driver in To.
  if (name === 'To') await pick(from(), 'dall', dallas)
  await search(box(), typed)
  // As Enter with nothing highlighted does: the error shows with the list still open.
  plan()
  expect(messageOf(box())).toBe(message)

  fireEvent.click(screen.getByRole('option', { name: place.label }))

  expect(box().getAttribute('aria-invalid')).toBe('false')
})

test('moves to the first wrong box after each failed Plan', async () => {
  renderForm()
  await fillIn('To')
  change(load(), 'heavy')

  plan()
  expect(document.activeElement).toBe(to())

  focus(load())
  plan()
  expect(document.activeElement).toBe(to())
})

test('moves to a place box with typed text without opening its list', async () => {
  renderForm()
  await search(from(), 'dall')
  focus(departure())

  plan()
  await wait(300)

  expect(document.activeElement).toBe(from())
  expect(screen.queryByRole('listbox')).toBeNull()
})

test.each([
  ['origin', from, 'x'],
  ['destination', to, 'x'],
  ['departure_local', departure, '2026-12-29T09:00'],
  ['load_lb', load, '1000'],
  ['interval_miles', interval, '10'],
] as const)('shows a server error for %s by that box until it changes', async (field, box, value) => {
  const { sendBack } = renderForm()
  await fillIn()
  plan()

  sendBack({ field, message: 'Fix this box' })

  expect(messageOf(box())).toContain('Fix this box')
  expect(alerts()).toEqual(['Fix this box'])
  expect(box().getAttribute('aria-invalid')).toBe('true')
  expect([from().value, to().value, departure().value, load().value]).toEqual([
    'Dallas, TX',
    'Chicago, IL',
    '2026-12-28T14:20',
    '42000',
  ])

  focus(box())
  change(box(), value)

  expect(alerts()).toEqual([])
})

test('shows a server error again when a new reply repeats it', () => {
  const { sendBack } = renderForm()
  const reply = (): FormError => ({ field: 'departure_local', message: 'Pick a later time' })
  sendBack(reply())
  change(departure(), '2026-12-29T09:00')
  expect(alerts()).toEqual([])

  sendBack(reply())

  expect(alerts()).toEqual(['Pick a later time'])
})

test('keeps the other errors when a server error arrives', () => {
  const { sendBack } = renderForm()
  plan()

  sendBack({ field: 'departure_local', message: 'Pick a later time' })

  expect(alerts()).toEqual([originMessage, destinationMessage, 'Pick a later time', loadMessage])
})

test('says "Planning…" and turns the button off while a search runs', () => {
  render(
    <Provider store={makeStore()}>
      <TripForm isPlanning />
    </Provider>,
  )

  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Planning…' }).disabled).toBe(true)
  expect(screen.queryByRole('button', { name: 'Plan' })).toBeNull()
})

// A refresh empties the page's memory, but not the tab's storage.
async function refresh() {
  cleanup()
  const { store } = renderForm()
  await wait(300)
  await wait(20)
  return store
}

test('fills the form in again after a refresh, ready to plan', async () => {
  renderForm()
  await fillIn()
  change(interval(), '50')

  const store = await refresh()

  expect(from().value).toBe('Dallas, TX')
  expect(to().value).toBe('Chicago, IL')
  expect(departure().value).toBe('2026-12-28T14:20')
  expect(load().value).toBe('42000')
  expect(interval().value).toBe('50')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(store.getState().trip.trip).toBeNull()
  plan()
  expect(store.getState().trip.trip).toEqual({
    origin: dallas,
    destination: chicago,
    departure_local: '2026-12-28T14:20',
    load_lb: 42000,
    interval_miles: 50,
  })
})

test('fills the form in again after a second refresh', async () => {
  renderForm()
  await fillIn()

  await refresh()
  await refresh()

  expect(from().value).toBe('Dallas, TX')
  expect(to().value).toBe('Chicago, IL')
})

// TomTom's terms do not let us keep its results.
test('saves what the driver typed, and nothing from TomTom', async () => {
  renderForm()
  await fillIn()

  const saved = JSON.stringify({ ...sessionStorage })

  expect(saved).toContain('dall')
  expect(saved).not.toMatch(/Dallas|Chicago|32\.77|96\.79|41\.88|87\.63/)
  expect(localStorage).toHaveLength(0)
})

test('keeps typed text that was never picked, without picking for the driver', async () => {
  renderForm()
  await search(from(), 'dall')

  await refresh()

  expect(from().value).toBe('dall')
  plan()
  expect(alerts()).toContain(originMessage)
})

test('starts empty when the saved form cannot be read', () => {
  sessionStorage.setItem('haulweather-form', '{half')

  renderForm()

  expect(from().value).toBe('')
  expect(interval().value).toBe('25')
})

test('still works when the browser blocks saving', async () => {
  const blocked = () => {
    throw new DOMException('Blocked', 'SecurityError')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
  const { store } = renderForm()
  await fillIn()

  plan()

  expect(store.getState().trip.trip).toMatchObject({ origin: dallas, destination: chicago })
})
