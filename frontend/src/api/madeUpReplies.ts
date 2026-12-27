import type { Level } from '../common/levels'
import type { Trip } from '../features/trip/tripSlice'
import type {
  BackupsReply,
  Checkpoint,
  CheckpointWeather,
  Heatmap,
  HeatmapGrid,
  LongitudeLatitude,
  RoutesReply,
  RouteWeather,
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

  const truckPositions = Array.from({ length: 49 }, (_, hour) => {
    const seconds = hour * HOUR_SECONDS
    const driven = Math.max(Math.min(seconds, DRIVING_BEFORE_REST_SECONDS), seconds - REST_SECONDS)
    return placeAt(Math.min(driven / drivingSeconds, 1) * distanceMiles)
  })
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
    truck_positions: truckPositions,
    arrives_after_slider: false,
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

type MadeUpWeather = {
  levelAt: (route: number, checkpoint: number) => Level
  // For each route, the miles at each level from the worst to low, then unknown.
  routes: {
    average: string
    miles: [number, number, number, number, number, number]
    missing?: string
    ruledOut?: string
  }[]
}

const LEVELS_IN_ORDER: Level[] = ['no_travel', 'severe', 'high', 'moderate', 'low', 'unknown']

function routesWeather(
  routes: { id: string; checkpoints: unknown[] }[],
  { levelAt, routes: texts }: MadeUpWeather,
): RouteWeather[] {
  return routes.map(({ id, checkpoints }, route) => {
    const { average, miles, missing, ruledOut } = texts[route]
    return {
      id,
      average_text: average,
      short_average_text: average.replace(/^Average/, 'average'),
      miles_by_level: LEVELS_IN_ORDER.map((level, index) => ({
        level,
        miles_text: `${milesText(miles[index])} miles`,
      })),
      missing_text: missing ? `Weather missing for ${missing} miles` : null,
      ruled_out_text: ruledOut ? `Ruled out because ${ruledOut}` : null,
      checkpoints: checkpoints.map(
        (_checkpoint, index) =>
          LEVEL_WEATHER.find(({ level }) => level === levelAt(route, index))!,
      ),
    }
  })
}

// Such as "Route 1 was ruled out because ..." for each route.
const whyNone = (routes: unknown[], { routes: texts }: MadeUpWeather) => [
  ...texts
    .slice(0, routes.length)
    .map(({ ruledOut }, index) => `Route ${index + 1} was ruled out because ${ruledOut}`),
  'Try another departure time',
]

// The texts below are what the back end says for madeUpRoutesReply's routes with these levels.
const NONE_SAFE: MadeUpWeather = {
  levelAt: (route, checkpoint) => LEVEL_WEATHER[(route + checkpoint) % LEVEL_WEATHER.length].level,
  routes: [
    {
      average: 'Average risk 3.1 of 5, between High and Severe. 150 unknown miles counted as Severe',
      miles: [150, 150, 159, 184, 175, 150],
      missing: '150 of 968',
      ruledOut: 'it has 150 No Travel miles',
    },
    {
      average: 'Average risk 3.1 of 5, between High and Severe. 150 unknown miles counted as Severe',
      miles: [150, 166, 191, 175, 150, 150],
      missing: '150 of 983',
      ruledOut: 'it has 150 No Travel miles',
    },
    {
      average: 'Average risk 3.3 of 5, between High and Severe. 157 unknown miles counted as Severe',
      miles: [182, 200, 175, 150, 150, 157],
      missing: '157 of 1,014',
      ruledOut: 'it has 182 No Travel miles',
    },
  ],
}

const SECOND_IS_BEST: MadeUpWeather = {
  levelAt(route, checkpoint) {
    const others: Record<number, Level>[] = [
      { 5: 'severe', 6: 'severe', 7: 'severe' },
      { 5: 'unknown', 8: 'moderate', 9: 'moderate', 10: 'moderate' },
      { 9: 'no_travel', 10: 'high' },
    ]
    return others[route][checkpoint] ?? 'low'
  },
  routes: [
    {
      average: 'Average risk 1.5 of 5, between Low and Moderate',
      miles: [0, 150, 0, 0, 818, 0],
    },
    {
      average: 'Average risk 1.3 of 5, between Low and Moderate. 50 unknown miles counted as Severe',
      miles: [0, 0, 0, 150, 783, 50],
      missing: '50 of 983',
    },
    {
      average: 'Average risk 1.3 of 5, between Low and Moderate',
      miles: [50, 0, 50, 0, 914, 0],
      ruledOut: 'it has 50 No Travel miles',
    },
  ],
}

const ALL_MISSING: MadeUpWeather = {
  levelAt: () => 'unknown',
  routes: [968, 983, 1014].map((miles) => ({
    average: 'Not enough weather data',
    miles: [0, 0, 0, 0, 0, miles],
    missing: `${milesText(miles)} of ${milesText(miles)}`,
    ruledOut: `weather is missing for ${milesText(miles)} of its ${milesText(miles)} miles`,
  })),
}

// The finished weather for these routes. The levels take turns, and each route starts on another,
// so each has No Travel miles and none is recommended.
export function madeUpWeatherReply(routes: { id: string; checkpoints: unknown[] }[]): Weather {
  return {
    status: 'done',
    runs_past_forecast_note: null,
    route_order: routes.map(({ id }) => id),
    recommendation: {
      route_id: null,
      headline: 'No safe route for this departure time',
      reasons: whyNone(routes, NONE_SAFE),
      tag_checkpoint_index: null,
    },
    routes: routesWeather(routes, NONE_SAFE),
  }
}

// The finished heatmap for these places. The levels take turns from place to place and from hour to
// hour, and move on by one more each day, so that hours 0, 24 and 48 differ. No checkpoint of the
// first route starts with its level on arrival. The four buttons differ at every place and hour, so
// here Overall isn't the worst of the other three.
export function madeUpHeatmapReply(sent: {
  grid_points: unknown[]
  checkpoints: unknown[]
}): Heatmap {
  const digits = (first: number) =>
    Array.from({ length: 49 }, (_, hour) => (first + hour + Math.floor(hour / 24)) % 6).join(
      '',
    )
  const byButton = (places: unknown[], first: number) => {
    const startingAt = (level: number) => places.map((_place, index) => digits(index + level))
    return {
      overall: startingAt(first),
      wind: startingAt(first + 1),
      rain: startingAt(first + 2),
      snow: startingAt(first + 4),
    }
  }
  return {
    status: 'done',
    grid: byButton(sent.grid_points, 0),
    checkpoints: byButton(sent.checkpoints, 3),
  }
}

// The weather for all 3 made-up routes, with the second recommended and the third ruled out.
export function madeUpRecommendedReply(): Weather {
  return {
    status: 'done',
    runs_past_forecast_note: null,
    route_order: ['route-2', 'route-1', 'route-3'],
    recommendation: {
      route_id: 'route-2',
      headline: 'Route 2 is recommended',
      reasons: [
        '1 hour longer than the fastest route, avoids 150 Severe miles',
        'Weather is missing for 50 miles of this route',
      ],
      tag_checkpoint_index: 6,
    },
    routes: routesWeather(madeUpRoutes(3), SECOND_IS_BEST),
  }
}

// The weather for all 3 made-up routes, with every reading missing.
export function madeUpMissingReply(): Weather {
  const routes = madeUpRoutes(3)
  return {
    status: 'done',
    runs_past_forecast_note:
      "The forecast doesn't reach the end of this trip. Try leaving earlier.",
    route_order: routes.map(({ id }) => id),
    recommendation: {
      route_id: null,
      headline: 'No route can be recommended',
      reasons: whyNone(routes, ALL_MISSING),
      tag_checkpoint_index: null,
    },
    routes: routesWeather(routes, ALL_MISSING),
  }
}
