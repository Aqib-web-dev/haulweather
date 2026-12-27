import type { Trip } from '../features/trip/tripSlice'
import type {
  BackupsReply,
  Checkpoint,
  CheckpointWeather,
  HeatmapGrid,
  LongitudeLatitude,
  RoutesReply,
  TruckRoute,
  Weather,
} from './tripApi'

// Made-up replies for tests only. Nothing here came from TomTom, and the page never imports it.

const HOUR_SECONDS = 3600
const DRIVING_BEFORE_REST_SECONDS = 11 * HOUR_SECONDS
const REST_SECONDS = 10 * HOUR_SECONDS
const DEPART_AT_MS = Date.UTC(2026, 11, 28, 20, 20)
const CENTRAL_TIME_MS = -6 * HOUR_SECONDS * 1000

export const madeUpTrip: Trip = {
  origin: { label: 'Dallas, TX', latitude: 32.77, longitude: -96.79, state_code: 'TX' },
  destination: { label: 'Chicago, IL', latitude: 41.88, longitude: -87.63, state_code: 'IL' },
  departure_local: '2026-12-28T14:20',
  load_lb: 42_000,
  interval_miles: 50,
}

const DALLAS: LongitudeLatitude = [-96.79, 32.77]
const CHICAGO: LongitudeLatitude = [-87.63, 41.88]

// Each takes over 11 hours, so each has one rest.
const ROADS: { distanceMiles: number; drivingHours: number; bends: LongitudeLatitude[] }[] = [
  { distanceMiles: 968.4, drivingHours: 15, bends: [[-95.99, 36.15], [-90.2, 38.63]] },
  { distanceMiles: 982.7, drivingHours: 16, bends: [[-92.29, 34.75], [-89.6, 37.3]] },
  { distanceMiles: 1014.2, drivingHours: 16.5, bends: [[-94.58, 39.1], [-90.58, 41.52]] },
]
const EXTRA_TIME_TEXTS = [
  'Fastest route',
  '1 hour longer than the fastest',
  '1.5 hours longer than the fastest',
]

const utcText = (milliseconds: number) =>
  new Date(milliseconds).toISOString().replace('.000Z', 'Z')

