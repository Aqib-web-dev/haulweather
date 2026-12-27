import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { Provider } from 'react-redux'
import {
  madeUpBackupsReply,
  madeUpHeatmapReply,
  madeUpRecommendedReply,
  madeUpRoutesReply,
  madeUpTrip,
  madeUpWeatherReply,
} from '../api/madeUpReplies'
import { useTripSearch } from '../features/trip/useTripSearch'
import App from './App'
import { makeStore } from './store'

// MapLibre can't draw in jsdom, and no test here is about the map.
vi.mock('../features/map/TripMap', () => ({ default: () => null }))
vi.mock('../features/map/mapBackground', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../features/map/mapBackground')>()),
  getMapBackground: () => new Promise(() => {}),
}))
// The page, its map area and its results each use it once each time they are drawn.
vi.mock('../features/trip/useTripSearch', async (importOriginal) => {
  const original = await importOriginal<typeof import('../features/trip/useTripSearch')>()
  return { ...original, useTripSearch: vi.fn(original.useTripSearch) }
})

const { origin, destination } = madeUpTrip
const enterTrip = 'Enter a trip to see its routes here.'

type Sent = { path: string; answer: (body: unknown, status?: number) => Promise<void> }
let sent: Sent[]
// Used up in turn. With none left, the weather is done at once.
let weatherReplies: unknown[]

beforeEach(() => {
  vi.useFakeTimers()
  sessionStorage.clear()
  sent = []
  weatherReplies = []
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url)
    if (pathname === '/api/places') {
      return Response.json({ places: [searchParams.get('text') === 'dall' ? origin : destination] })
    }
    if (pathname === '/api/weather') {
      const { routes } = await request.json()
      return Response.json((await weatherReplies.shift()) ?? madeUpWeatherReply(routes))
    }
    if (pathname === '/api/heatmap') return Response.json(madeUpHeatmapReply(await request.json()))
    return new Promise<Response>((resolve) => {
      const answer = (body: unknown, status = 200) => {
        resolve(Response.json(body, { status }))
        return wait(100)
      }
      sent.push({ path: pathname, answer })
    })
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function wait(milliseconds: number) {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds))
}

const box = (name: string) => screen.getByLabelText<HTMLInputElement>(name)
const typed = () => ['From', 'To', 'Departure', 'Load'].map((name) => box(name).value)
const filledIn = ['Dallas, TX', 'Chicago, IL', '2026-12-28T14:20', '42000']
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

async function pick(name: string, text: string, label: string) {
  act(() => box(name).focus())
  fireEvent.change(box(name), { target: { value: text } })
  await wait(300)
  await wait(20)
  fireEvent.click(screen.getByRole('option', { name: label }))
}

function renderApp() {
  render(
    <StrictMode>
      <Provider store={makeStore()}>
        <App />
      </Provider>
    </StrictMode>,
  )
}

async function planTrip() {
  renderApp()
  await pick('From', 'dall', 'Dallas, TX')
  await pick('To', 'chic', 'Chicago, IL')
  fireEvent.change(box('Departure'), { target: { value: '2026-12-28T14:20' } })
  fireEvent.change(box('Load'), { target: { value: '42000' } })
  click('Plan')
  await wait(100)
}

test('shows the app name, the form and what the map area is for', () => {
  renderApp()

  screen.getByRole('heading', { level: 1, name: 'haulweather' })
  screen.getByRole('button', { name: 'Plan' })
  screen.getByText(enterTrip)
})

test('sends one request when Plan is pressed twice', async () => {
  await planTrip()

  click('Planning…')
  await wait(100)

  expect(sent.map(({ path }) => path)).toEqual(['/api/routes'])
  screen.getByText('Finding truck routes')
  expect(screen.queryByText(enterTrip)).toBeNull()
})

// Enter in a box is tested in e2e/form.spec.ts, as jsdom doesn't submit a form on Enter.
test('keeps Plan off while it looks for another route', async () => {
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(2))
  screen.getByText('Looking for another route')

  fireEvent.click(screen.getByRole('button', { name: /^Plan/ }))
  await wait(100)

  expect(sent.map(({ path }) => path)).toEqual(['/api/routes', '/api/routes/backups'])
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Planning…' }).disabled).toBe(true)
})

test('Cancel keeps what the driver typed and turns Plan back on', async () => {
  await planTrip()

  click('Cancel')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Plan' }))
  await wait(100)

  expect(typed()).toEqual(filledIn)
  expect(screen.queryByText('Finding truck routes')).toBeNull()
  screen.getByText(enterTrip)

  click('Plan')
  await wait(100)
  expect(sent).toHaveLength(2)
})

