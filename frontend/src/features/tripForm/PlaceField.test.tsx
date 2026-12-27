import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { Provider } from 'react-redux'
import type { Place } from '../../api/tripApi'
import { makeStore } from '../../app/store'
import PlaceField, { type TypedPlace } from './PlaceField'

const dallas: Place = { label: 'Dallas, TX', latitude: 32.77, longitude: -96.79, state_code: 'TX' }
const chicago: Place = { label: 'Chicago, IL', latitude: 41.88, longitude: -87.63, state_code: 'IL' }
const limit = "You've reached today's limit. Try again in about 3 hours."
const searchFailed = "Can't search places right now"

const fetchFake = vi.fn<(request: Request) => Promise<Response>>()
const onChange = vi.fn<(place: Place | null) => void>()

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function answerWith(...places: Place[]) {
  fetchFake.mockImplementation(async () => reply({ places }))
}

function failWith(status: number, message: string) {
  fetchFake.mockImplementation(async () => reply({ code: 'x', message }, status))
}

function sentTexts() {
  return fetchFake.mock.calls.map(([request]) => new URL(request.url).searchParams.get('text'))
}

const nothingTyped: TypedPlace = { text: '', choice: null }

function Field({ error, saved = nothingTyped }: { error?: string; saved?: TypedPlace }) {
  const [place, setPlace] = useState<Place | null>(null)
  const [typed, setTyped] = useState(saved)
  return (
    <PlaceField
      label="From"
      value={place}
      typed={typed}
      onTypedChange={setTyped}
      error={error}
      onChange={(next) => {
        onChange(next)
        setPlace(next)
      }}
    />
  )
}

function renderField(error?: string) {
  render(
    <Provider store={makeStore()}>
      <Field error={error} />
    </Provider>,
  )
  const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'From' })
  act(() => input.focus())
  return input
}

function type(input: HTMLInputElement, text: string) {
  fireEvent.change(input, { target: { value: text } })
}

async function wait(milliseconds: number) {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds))
}

// RTK Query tells the page about a reply on the next animation frame.
const nextFrame = () => wait(20)

async function search(input: HTMLInputElement, text: string) {
  type(input, text)
  await wait(300)
  await nextFrame()
}

const optionTexts = () => screen.queryAllByRole('option').map((option) => option.textContent)

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', fetchFake)
  fetchFake.mockReset()
  onChange.mockReset()
  answerWith(dallas)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// MUI hides a placeholder until the label has moved up out of its way.
test('shows the hint in an empty box nobody has tapped yet', () => {
  const input = renderField()
  act(() => input.blur())

  expect(input.placeholder).toBe('Address, city or ZIP')
  expect(screen.getByText('From', { selector: 'label' }).getAttribute('data-shrink')).toBe('true')
})

test('lists the matches as sent, even without the typed text in them', async () => {
  const input = renderField()

  await search(input, 'dallas texas')

  expect(optionTexts()).toEqual(['Dallas, TX'])
})

test.each(['da', '   ', '  da  '])('sends nothing and shows no list for %j', async (text) => {
  const input = renderField()

  await search(input, text)

  expect(fetchFake).not.toHaveBeenCalled()
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('sends 1 request for "dall" typed quickly, 300 ms after the last letter', async () => {
  const input = renderField()

  for (const text of ['d', 'da', 'dal']) {
    type(input, text)
    await wait(100)
  }
  type(input, 'dall')
  await wait(299)
  expect(fetchFake).not.toHaveBeenCalled()
  await wait(1)
  expect(fetchFake).toHaveBeenCalledTimes(1)
  await nextFrame()

  expect(sentTexts()).toEqual(['dall'])
  expect(new URL(fetchFake.mock.calls[0][0].url).pathname).toBe('/api/places')
  expect(optionTexts()).toEqual(['Dallas, TX'])
})

test('trims the text before sending it', async () => {
  const input = renderField()

  await search(input, '  dallas  ')

  expect(sentTexts()).toEqual(['dallas'])
})

test('sends 1 request when quick changes keep ending on the same text', async () => {
  const input = renderField()

  for (const text of ['dall', 'dalla', 'dall', 'dalla', 'dall']) {
    type(input, text)
    await wait(100)
  }
  await wait(1000)

  expect(sentTexts()).toEqual(['dall'])
})

test('waits the full 300 ms again when the text returns to one that failed', async () => {
  failWith(502, searchFailed)
  const input = renderField()
  await search(input, 'dall')

  type(input, 'dalla')
  await wait(100)
  type(input, 'dall')
  await wait(299)
  expect(sentTexts()).toEqual(['dall'])

  await wait(1)
  await wait(1000)
  expect(sentTexts()).toEqual(['dall', 'dall'])
})

test('never shows an old failure again while the same text is searched anew', async () => {
  failWith(502, searchFailed)
  const input = renderField()
  await search(input, 'dall')
  type(input, 'dalla')
  await wait(100)

  fetchFake.mockImplementation(() => new Promise<Response>(() => {}))
  type(input, 'dall')
  // Records all that gets added to the page, even if it is gone again by the next check.
  const added: string[] = []
  const observer = new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach((node) => added.push(node.textContent ?? ''))
  })
  observer.observe(document.body, { childList: true, subtree: true })
  await wait(300)
  await nextFrame()
  observer.disconnect()

  expect(added.join(' ')).not.toContain(searchFailed)
  expect(screen.getAllByRole('status').map((status) => status.textContent)).toEqual(['Searching…'])
  expect(sentTexts()).toEqual(['dall', 'dall'])
})

