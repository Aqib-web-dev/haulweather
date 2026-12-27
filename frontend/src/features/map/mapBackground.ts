import type { StyleSpecification } from 'maplibre-gl'

const STYLE_ADDRESS = 'https://tiles.openfreemap.org/styles/positron'
const TIME_LIMIT_MS = 10_000

export const PLAIN_COLOR = '#f2f3f0'

// The routes still show on this. It has no names, so it needs no fonts.
export const PLAIN_STYLE: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': PLAIN_COLOR } }],
}

export type MapBackground = { style: StyleSpecification; hasFailed: boolean }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

// Only what we rely on ourselves. MapLibre checks the rest.
function isStyle(reply: unknown): reply is StyleSpecification {
  return (
    isObject(reply) &&
    reply.version === 8 &&
    isObject(reply.sources) &&
    Array.isArray(reply.layers) &&
    reply.layers.every((layer) => isObject(layer) && typeof layer.type === 'string')
  )
}

// Never throws. A background that fails or takes too long becomes a plain one.
export async function getMapBackground(): Promise<MapBackground> {
  const request = new AbortController()
  const timer = setTimeout(() => request.abort(), TIME_LIMIT_MS)
  try {
    const reply = await fetch(STYLE_ADDRESS, { signal: request.signal })
    // Aborting stops this too, so the limit covers the whole reply.
    const style: unknown = reply.ok ? await reply.json() : undefined
    if (isStyle(style)) return { style, hasFailed: false }
  } catch {
    // No connection, not JSON or out of time.
  } finally {
    clearTimeout(timer)
  }
  return { style: PLAIN_STYLE, hasFailed: true }
}
