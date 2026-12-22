import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FloorZoneKind, TableStatus, type FloorPlanTable, type FloorZone } from '../../../types';

interface Canvas {
  inset?: unknown;
  editable: boolean;
  width: number;
  onSelect: (s: { kind: string; id: string } | null) => void;
}
const canvas = vi.fn();
vi.mock('./FloorCanvas', () => ({
  default: (p: Canvas) => {
    canvas(p);
    return null;
  },
}));

import LivePlan2D, { type Inset } from './LivePlan2D';

const table = { id: 't1', number: '1', capacity: 2, status: TableStatus.AVAILABLE } as FloorPlanTable;
const zone = (canvasWidth: number, canvasHeight: number): FloorZone => ({
  id: 'z', name: 'Salon', sortOrder: 0, kind: FloorZoneKind.INDOOR, canvasWidth, canvasHeight, gridSize: 20,
  backgroundOpacity: 1, unitsPerMeter: 100, level: 0, wallHeight: 3, elements: [], tables: [table],
});
const beside: Inset = { top: 10, right: 120, bottom: 80, left: 300 };
const below: Inset = { top: 220, right: 120, bottom: 80, left: 0 };
const last = () => canvas.mock.lastCall![0] as Canvas;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('ResizeObserver', class {
    constructor(private tell: (e: unknown[]) => void) {}
    observe() {
      this.tell([{ contentRect: { width: 1000, height: 700 } }]);
    }
    disconnect() {}
  });
});

describe('LivePlan2D', () => {
  it('puts the plan where it can be drawn largest', () => {
    // A tall room goes beside the panels, a long one below them.
    const { rerender } = render(<LivePlan2D zone={zone(800, 1200)} insets={[beside, below]} />);
    expect(last().inset).toEqual(beside);
    rerender(<LivePlan2D zone={zone(2400, 800)} insets={[beside, below]} />);
    expect(last().inset).toEqual(below);
  });

  it('is there to look at: a tap picks a table, nothing can be moved', () => {
    const pick = vi.fn();
    render(<LivePlan2D zone={zone(1000, 800)} onTableClick={pick} />);
    expect(last()).toMatchObject({ editable: false, width: 1000, inset: undefined });
    act(() => last().onSelect({ kind: 'table', id: 't1' }));
    expect(pick).toHaveBeenCalledWith(table);
    act(() => last().onSelect(null));
    act(() => last().onSelect({ kind: 'element', id: 't1' }));
    expect(pick).toHaveBeenCalledTimes(1);
  });
});
