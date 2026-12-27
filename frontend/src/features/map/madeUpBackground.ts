import type { StyleSpecification } from 'maplibre-gl'

// A made-up background for tests only. The page never imports it. It is harder than OpenFreeMap's
// Positron on purpose: here some names come before the roads, and borders come after the road
// names. Positron has every name at the end, with its borders after the roads but before the names.
export const madeUpBackground: StyleSpecification = {
  version: 8,
  sources: { openmaptiles: { type: 'vector', url: 'https://tiles.example/planet' } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#f2f3f0' } },
    {
      id: 'water',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'water',
      paint: { 'fill-color': '#c2c8ca' },
    },
    {
      id: 'water_name',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'water_name',
      layout: { 'text-field': ['get', 'name'] },
    },
    {
      id: 'building',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'building',
      paint: { 'fill-color': '#eaeae5' },
    },
    {
      id: 'highway_casing',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      paint: { 'line-color': '#d5d5d5', 'line-width': 5 },
    },
    {
      id: 'highway_inner',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      paint: { 'line-color': '#ffffff', 'line-width': 3 },
    },
    {
      id: 'highway_name',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'transportation_name',
      layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'] },
    },
    {
      id: 'boundary_state',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'boundary',
      paint: { 'line-color': '#b3b3b3' },
    },
    {
      id: 'place_city',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      layout: { 'text-field': ['get', 'name'] },
    },
  ],
}
