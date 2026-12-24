import { describe, expect, it } from 'vitest';
import { FloorElementType, type FloorPlan } from '../../types';
import { findSpot } from './useLiveSpot';

const plan = (...zones: { elements?: FloorElementType[]; tables?: string[] }[]) =>
  ({
    zones: zones.map((z, i) => ({
      id: `z${i}`,
      elements: (z.elements ?? []).map((type) => ({ id: `z${i}-${type}`, type })),
      tables: (z.tables ?? []).map((id) => ({ id })),
    })),
    unplacedTables: [],
  }) as unknown as FloorPlan;

describe('findSpot', () => {
  it('finds a kitchen in whatever area it is, before a bar', () => {
    const found = findSpot(plan({ elements: [FloorElementType.BAR] }, { elements: [FloorElementType.KITCHEN] }), 'kitchen');
    expect(found).toMatchObject({ id: `z1-${FloorElementType.KITCHEN}`, zone: { id: 'z1' } });
  });

  it('makes do with the kitchen where there is no bar', () => {
    expect(findSpot(plan({ elements: [FloorElementType.KITCHEN] }), 'bar')?.id).toBe(`z0-${FloorElementType.KITCHEN}`);
  });

  it('finds a table, and nothing where there is nothing', () => {
    expect(findSpot(plan({}, { tables: ['t'] }), { tableId: 't' })).toMatchObject({ id: 't', zone: { id: 'z1' } });
    expect(findSpot(plan({ tables: ['t'] }), { tableId: 'x' })).toBeNull();
    expect(findSpot(plan({}), 'kitchen')).toBeNull();
  });
});
