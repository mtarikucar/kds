import { describe, expect, it } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { cityStyle } from './cityStyle';

describe('cityStyle', () => {
  // MapLibre drops an invalid layer with nothing but a console line.
  it('is a style MapLibre accepts whole', () => {
    expect(validateStyleMin(cityStyle).map((e) => e.message)).toEqual([]);
  });
});
