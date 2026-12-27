export type Level = 'unknown' | 'low' | 'moderate' | 'high' | 'severe' | 'no_travel'

// The same on the route line, the heatmap and the lists. The colours stay apart for
// colour-blind drivers, but always show the word too.
export const LEVELS: Record<Level, { word: string; color: string }> = {
  unknown: { word: 'Unknown', color: '#74787d' },
  low: { word: 'Low', color: '#75bf87' },
  moderate: { word: 'Moderate', color: '#fbcc33' },
  high: { word: 'High', color: '#f78902' },
  severe: { word: 'Severe', color: '#c01a1e' },
  no_travel: { word: 'No Travel', color: '#4f214c' },
}

// The server's digits, 0 to 5.
export const LEVEL_OF_DIGIT: Level[] = ['unknown', 'low', 'moderate', 'high', 'severe', 'no_travel']

// Around every route line on the map, and around the selected route's summary.
export const ROUTE_OUTLINE_COLOR = '#1f2933'