// Such as "2:20 PM".
function clockText(milliseconds: number): string {
  const local = new Date(milliseconds + CENTRAL_TIME_MS)
  const hour = local.getUTCHours()
  const minutes = String(local.getUTCMinutes()).padStart(2, '0')
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? 'AM' : 'PM'}`
}

// Such as ["Mon,", "28", "Dec"].
const dayParts = (milliseconds: number) =>
  new Date(milliseconds + CENTRAL_TIME_MS).toUTCString().split(' ')

// Such as "Mon, Dec 28, 2:20 PM CST".
function dayClockText(milliseconds: number): string {
  const [weekday, day, month] = dayParts(milliseconds)
  return `${weekday} ${month} ${Number(day)}, ${clockText(milliseconds)} CST`
}

const hoursText = (seconds: number) =>
  `${(seconds / HOUR_SECONDS).toFixed(1).replace('.0', '')} h`

const milesText = (miles: number) => Math.round(miles).toLocaleString('en-US')

const rounded = (degrees: number) => Number(degrees.toFixed(4))

function madeUpRoute(number: number): TruckRoute {
  const { distanceMiles, drivingHours, bends } = ROADS[number - 1]
  const drivingSeconds = drivingHours * HOUR_SECONDS
  const corners = [DALLAS, ...bends, CHICAGO]
  // The corners are treated as equally far apart, which is close enough for a test.
  const legMiles = distanceMiles / (corners.length - 1)

  function placeAt(mile: number): LongitudeLatitude {
    const leg = Math.min(Math.floor(mile / legMiles), corners.length - 2)
    const [start, end] = [corners[leg], corners[leg + 1]]
    const share = mile / legMiles - leg
    return [
      rounded(start[0] + (end[0] - start[0]) * share),
      rounded(start[1] + (end[1] - start[1]) * share),
    ]
  }

  const miles: number[] = []
  for (let mile = 0; mile < distanceMiles; mile += madeUpTrip.interval_miles) miles.push(mile)
  miles.push(distanceMiles)

  const checkpoints = miles.map((mile, index): Checkpoint => {
    const [longitude, latitude] = placeAt(mile)
    const driving = (mile / distanceMiles) * drivingSeconds
    const seconds = Math.round(
      driving + (driving > DRIVING_BEFORE_REST_SECONDS ? REST_SECONDS : 0),
    )
    const arriveAt = DEPART_AT_MS + seconds * 1000
    // Each covers the road from halfway to the one before to halfway to the next.
    const from = index === 0 ? 0 : (miles[index - 1] + mile) / 2
    const to = index === miles.length - 1 ? mile : (mile + miles[index + 1]) / 2
    const cornersBetween = corners.filter(
      (_corner, corner) => corner * legMiles > from && corner * legMiles < to,
    )
    return {
      mile,
      latitude,
      longitude,
      arrive_at: utcText(arriveAt),
      mile_text: `Mile ${milesText(mile)}`,
      arrival_text: `${dayParts(arriveAt)[0].slice(0, 3)} ${clockText(arriveAt)} CST, ${hoursText(seconds)} after departure`,
      line: [placeAt(from), ...cornersBetween, placeAt(to)],
    }
  })

  const restMile = (DRIVING_BEFORE_REST_SECONDS / drivingSeconds) * distanceMiles
  const [restLongitude, restLatitude] = placeAt(restMile)
  return {
    id: `route-${number}`,
    name: `Route ${number}`,
    distance_miles: distanceMiles,
    driving_seconds: drivingSeconds,
    rest_seconds: REST_SECONDS,
    distance_text: `${milesText(distanceMiles)} miles`,
    time_text: `${hoursText(drivingSeconds)} driving + ${hoursText(REST_SECONDS)} rest`,
    total_text: `${hoursText(drivingSeconds + REST_SECONDS)} total`,
    checkpoints,
    rests: [
      {
        mile: restMile,
        latitude: restLatitude,
        longitude: restLongitude,
        start_at: utcText(DEPART_AT_MS + DRIVING_BEFORE_REST_SECONDS * 1000),
      },
    ],
  }
}

const madeUpRoutes = (count: number) =>
  Array.from({ length: count }, (_, index) => madeUpRoute(index + 1))

const extraTimeTexts = (count: number) =>
  Object.fromEntries(
    EXTRA_TIME_TEXTS.slice(0, count).map((text, index) => [`route-${index + 1}`, text]),
  )

// Only the grid point nearest each checkpoint. A real reply has every one within 25 miles.
function heatmapGrid(routes: TruckRoute[]): HeatmapGrid {
  const nearest = routes
    .flatMap((route) => route.checkpoints)
    .map(({ longitude, latitude }) => `${Math.round(longitude * 5)} ${Math.round(latitude * 5)}`)
  const points = [...new Set(nearest)].map((columnRow): LongitudeLatitude => {
    const [column, row] = columnRow.split(' ').map(Number)
    return [column / 5, row / 5]
  })
  return {
    spacing_degrees: 0.2,
    is_approximate: false,
    points: points.sort((a, b) => a[1] - b[1] || a[0] - b[0]),
  }
}

// The reply to madeUpTrip. With fewer than 3 routes, it asks for backups.
export function madeUpRoutesReply(count: 1 | 2 | 3): RoutesReply {
  const routes = madeUpRoutes(count)
  return {
    depart_at: utcText(DEPART_AT_MS),
    search_hour: '2026-12-26T15:00:00Z',
    origin_time_zone: 'America/Chicago',
    needs_backups: count < 3,
    route_count_note: null,
    credit: '©TomTom',
    slider_steps: Array.from({ length: 49 }, (_, hour) => {
      const moment = DEPART_AT_MS + hour * HOUR_SECONDS * 1000
      return { day_time_text: dayClockText(moment), time_text: clockText(moment) }
    }),
    routes,
    extra_time_texts: extraTimeTexts(count),
    heatmap_grid: heatmapGrid(routes),
  }
}

// The reply that takes `keptCount` routes to `totalCount`. It holds only the new ones.
export function madeUpBackupsReply(keptCount: 1 | 2, totalCount: 1 | 2 | 3): BackupsReply {
  const routes = madeUpRoutes(totalCount)
  const found = `Only ${totalCount} distinct route${totalCount === 1 ? '' : 's'} found.`
  return {
    routes: routes.slice(keptCount),
    extra_time_texts: extraTimeTexts(totalCount),
    route_count_note:
      totalCount === 3
        ? null
        : `${found} Other truck routes were too similar, much longer or left the US.`,
    heatmap_grid: heatmapGrid(routes),
  }
}

// One of each level, as the back end words them for madeUpTrip's load.
const LEVEL_WEATHER: CheckpointWeather[] = [
  ['low', 'Low', '18 mph', '10.5 mph', '0.00 in/hr', '0.00 in/hr'],
  [
    'moderate',
    'Moderate: 28.4 mph gusts',
    '28.4 mph',
    '17 mph',
    '0.02 in/hr',
    '0.00 in/hr',
  ],
  ['high', 'High: 0.30 in/hr rain', '22 mph', '12 mph', '0.30 in/hr', '0.00 in/hr'],
  [
    'severe',
    'Severe: 40 mph gusts with a 42,000 lb load',
    '40 mph',
    '24 mph',
    '0.00 in/hr',
    '0.00 in/hr',
  ],
  [
    'no_travel',
    'No Travel: 3.20 in/hr snow',
    '30 mph',
    '19 mph',
    '0.00 in/hr',
    '3.20 in/hr',
  ],
  ['unknown', 'Unknown: no wind forecast', 'Missing', 'Missing', '0.00 in/hr', '0.00 in/hr'],
].map(([level, cause_text, gust_text, wind_text, rain_text, snow_text]) => ({
  level: level as CheckpointWeather['level'],
  cause_text,
  gust_text,
  wind_text,
  rain_text,
  snow_text,
}))

// The finished weather for these routes. The levels take turns, and each route starts on another.
export function madeUpWeatherReply(routes: { id: string; checkpoints: unknown[] }[]): Weather {
  return {
    status: 'done',
    runs_past_forecast_note: null,
    routes: routes.map(({ id, checkpoints }, route) => ({
      id,
      checkpoints: checkpoints.map(
        (_checkpoint, index) => LEVEL_WEATHER[(route + index) % LEVEL_WEATHER.length],
      ),
    })),
  }
}