test("puts a box's error by the box, and any other beside the progress", async () => {
  await planTrip()
  await sent[0].answer({ field: 'destination', message: 'The two places must be different' }, 400)

  expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
    'The two places must be different',
  ])
  expect(box('To').getAttribute('aria-invalid')).toBe('true')
  expect(typed()).toEqual(filledIn)
  expect(screen.queryByText(enterTrip)).toBeNull()

  click('Plan')
  await wait(100)
  expect(screen.queryByRole('alert')).toBeNull()
  await sent[1].answer({ message: "Couldn't get routes" }, 502)

  expect(screen.getAllByText("Couldn't get routes")).toHaveLength(1)
  expect(box('To').getAttribute('aria-invalid')).toBe('false')
  expect(screen.queryByText(enterTrip)).toBeNull()
  click('Retry')
  await wait(100)
  expect(sent).toHaveLength(3)
  screen.getByRole('button', { name: 'Planning…' })
})

test.each([
  ['the request fails', { message: "Couldn't get routes" }, 502],
  [
    'one of the two tries fails',
    {
      ...madeUpBackupsReply(2, 2),
      route_count_note: "Couldn't look for another route. Showing the 2 we found.",
    },
    200,
  ],
])('says once that no other route could be looked for when %s', async (_name, body, status) => {
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(2))
  screen.getByText('Looking for another route')

  await sent[1].answer(body, status)

  expect(screen.getAllByText(/Couldn't/).map((message) => message.textContent)).toEqual([
    "Couldn't look for another route. Showing the 2 we found.",
  ])
  screen.getByRole('button', { name: 'Plan' })
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
})

const summaries = () => screen.queryAllByRole<HTMLInputElement>('radio')
const selected = () => summaries().flatMap((radio, index) => (radio.checked ? [index + 1] : []))
const headings = () =>
  screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
const checkpointList = () => screen.getAllByRole('list').at(-1)!
const arrivals = () =>
  [...checkpointList().children].map(
    (row) => within(row as HTMLElement).getByText(/after departure$/).textContent,
  )
const arrivalsInReply = (index: number) =>
  madeUpRoutesReply(3).routes[index].checkpoints.map((checkpoint) => checkpoint.arrival_text)

test('lists no routes before there are any', async () => {
  await planTrip()

  expect(summaries()).toEqual([])
  expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
  expect(screen.queryByRole('list')).toBeNull()
})

test('selects the first route, and lists the checkpoints of the one that is chosen', async () => {
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(3))
  expect(screen.getByRole('radiogroup', { name: 'Routes' }).contains(summaries()[2])).toBe(true)
  expect(selected()).toEqual([1])
  expect(headings()).toEqual(['No safe route for this departure time', 'Routes', 'Checkpoints on Route 1'])
  expect(arrivals()).toEqual(arrivalsInReply(0))

  fireEvent.click(screen.getByText('26 h total'))

  expect(selected()).toEqual([2])
  expect(headings()).toEqual(['No safe route for this departure time', 'Routes', 'Checkpoints on Route 2'])
  expect(arrivals()).toEqual(arrivalsInReply(1))
})

test('recommends nothing until the weather is there, and then selects the best route', async () => {
  let sendWeather: (reply: unknown) => void = () => {}
  weatherReplies = [new Promise((resolve) => (sendWeather = resolve))]
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(3))
  expect(headings()).toEqual(['Routes', 'Checkpoints on Route 1'])
  expect(selected()).toEqual([1])
  expect(screen.queryByText(/recommended/i)).toBeNull()

  sendWeather(madeUpRecommendedReply())
  await wait(100)

  expect(headings()).toEqual(['Route 2 is recommended', 'Routes', 'Checkpoints on Route 2'])
  // The first in the list now.
  expect(selected()).toEqual([1])

  click('Plan')
  await wait(100)
  expect(screen.queryByText(/recommended/i)).toBeNull()
})

test('shows the first routes while it looks for another, and keeps the choice', async () => {
  await planTrip()
  await sent[0].answer({ ...madeUpRoutesReply(2), extra_time_texts: { 'route-1': 'Early text' } })
  screen.getByText('Looking for another route')
  expect(summaries()).toHaveLength(2)
  screen.getByText('Early text')
  fireEvent.click(summaries()[1])

  await sent[1].answer(madeUpBackupsReply(2, 3))

  expect(summaries()).toHaveLength(3)
  expect(selected()).toEqual([2])
  expect(screen.queryByText('Early text')).toBeNull()
  screen.getByText('Fastest route')
  screen.getByText('1.5 hours longer than the fastest')
})