test('hands over the picked place, and takes it back when the text is edited', async () => {
  const input = renderField()
  await search(input, 'dall')

  fireEvent.click(screen.getByRole('option', { name: 'Dallas, TX' }))
  await wait(1000)

  expect(onChange.mock.calls).toEqual([[dallas]])
  expect(input.value).toBe('Dallas, TX')
  expect(sentTexts()).toEqual(['dall'])
  expect(screen.queryByRole('listbox')).toBeNull()

  type(input, 'Dallas, T')

  expect(onChange).toHaveBeenLastCalledWith(null)
  expect(input.value).toBe('Dallas, T')
  await wait(300)
  expect(sentTexts()).toEqual(['dall', 'Dallas, T'])
})

test('keeps the typed text when the driver leaves the box', async () => {
  const input = renderField()
  await search(input, 'dall')

  act(() => input.blur())

  expect(input.value).toBe('dall')
})

test('does not open the list once the driver has left the box', async () => {
  const input = renderField()
  type(input, 'dall')

  act(() => input.blur())
  await wait(300)

  expect(screen.queryByRole('listbox')).toBeNull()
  expect(screen.queryByText('Searching…')).toBeNull()
})

test('says "Searching…" until the reply arrives', async () => {
  fetchFake.mockImplementation(() => new Promise<Response>(() => {}))
  const input = renderField()

  type(input, 'dall')
  expect(screen.getByRole('status').textContent).toBe('Searching…')
  await wait(5000)

  expect(screen.getByRole('status').textContent).toBe('Searching…')
})

test('says when nothing matches', async () => {
  answerWith()
  const input = renderField()

  await search(input, 'qzxvkj wqpz')

  expect(screen.getByRole('status').textContent).toBe("No match for 'qzxvkj wqpz'")
})

test('sends a failed search once, and once more on Retry', async () => {
  failWith(502, searchFailed)
  const input = renderField()
  await search(input, 'dall')
  expect(screen.getByRole('alert').textContent).toContain(searchFailed)

  await wait(5000)
  act(() => {
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('online'))
  })
  await wait(5000)
  expect(fetchFake).toHaveBeenCalledTimes(1)

  answerWith(dallas)
  const retry = screen.getByRole('button', { name: 'Retry' })
  act(() => retry.focus())
  fireEvent.click(retry)
  await nextFrame()

  expect(sentTexts()).toEqual(['dall', 'dall'])
  expect(document.activeElement).toBe(input)
  expect(optionTexts()).toEqual(['Dallas, TX'])
  expect(screen.queryByRole('alert')).toBeNull()
})

test.each([
  [429, limit],
  [400, 'Type 200 letters or fewer'],
])('shows the message of a %i without Retry', async (status, message) => {
  failWith(status, message)
  const input = renderField()

  await search(input, 'dall')

  expect(screen.getByRole('alert').textContent).toBe(message)
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
})

test('keeps the list shut in a box the driver has left, when another box finds its text', async () => {
  failWith(502, searchFailed)
  render(
    <Provider store={makeStore()}>
      <Field />
      <Field />
    </Provider>,
  )
  const [first, second] = screen.getAllByRole<HTMLInputElement>('combobox', { name: 'From' })
  act(() => first.focus())
  await search(first, 'dall')

  answerWith(dallas)
  act(() => second.focus())
  await search(second, 'dall')

  expect(screen.getAllByRole('listbox')).toHaveLength(1)
})

