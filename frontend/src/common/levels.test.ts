import { LEVELS } from './levels'

test('are the words and colours in Q30', () => {
  expect(LEVELS).toEqual({
    unknown: { word: 'Unknown', color: '#74787d' },
    low: { word: 'Low', color: '#75bf87' },
    moderate: { word: 'Moderate', color: '#fbcc33' },
    high: { word: 'High', color: '#f78902' },
    severe: { word: 'Severe', color: '#c01a1e' },
    no_travel: { word: 'No Travel', color: '#4f214c' },
  })
})
