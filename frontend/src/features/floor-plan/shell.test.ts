import { describe, expect, it } from 'vitest';
import { FloorElementType, FloorZoneKind, type FloorElement, type FloorZone } from '../../types';
import { withShell } from './shell';
import { buildWalls } from './venue3d/building';

const zone = (p: Partial<FloorZone> = {}): FloorZone => ({
  id: 'z', name: 'Salon', sortOrder: 0, kind: FloorZoneKind.INDOOR, canvasWidth: 1200, canvasHeight: 800, gridSize: 20,
  backgroundOpacity: 1, unitsPerMeter: 100, level: 0, wallHeight: 3, elements: [], tables: [], ...p,
});
const plant: FloorElement = { id: 'p', zoneId: 'z', type: FloorElementType.PLANT, x: 100, y: 100, width: 60, height: 60, rotation: 0, zIndex: 0 };

describe('withShell', () => {
  it('closes a hall nobody drew walls in, with a door and windows', () => {
    const shown = withShell(zone({ elements: [plant] }));
    const walls = buildWalls(shown);
    expect(walls).toHaveLength(4);
    expect(walls.map((w) => Math.round(w.length)).sort((a, b) => a - b)).toEqual([8, 8, 12, 12]);
    expect(walls.flatMap((w) => w.doors).length).toBeGreaterThan(0);
    expect(walls.flatMap((w) => w.windows).length).toBeGreaterThan(0);
    expect(shown.elements).toContain(plant);
    expect(new Set(shown.elements.map((e) => e.id)).size).toBe(shown.elements.length);
  });

  it('keeps to the plan at any drawing scale', () => {
    const walls = buildWalls(withShell(zone({ canvasWidth: 480, canvasHeight: 320, unitsPerMeter: 40 })));
    expect(walls.map((w) => Math.round(w.length)).sort((a, b) => a - b)).toEqual([8, 8, 12, 12]);
  });

  it('leaves gardens and drawn plans as they are', () => {
    const garden = zone({ kind: FloorZoneKind.OUTDOOR });
    expect(withShell(garden)).toBe(garden);
    const drawn = zone({ elements: [{ ...plant, type: FloorElementType.WALL, width: 500, height: 15 }] });
    expect(withShell(drawn)).toBe(drawn);
  });
});