test('says the driver is offline when there is no internet', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  fetchFake.mockRejectedValue(new TypeError('Failed to fetch'))
  const input = renderField()

  await search(input, 'dall')

  expect(screen.getByRole('alert').textContent).toContain("You're offline")
  screen.getByRole('button', { name: 'Retry' })
})

test('never shows a slow older reply over a newer one', async () => {
  let answerOld: (response: Response) => void = () => {}
  fetchFake.mockImplementationOnce(() => new Promise<Response>((resolve) => (answerOld = resolve)))
  const input = renderField()
  await search(input, 'dall')

  answerWith(chicago)
  await search(input, 'chic')
  await act(async () => answerOld(reply({ places: [dallas] })))
  await nextFrame()

  expect(optionTexts()).toEqual(['Chicago, IL'])
})

test('drops the old matches while a newer text is being searched', async () => {
  const input = renderField()
  await search(input, 'dall')

  fetchFake.mockImplementation(() => new Promise<Response>(() => {}))
  await search(input, 'chic')

  expect(optionTexts()).toEqual([])
  expect(screen.getByRole('status').textContent).toBe('Searching…')
})

test('shows nothing when a reply arrives after the text was deleted', async () => {
  let answer: (response: Response) => void = () => {}
  fetchFake.mockImplementation(() => new Promise<Response>((resolve) => (answer = resolve)))
  const input = renderField()
  await search(input, 'dall')

  type(input, '')
  await act(async () => answer(reply({ places: [dallas] })))
  await wait(300)

  expect(input.value).toBe('')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('empties the box and takes the place back on Clear', async () => {
  const input = renderField()
  await search(input, 'dall')
  fireEvent.click(screen.getByRole('option', { name: 'Dallas, TX' }))

  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  await wait(300)

  expect(input.value).toBe('')
  expect(onChange).toHaveBeenLastCalledWith(null)
  expect(sentTexts()).toEqual(['dall'])
  expect(screen.queryByRole('listbox')).toBeNull()
})

test('asks only once for a text it already has an answer for', async () => {
  const input = renderField()
  await search(input, 'dall')
  await search(input, 'dalla')

  await search(input, 'dall')

  expect(sentTexts()).toEqual(['dall', 'dalla'])
  expect(optionTexts()).toEqual(['Dallas, TX'])
})

test('lists two matches that have the same text', async () => {
  const consoleError = vi.spyOn(console, 'error')
  answerWith(dallas, { ...dallas, latitude: 33.5 })
  const input = renderField()

  await search(input, 'dall')

  expect(optionTexts()).toEqual(['Dallas, TX', 'Dallas, TX'])
  expect(consoleError).not.toHaveBeenCalled()
})

test('shows a form error by the box', () => {
  renderField('Pick a place from the list')

  expect(screen.getByRole('alert').textContent).toBe('Pick a place from the list')
  expect(screen.getByRole('combobox').getAttribute('aria-invalid')).toBe('true')
})

// After a refresh, the box has the typed text and which match was picked, but not the place.
async function renderSaved(saved: TypedPlace) {
  render(
    <Provider store={makeStore()}>
      <Field saved={saved} />
    </Provider>,
  )
  await wait(300)
  await nextFrame()
  return screen.getByRole<HTMLInputElement>('combobox', { name: 'From' })
}

test('looks a saved text up once and picks the same match again', async () => {
  answerWith(chicago, dallas)

  const input = await renderSaved({ text: 'dall', choice: 1 })

  expect(sentTexts()).toEqual(['dall'])
  expect(onChange.mock.calls).toEqual([[dallas]])
  expect(input.value).toBe('Dallas, TX')
})

test('leaves the saved text alone when its match is no longer in the list', async () => {
  const input = await renderSaved({ text: 'dall', choice: 3 })

  expect(onChange).not.toHaveBeenCalled()
  expect(input.value).toBe('dall')
})

test('picks nothing when the driver changes a saved text before the reply', async () => {
  let answer: (response: Response) => void = () => {}
  fetchFake.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
  const input = await renderSaved({ text: 'dall', choice: 0 })

  type(input, 'dalla')
  answer(reply({ places: [dallas] }))
  await wait(300)
  answer(reply({ places: [dallas] }))
  await nextFrame()

  expect(onChange).not.toHaveBeenCalled()
  expect(input.value).toBe('dalla')
})

test('picks the saved match after a failed lookup is retried', async () => {
  failWith(502, searchFailed)
  const input = await renderSaved({ text: 'dall', choice: 0 })
  expect(screen.getByText(searchFailed)).toBeTruthy()
  answerWith(dallas)

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await nextFrame()

  expect(input.value).toBe('Dallas, TX')
})
