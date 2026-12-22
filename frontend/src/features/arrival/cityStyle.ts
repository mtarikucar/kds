import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl';

/**
 * The real city around a venue, in late-afternoon light.
 *
 * Streets, water, parks and building outlines come from OpenStreetMap through
 * OpenFreeMap (free, no key, commercial use allowed, attribution required).
 * The view from high up is NASA's Blue Marble (public domain).
 */
/** Facade patterns keep their real size within one whole zoom level: this one. */
export const FACADE_ZOOM = 17;
export const FACADES = [
  { id: 'facade-cream', wall: '#eee3d0', glass: '#6f8494' },
  { id: 'facade-sand', wall: '#e2cfb4', glass: '#63747f' },
  { id: 'facade-rose', wall: '#dcc0ab', glass: '#5f6f7a' },
  { id: 'facade-white', wall: '#efece5', glass: '#7890a0' },
  { id: 'facade-stone', wall: '#d3c8b9', glass: '#5d6c76' },
  { id: 'facade-ochre', wall: '#e4cda0', glass: '#66767f' },
] as const;

const height: ExpressionSpecification = ['coalesce', ['get', 'render_height'], 6];
const base: ExpressionSpecification = ['coalesce', ['get', 'render_min_height'], 0];
/** 0..5, the same for a building in every frame. */
const mix: ExpressionSpecification = ['%', ['to-number', ['coalesce', ['id'], 0]], 6];
const solid: ExpressionSpecification = ['all', ['!=', ['get', 'hide_3d'], true], ['==', ['geometry-type'], 'Polygon']];

/** Road width: `metres` wide on the ground when close, a hairline from afar. */
const road = (metres: number, far: number): ExpressionSpecification => [
  'interpolate', ['exponential', 2], ['zoom'],
  8, far,
  13, Math.max(far, metres / 9),
  20, metres * 9,
];

const roads = (id: string, classes: string[], color: string, metres: number, far: number, minzoom: number): LayerSpecification => ({
    id,
    type: 'line',
    source: 'city',
    'source-layer': 'transportation',
    minzoom,
    filter: ['all', ['match', ['get', 'class'], classes, true, false], ['!=', ['get', 'brunnel'], 'tunnel']],
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': road(metres, far) },
});

