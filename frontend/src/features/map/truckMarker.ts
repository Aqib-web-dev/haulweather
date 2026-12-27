import { Marker } from 'maplibre-gl'
import { ROUTE_OUTLINE_COLOR } from '../../common/levels'

const TRUCK_ICON = `
  <svg viewBox="0 0 24 15" width="24" height="15" fill="${ROUTE_OUTLINE_COLOR}" style="display: block">
    <path d="M0 1h14v10H0z M15 4h5l4 4v3h-9z" />
    <path d="M16.5 5.5h2.8l2 2h-4.8z" fill="#fff" />
    <g stroke="#fff"><circle cx="5" cy="12" r="2.5" /><circle cx="18.5" cy="12" r="2.5" /></g>
  </svg>`

// Centred on its place. It is just short enough not to cover the "Recommended" tag of a checkpoint
// there.
export function truckMarker(): Marker {
  const element = document.createElement('div')
  element.innerHTML = TRUCK_ICON
  // No other part of the page says that the map shows the truck.
  element.role = 'img'
  element.ariaLabel = 'Truck'
  Object.assign(element.style, {
    padding: '1px 3px',
    borderRadius: '6px',
    // A light edge around a dark one, so it stands out on every colour of the map.
    border: `2px solid ${ROUTE_OUTLINE_COLOR}`,
    boxShadow: '0 0 0 1.5px #fff',
    backgroundColor: '#fff',
    // Above the "Recommended" tag, which can be added later, and the map's credits, which are at 2.
    zIndex: '3',
    // Taps and drags go through to the map.
    pointerEvents: 'none',
  })
  return new Marker({ element })
}
