import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mutate = vi.hoisted(() => vi.fn());
vi.mock('../../features/superadmin/api/superAdminApi', () => ({
  useUpdateFounderSign: () => ({ mutate, isPending: false }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

import FounderSignCard from './FounderSignCard';

const input = () => screen.getByRole('textbox');
const save = () => screen.getByRole('button');

describe('founder sign card', () => {
  beforeEach(() => mutate.mockClear());

  it('puts a name up only once the business has agreed', () => {
    render(<FounderSignCard tenantId="t1" sign="" name="Acme" />);
    fireEvent.change(input(), { target: { value: ' Acme Kahve ' } });
    expect(save()).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(save());
    expect(mutate).toHaveBeenCalledWith({ id: 't1', name: 'Acme Kahve' }, expect.anything());
  });

  it('takes the name down when it is emptied', () => {
    render(<FounderSignCard tenantId="t1" sign="Acme" name="Acme" />);
    fireEvent.change(input(), { target: { value: '' } });
    fireEvent.click(save());
    expect(mutate).toHaveBeenCalledWith({ id: 't1', name: '' }, expect.anything());
  });
});