test('says once why there are fewer than 3 routes', async () => {
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(1))
  await sent[1].answer(madeUpBackupsReply(1, 1))

  expect(screen.getAllByText(/^Only 1 distinct route found\./)).toHaveLength(1)
  expect(summaries()).toHaveLength(1)
})

test('clears the lists on a new search, and selects its first route', async () => {
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(3))
  fireEvent.click(summaries()[1])

  click('Plan')
  await wait(100)
  expect(summaries()).toEqual([])
  expect(screen.queryByRole('list')).toBeNull()

  await sent[1].answer(madeUpRoutesReply(3))
  expect(selected()).toEqual([1])
})

test('shows the routes but no levels while the weather waits, then counts down and finishes', async () => {
  weatherReplies = [{ status: 'waiting', wait_seconds: 40, was_refused: false }]
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(3))

  screen.getByText('Checking the weather')
  screen.getByText(/^Getting the rest of the weather in (39|40) seconds$/, {
    ignore: ':not([aria-hidden])',
  })
  expect(summaries()).toHaveLength(3)
  // The legend's words are there too, but hidden until the levels are.
  const levels = screen.getAllByText(/Low|Moderate|High|Severe|No Travel|Unknown/)
  expect(levels.filter((word) => getComputedStyle(word).visibility !== 'hidden')).toEqual([])
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Planning…' }).disabled).toBe(true)
  screen.getByRole('button', { name: 'Cancel' })

  await wait(40_000)

  expect(screen.queryByText('Checking the weather')).toBeNull()
  expect(screen.queryByText(/^Getting the rest/)).toBeNull()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Plan' }).disabled).toBe(false)
})

test('keeps the routes when the weather is busy, and Retry asks only for the weather', async () => {
  const busy = { status: 'busy', message: 'The weather service is busy', retry_text: null }
  weatherReplies = [busy]
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(2))
  await sent[1].answer({ message: "Couldn't get routes" }, 502)
  expect(screen.getByRole('alert').textContent).toContain('The weather service is busy')
  expect(summaries()).toHaveLength(2)

  click('Retry')
  await wait(100)

  expect(screen.queryByRole('alert')).toBeNull()
  expect(summaries()).toHaveLength(2)
  expect(sent).toHaveLength(2)
})

test('moving the slider or pressing a button draws nothing else again, and sends nothing', async () => {
  weatherReplies = [madeUpRecommendedReply()]
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(3))
  const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Forecast time' })
  expect(slider.disabled).toBe(false)
  const fetched = vi.spyOn(globalThis, 'fetch')
  vi.mocked(useTripSearch).mockClear()
  const changed: Node[] = []
  const watcher = new MutationObserver((changes) => changed.push(...changes.map(({ target }) => target)))
  watcher.observe(document.body, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true,
  })

  for (const key of ['ArrowRight', 'ArrowRight', 'End']) fireEvent.keyDown(slider, { key })
  await wait(100)

  screen.getByText('48 h after departure', { ignore: 'li *' })
  const sliderArea = slider.closest('.MuiSlider-root')!.parentElement!
  expect(changed.length).toBeGreaterThan(0)
  expect(changed.filter((node) => !sliderArea.contains(node))).toEqual([])

  changed.length = 0
  for (const name of ['Wind', 'Rain', 'Snow']) click(name)
  await wait(100)

  const buttons = screen.getByRole('group', { name: 'Heatmap shows' })
  expect(changed.length).toBeGreaterThan(0)
  expect(changed.filter((node) => !buttons.contains(node))).toEqual([])
  expect(useTripSearch).not.toHaveBeenCalled()
  expect(fetched).not.toHaveBeenCalled()
  watcher.disconnect()
})

test('the slider goes back to the departure after Cancel', async () => {
  const slider = () => screen.getByRole<HTMLInputElement>('slider', { name: 'Forecast time' })
  await planTrip()
  await sent[0].answer(madeUpRoutesReply(3))
  fireEvent.keyDown(slider(), { key: 'End' })
  expect(slider().value).toBe('48')

  click('Plan')
  await wait(100)
  click('Cancel')
  await wait(100)
  expect(screen.queryByRole('slider')).toBeNull()
  click('Plan')
  await wait(100)
  await sent[2].answer(madeUpRoutesReply(3))

  expect(slider().value).toBe('0')
})
