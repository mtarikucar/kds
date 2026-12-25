import { describe, expect, it } from 'vitest';
import { emptyDetails, findProblems } from './DetailsForm';

const guest = { ...emptyDetails, customerName: 'Ayşe' };

describe('findProblems', () => {
  it('needs a name and one way to reach the guest', () => {
    expect(findProblems(emptyDetails, false)).toEqual(['name', 'contact']);
    expect(findProblems({ ...guest, customerEmail: 'a@b.co' }, false)).toEqual([]);
    expect(findProblems({ ...guest, customerPhone: '+905321112233' }, true)).toEqual([]);
  });

  it('tells a half-typed phone from a missing one', () => {
    expect(findProblems({ ...guest, customerEmail: 'a@b.co' }, true)).toEqual(['phone']);
  });

  it('refuses a broken email', () => {
    expect(findProblems({ ...guest, customerPhone: '+905321112233', customerEmail: 'a@b' }, true)).toEqual(['email']);
  });
});
