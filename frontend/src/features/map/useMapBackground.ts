import { useEffect, useState } from 'react'
import { getMapBackground, PLAIN_STYLE } from './mapBackground'

const LOADING = { step: 'loading' as 'loading' | 'ready' | 'failed', style: PLAIN_STYLE }

// Asks for the map's background once there is a trip to draw on it.
export function useMapBackground(hasTrip: boolean) {
  const [background, setBackground] = useState(LOADING)
  const isNeeded = hasTrip && background.step === 'loading'

  useEffect(() => {
    if (!isNeeded) return
    let isWanted = true
    void getMapBackground().then(({ style, hasFailed }) => {
      if (isWanted) setBackground({ step: hasFailed ? 'failed' : 'ready', style })
    })
    return () => {
      isWanted = false
    }
  }, [isNeeded])

  return {
    ...background,
    // The map can't use it.
    refuse: () => setBackground({ step: 'failed', style: PLAIN_STYLE }),
    // Part of it didn't load. The rest stays.
    reportError: () =>
      setBackground((latest) => (latest.step === 'ready' ? { ...latest, step: 'failed' } : latest)),
    // The plain one first, as MapLibre doesn't ask again for tiles it already has a list of.
    retry: () => setBackground(LOADING),
  }
}
