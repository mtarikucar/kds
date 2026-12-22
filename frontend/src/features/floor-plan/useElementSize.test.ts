import { describe, expect, it } from 'vitest';
import { freeCorners } from './useElementSize';

describe('freeCorners', () => {
  const card = { across: 380, down: 135 };
  const calls = { across: 260, down: 290 };

  it('steps down along the panels: beside all, under the first and beside the rest, under all', () => {
    expect(freeCorners([card, calls], 20)).toEqual([
      { top: 0, left: 400 },
      { top: 155, left: 280 },
      { top: 310, left: 0 },
    ]);
  });

  it('never goes over a wide panel further down', () => {
    expect(freeCorners([calls, card], 20)[0].left).toBe(400);
    expect(freeCorners([{ across: 100, down: 50 }, card, calls], 20)[1]).toEqual({ top: 70, left: 400 });
  });

  it('has the whole picture when there is nothing in the way', () => {
    expect(freeCorners([], 20)).toEqual([{ top: 0, left: 0 }]);
  });
});
