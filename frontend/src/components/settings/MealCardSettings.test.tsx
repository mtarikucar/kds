import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
const save = vi.fn();
let country = 'TR';
const settings = { mealCards: ['MULTINET', 'SETCARD'] };
vi.mock('../../features/pos/posApi', () => ({
  useGetPosSettings: () => ({ data: settings }),
  useUpdatePosSettings: () => ({ mutateAsync: save, isPending: false }),
}));
vi.mock('../../hooks/useCountryProfile', () => ({
  useCountryProfile: () => ({ countryCode: country }),
}));

import MealCardSettings from './MealCardSettings';

beforeEach(() => {
  country = 'TR';
  save.mockReset().mockResolvedValue({});
});

describe('MealCardSettings', () => {
  it('shows the saved cards and saves the new choice in the fixed order', async () => {
    render(<MealCardSettings />);
    expect(screen.getByLabelText('Multinet')).toBeChecked();
    expect(screen.getByLabelText('MetropolCard')).not.toBeChecked();
    fireEvent.click(screen.getByLabelText('MetropolCard'));
    fireEvent.click(screen.getByLabelText('Edenred Ticket'));
    fireEvent.click(screen.getByLabelText('Multinet'));
    await act(async () => {
      fireEvent.click(screen.getByText('onlineOrder.save'));
    });
    expect(save).toHaveBeenCalledWith({ mealCards: ['EDENRED', 'SETCARD', 'METROPOL'] });
  });

  it('is not there outside Türkiye', () => {
    country = 'UZ';
    const { container } = render(<MealCardSettings />);
    expect(container).toBeEmptyDOMElement();
  });
});