export const cityStyle: StyleSpecification = {
  version: 8,
  sources: {
    city: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    earth: {
      type: 'raster',
      tiles: [
        'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg',
      ],
      tileSize: 256,
      maxzoom: 8,
    },
    venue: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    pin: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
  },
  light: { anchor: 'map', position: [1.4, 225, 42], color: '#ffe9cc', intensity: 0.5 },
  sky: {
    'sky-color': '#7fb0d6',
    'horizon-color': '#f6dfc3',
    'fog-color': '#ead9c6',
    'sky-horizon-blend': 0.7,
    'horizon-fog-blend': 0.6,
    'fog-ground-blend': 0.55,
  },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#d8d0bf' } },
    {
      id: 'green', type: 'fill', source: 'city', 'source-layer': 'landcover',
      filter: ['match', ['get', 'class'], ['wood', 'grass', 'wetland', 'farmland'], true, false],
      paint: {
        'fill-color': ['match', ['get', 'class'], 'wood', '#8ea274', 'farmland', '#cfc79b', '#a9b886'],
        'fill-antialias': false,
      },
    },
    {
      id: 'sand', type: 'fill', source: 'city', 'source-layer': 'landcover',
      filter: ['==', ['get', 'class'], 'sand'], paint: { 'fill-color': '#e8d9ae' },
    },
    {
      id: 'town', type: 'fill', source: 'city', 'source-layer': 'landuse',
      filter: ['match', ['get', 'class'], ['residential', 'commercial', 'retail', 'industrial', 'suburb', 'neighbourhood'], true, false],
      paint: { 'fill-color': '#cfc5b3', 'fill-opacity': 0.75 },
    },
    {
      id: 'pitch', type: 'fill', source: 'city', 'source-layer': 'landuse',
      filter: ['match', ['get', 'class'], ['pitch', 'stadium', 'cemetery', 'playground'], true, false],
      paint: { 'fill-color': '#9db27c' },
    },
    { id: 'park', type: 'fill', source: 'city', 'source-layer': 'park', paint: { 'fill-color': '#97ad78', 'fill-opacity': 0.8 } },
    { id: 'water', type: 'fill', source: 'city', 'source-layer': 'water', paint: { 'fill-color': '#4f87a3' } },
    {
      id: 'river', type: 'line', source: 'city', 'source-layer': 'waterway',
      paint: { 'line-color': '#4f87a3', 'line-width': road(5, 0.6) },
    },
    roads('kerb', ['primary', 'secondary', 'tertiary', 'minor', 'trunk'], '#c2b9a8', 13, 0.1, 14),
    roads('path', ['path', 'service', 'track'], '#ddd4c3', 3.5, 0.1, 14),
    roads('street', ['minor', 'tertiary'], '#8f8b86', 7, 0.3, 11),
    roads('avenue', ['secondary', 'primary'], '#86827e', 11, 0.7, 8),
    roads('highway', ['trunk', 'motorway'], '#7d7a78', 16, 1.1, 5),
    {
      id: 'lane', type: 'line', source: 'city', 'source-layer': 'transportation', minzoom: 15.5,
      filter: ['match', ['get', 'class'], ['secondary', 'primary', 'trunk', 'motorway', 'tertiary'], true, false],
      paint: { 'line-color': '#f3efe6', 'line-width': road(0.35, 0.1), 'line-dasharray': [14, 16] },
    },
    roads('rail', ['rail', 'transit'], '#8d7f74', 3, 0.3, 11),
    {
      id: 'earth', type: 'raster', source: 'earth', maxzoom: 10,
      paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 7, 1, 9.5, 0], 'raster-fade-duration': 150 },
    },
    {
      id: 'pin-glow', type: 'circle', source: 'pin',
      paint: {
        'circle-color': '#f97316', 'circle-opacity': 0.28, 'circle-blur': 0.6, 'circle-pitch-alignment': 'map',
        'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 12, 14, 18, 170],
      },
    },
    {
      // Long afternoon shadows, thrown a few metres over the street.
      id: 'shade', type: 'fill', source: 'city', 'source-layer': 'building', minzoom: 15, filter: solid,
      paint: {
        'fill-color': '#4a4238',
        'fill-opacity': 0.3,
        'fill-translate': ['interpolate', ['exponential', 2], ['zoom'], 15, ['literal', [2.4, -1.6]], 19, ['literal', [38, -26]]],
      },
    },
    {
      id: 'walls', type: 'fill-extrusion', source: 'city', 'source-layer': 'building', minzoom: 13, filter: solid,
      paint: {
        'fill-extrusion-color': ['coalesce', ['get', 'colour'], ['match', mix, 0, '#f1e6d3', 1, '#e7d3b8', 2, '#dfc7ad', 3, '#efe9df', 4, '#d9cbbb', '#e9d9c6']],
        'fill-extrusion-height': height,
        'fill-extrusion-base': base,
        'fill-extrusion-vertical-gradient': true,
      },
    },
    {
      // Windows, once the camera is low enough to see them.
      id: 'facades', type: 'fill-extrusion', source: 'city', 'source-layer': 'building', minzoom: FACADE_ZOOM, filter: solid,
      paint: {
        'fill-extrusion-pattern': ['match', mix, ...FACADES.flatMap((f, i) => (i ? [i, f.id] : [])), FACADES[0].id] as unknown as ExpressionSpecification,
        'fill-extrusion-height': height,
        'fill-extrusion-base': base,
        'fill-extrusion-vertical-gradient': true,
      },
    },
    {
      // Tiled roofs on the low houses, flat grey ones on the tall blocks.
      id: 'roofs', type: 'fill-extrusion', source: 'city', 'source-layer': 'building', minzoom: 14, filter: solid,
      paint: {
        'fill-extrusion-color': ['case', ['<', height, 19], ['match', mix, 0, '#a8694f', 1, '#b4785a', 2, '#99604b', 3, '#bd8a6b', 4, '#a3765f', '#aa6f56'], '#aaa59d'],
        'fill-extrusion-height': ['+', height, 0.7],
        'fill-extrusion-base': height,
      },
    },
    {
      id: 'venue', type: 'fill-extrusion', source: 'venue',
      paint: {
        'fill-extrusion-color': '#f97316',
        'fill-extrusion-height': ['+', ['get', 'height'], 0.6],
        'fill-extrusion-base': ['get', 'base'],
      },
    },
  ],
};
