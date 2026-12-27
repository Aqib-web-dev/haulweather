import { act, fireEvent, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import { madeUpRoutesReply } from '../../api/madeUpReplies'
import { makeStore } from '../../app/store'
import { moveSlider } from '../trip/tripSlice'
import HeatmapSlider from './HeatmapSlider'

const { slider_steps: steps } = madeUpRoutesReply(3)

function openSlider({ isReady = true, hour = 0, texts = steps } = {}) {
  const store = makeStore()
  store.dispatch(moveSlider(hour))
  render(
    <Provider store={store}>
      <HeatmapSlider steps={texts} isReady={isReady} />
    </Provider>,
  )
  return { store, hourNow: () => store.getState().trip.sliderHour }
}
const slider = () => screen.getByRole<HTMLInputElement>('slider', { name: 'Forecast time' })

test.each([
  [0, 'Mon, Dec 28, 2:20 PM CST', '0 h after departure'],
  [1, 'Mon, Dec 28, 3:20 PM CST', '1 h after departure'],
  [5, 'Mon, Dec 28, 7:20 PM CST', '5 h after departure'],
  [24, 'Tue, Dec 29, 2:20 PM CST', '24 h after departure'],
  [48, 'Wed, Dec 30, 2:20 PM CST', '48 h after departure'],
])('says the day, time and hours after departure at hour %i', (hour, dayTime, afterDeparture) => {
  const { store } = openSlider()

  act(() => store.dispatch(moveSlider(hour)))

  screen.getByText(dayTime)
  screen.getByText(afterDeparture)
  screen.getByText(`Weather at ${steps[hour].time_text}`)
  screen.getByText('Risk when you arrive')
  expect(slider().value).toBe(String(hour))
  expect(slider().getAttribute('aria-valuetext')).toBe(`${dayTime}, ${afterDeparture}`)
})

// The clocks can change during a trip, and only the server knows when.
test("takes its times from the server's steps", () => {
  const texts = steps.map((_step, hour) => ({
    day_time_text: `day and time ${hour}`,
    time_text: `time ${hour}`,
  }))
  openSlider({ hour: 7, texts })
  screen.getByText('day and time 7')
  screen.getByText('Weather at time 7')
})

test('goes from 0 to 48 with the keyboard, an hour at a time', () => {
  const { hourNow } = openSlider()
  const press = (key: string) => {
    fireEvent.keyDown(slider(), { key })
    return hourNow()
  }
  expect([slider().min, slider().max, slider().step]).toEqual(['0', '48', '1'])
  expect(['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft'].map(press)).toEqual([
    1, 2, 1, 0, 0,
  ])
  expect(['End', 'ArrowRight', 'ArrowLeft', 'Home'].map(press)).toEqual([48, 48, 47, 0])
})

test('is off until the heatmap is ready, with its texts and labels already there', () => {
  openSlider({ isReady: false })
  expect(slider().disabled).toBe(true)
  screen.getByText('Mon, Dec 28, 2:20 PM CST')
  screen.getByText('0 h after departure')
  screen.getByText('Weather at 2:20 PM')
  screen.getByText('Risk when you arrive')
})

describe('with a pointer', () => {
  // 10 pixels for each hour, from 20 pixels in.
  const xAt = (hour: number) => 20 + hour * 10
  type Move = [type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel', hour: number, y?: number]

  // Gives the hour after each move.
  function point(pointerType: 'touch' | 'mouse', moves: Move[], hour = 0) {
    const { hourNow } = openSlider({ hour })
    const rail = slider().closest('.MuiSlider-root')!
    vi.spyOn(rail, 'getBoundingClientRect').mockReturnValue(new DOMRect(xAt(0), 0, 480, 44))
    return moves.map(([type, at, y = 0]) => {
      const buttons = type === 'pointerUp' ? 0 : 1
      fireEvent[type](rail, { pointerType, pointerId: 1, clientX: xAt(at), clientY: y, buttons })
      return hourNow()
    })
  }

  test('follows the mouse', () => {
    expect(
      point('mouse', [['pointerDown', 10], ['pointerMove', 12], ['pointerMove', 60], ['pointerUp', 60]]),
    ).toEqual([10, 12, 48, 48])
  })

  test('follows a finger that moves sideways, even if it then drifts', () => {
    expect(
      point('touch', [
        ['pointerDown', 3],
        ['pointerMove', 5, 8],
        ['pointerMove', 6, 90],
        ['pointerMove', -4, 90],
        ['pointerMove', 30.4, 90],
        ['pointerUp', 30.4, 90],
        ['pointerMove', 40],
      ]),
    ).toEqual([0, 5, 6, 0, 30, 30, 30])
  })

  test('goes where a finger taps, once it lifts', () => {
    expect(point('touch', [['pointerDown', 20], ['pointerUp', 20.3, 2]])).toEqual([0, 20])
  })

  test('keeps its hour when the finger scrolls the page', () => {
    const scroll: Move[] = [['pointerDown', 20], ['pointerMove', 20.5, 15]]
    expect(point('touch', [...scroll, ['pointerCancel', 20.5, 15], ['pointerMove', 40]], 7)).toEqual([
      7, 7, 7, 7,
    ])
  })

  // Such as at the end of the page.
  test('keeps its hour when there is nothing left to scroll', () => {
    expect(
      point('touch', [['pointerDown', 20], ['pointerMove', 21, 60], ['pointerUp', 21, 60]], 7),
    ).toEqual([7, 7, 7])
  })
})
