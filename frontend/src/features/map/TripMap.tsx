import {
  AJAXError,
  GPUInitializationError,
  LngLatBounds,
  Map as MapLibreMap,
  setWorkerUrl,
  type ErrorEvent,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useEffectEvent, useRef } from 'react'
import { PLAIN_STYLE } from './mapBackground'
import { buildMapStyle, isOurSource, type TripOnMap } from './mapLayers'
import { nearestRoute } from './nearestRoute'

setWorkerUrl(workerUrl)

const PADDING_PX = 32
const GRAPHICS_WAIT_MS = 5_000

export type TripMapProps = TripOnMap & {
  background: StyleSpecification
  // The map has taken its first style, so the routes show.
  onDrawn: () => void
  onSelectRoute: (routeId: string) => void
  onBackgroundRefused: () => void
  // Part of the background, such as a tile, didn't load.
  onBackgroundError: () => void
  // The map can't draw at all.
  onMapError: (error: Error) => void
}

export default function TripMap({
  background,
  onDrawn,
  onSelectRoute,
  onBackgroundRefused,
  onBackgroundError,
  onMapError,
  ...trip
}: TripMapProps) {
  const { routes, selectedRouteId, intervalMiles, spacingDegrees } = trip
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap>(null)

  const handleFirstStyle = useEffectEvent(onDrawn)

  const handleClick = useEffectEvent(({ point, target }: MapMouseEvent) => {
    const route = nearestRoute(routes, selectedRouteId, point, (place) => target.project(place))
    if (route) onSelectRoute(route.id)
  })

  const handleError = useEffectEvent((event: ErrorEvent & { sourceId?: string }) => {
    const { error, sourceId } = event
    // Our own sources hold their data, so anything that has to be fetched is the background's.
    const isBackground = sourceId ? !isOurSource(sourceId) : error instanceof AJAXError
    if (isBackground) return onBackgroundError()
    // MapLibre has no type for the worker's error. Without its worker it draws no lines.
    const isWorker = error.message.startsWith('Worker failed to load')
    if (isWorker || error instanceof GPUInitializationError) return onMapError(error as Error)
    console.error(error)
  })

  const handleLostGraphics = useEffectEvent(() =>
    onMapError(new Error("The browser didn't give the graphics back")),
  )

  // Whether the driver has moved the map since the routes were last fitted.
  const isDriversViewRef = useRef(false)
  const fitRoutes = useEffectEvent((map: MapLibreMap) => {
    const bounds = new LngLatBounds()
    for (const { checkpoints } of routes) {
      for (const { line } of checkpoints) line.forEach((place) => bounds.extend(place))
    }
    map.fitBounds(bounds, { padding: PADDING_PX, animate: false })
    isDriversViewRef.current = false
  })

  // Without WebGL2 this throws, and MapErrorBoundary catches it.
  useEffect(() => {
    const map = new MapLibreMap({
      container: containerRef.current!,
      // Always open. The compact one hides OpenStreetMap's credit once the map is moved.
      attributionControl: { compact: false },
      // On a phone, one finger scrolls the page and two move the map. Not with a mouse, which would
      // then have to hold Cmd or Ctrl to zoom with the wheel.
      cooperativeGestures: window.matchMedia('(pointer: coarse)').matches,
      locale: { 'Map.Title': 'Map of the routes' },
    })
    mapRef.current = map
    map.once('style.load', () => handleFirstStyle())
    map.on('click', (event) => handleClick(event))
    map.on('error', (event) => handleError(event))

    // A new size, such as a turned phone's, fits the routes again, but never takes away the
    // driver's own view. Only a move the driver makes has an originalEvent. Not 'movestart', which
    // doesn't come again when a fit interrupts a drag.
    const keepView = () => {
      isDriversViewRef.current = true
    }
    map.on('move', ({ originalEvent }) => {
      if (originalEvent) keepView()
    })
    // The first turn of the wheel moves the map without one. A sideways turn moves nothing.
    map.on('wheel', ({ originalEvent }) => {
      if (originalEvent.deltaY) keepView()
    })
    map.on('resize', () => {
      if (!isDriversViewRef.current) fitRoutes(map)
    })

    // MapLibre draws again if the browser gives the graphics back. A hidden page can wait long
    // for that, so only time on screen counts.
    let areGraphicsLost = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const waitForGraphics = () => {
      clearTimeout(timer)
      if (areGraphicsLost && !document.hidden) timer = setTimeout(handleLostGraphics, GRAPHICS_WAIT_MS)
    }
    map.on('webglcontextlost', () => {
      areGraphicsLost = true
      waitForGraphics()
    })
    map.on('webglcontextrestored', () => {
      areGraphicsLost = false
      waitForGraphics()
    })
    document.addEventListener('visibilitychange', waitForGraphics)

    return () => {
      document.removeEventListener('visibilitychange', waitForGraphics)
      clearTimeout(timer)
      mapRef.current = null
      map.remove()
    }
  }, [])

  const drawTrip = useEffectEvent((map: MapLibreMap) => {
    // MapLibre refuses a style with a mistake while it is being set, and keeps the old one.
    let isRefused = false
    const refuse = () => {
      isRefused = true
    }
    const isTripOnMap = () => Boolean(map.getSource('route-lines'))
    const wasTripOnMap = isTripOnMap()
    map.on('error', refuse)
    map.setStyle(buildMapStyle(background, trip))
    map.off('error', refuse)
    // Other mistakes stop it halfway. It then starts again from nothing in the next frame, and says
    // nothing if that fails too. So put the plain background on before that.
    if (wasTripOnMap && !isTripOnMap()) {
      isRefused = true
      map.setStyle(buildMapStyle(PLAIN_STYLE, trip), { diff: false })
    }
    if (isRefused) onBackgroundRefused()
  })

  // MapLibre works out what changed, so one call covers every change.
  useEffect(() => {
    drawTrip(mapRef.current!)
  }, [background, routes, selectedRouteId, intervalMiles, spacingDegrees])

  // A new trip and added routes are always fitted. The last route changes only then.
  const lastRoute = routes.at(-1)
  useEffect(() => {
    fitRoutes(mapRef.current!)
  }, [lastRoute])

  return <div ref={containerRef} style={{ height: '100%' }} />
}
