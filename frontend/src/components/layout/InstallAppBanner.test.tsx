import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));

import InstallAppBanner from './InstallAppBanner';

function setMedia(phone: boolean, standalone = false) {
  window.matchMedia = vi.fn((q: string) => ({
    matches: q.includes('standalone') ? standalone : phone,
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as any;
}

beforeEach(() => {
  localStorage.clear();
});

describe('InstallAppBanner', () => {
  it('stays hidden on a desktop screen', () => {
    setMedia(false);
    const { container } = render(<InstallAppBanner />);
    expect(container.firstChild).toBeNull();
  });

  it('stays hidden when already installed', () => {
    setMedia(true, true);
    const { container } = render(<InstallAppBanner />);
    expect(container.firstChild).toBeNull();
  });

  it('offers the native install on Android and remembers a dismissal', async () => {
    setMedia(true);
    render(<InstallAppBanner />);
    const prompt = vi.fn().mockResolvedValue(undefined);
    const ev = Object.assign(new Event('beforeinstallprompt'), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'dismissed' }),
    });
    act(() => {
      window.dispatchEvent(ev);
    });
    await act(async () => {
      fireEvent.click(screen.getByText('installApp.install'));
    });
    expect(prompt).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('installApp.close'));
    expect(localStorage.getItem('installAppBannerDismissed')).toBe('1');
    expect(screen.queryByText('installApp.android')).toBeNull();
  });
});
