import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock('../../i18n/config', () => ({ default: { t: (k: string) => k, exists: () => false } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const { mutate, downloadCustomerData } = vi.hoisted(() => ({
  mutate: vi.fn(),
  downloadCustomerData: vi.fn(),
}));
vi.mock('./privacyApi', () => ({
  downloadCustomerData: (...a: unknown[]) => downloadCustomerData(...a),
  useAnonymizeCustomer: () => ({ mutate, isPending: false }),
}));
vi.mock('../../components/ui/Button', () => ({
  default: ({ children, isLoading, ...p }: any) => <button {...p}>{children}</button>,
}));

import CustomerPrivacyActions from './CustomerPrivacyActions';

beforeEach(() => vi.clearAllMocks());

describe('CustomerPrivacyActions', () => {
  it('downloads the guest data file', async () => {
    downloadCustomerData.mockResolvedValue(undefined);
    render(<CustomerPrivacyActions customerId="c1" name="Ayşe" />);
    fireEvent.click(screen.getByText('privacy.export'));
    await waitFor(() => expect(downloadCustomerData).toHaveBeenCalledWith('c1'));
  });

  it('erases only after confirmation', () => {
    const confirm = vi.spyOn(window, 'confirm');
    render(<CustomerPrivacyActions customerId="c1" name="Ayşe" />);
    confirm.mockReturnValueOnce(false);
    fireEvent.click(screen.getByText('privacy.anonymize'));
    expect(mutate).not.toHaveBeenCalled();
    confirm.mockReturnValueOnce(true);
    fireEvent.click(screen.getByText('privacy.anonymize'));
    expect(mutate).toHaveBeenCalledWith('c1', expect.anything());
  });
});
