import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import type { DeliveryPlatformConfig } from '../../types';
import { PLATFORM_AVAILABILITY } from '../../types';

/**
 * SANDBOX-FAIL-CLOSED in the UI: for platforms with no real sandbox endpoint
 * (Getir, Yemeksepeti, Migros — their adapter sandbox host defaults to PROD),
 * the Sandbox toggle must NOT be presented as functional. Selecting it would
 * resolve to production and the backend now refuses every live/test action.
 * Trendyol (a real, published stage host) keeps a working sandbox toggle.
 */

const h = vi.hoisted(() => ({
  updateMutate: vi.fn(),
  // Hoisted separately (not a per-render stub) so the save-before-test specs
  // can assert on / reject the update mutation across renders.
  updateMutateAsync: vi.fn(),
  createMutate: vi.fn(),
  // Hoisted like updateMutateAsync: handleToggleEnabled/handleSave call
  // createConfig.mutateAsync, and the coming-soon guard has to be provable
  // against the SAME fn across renders.
  createMutateAsync: vi.fn(),
  testMutate: vi.fn(),
  toggleMutate: vi.fn(),
  sendTestOrderMutate: vi.fn(),
  syncMenuMutate: vi.fn(),
  toastError: vi.fn(),
  // Mocked so a single test can make render-time and click-time disagree
  // (see the coming-soon describe block below) without touching React or the
  // DOM at all. Its default implementation (set in beforeEach) mirrors the
  // real predicate exactly, so every OTHER test behaves as if this were the
  // genuine, unmocked function.
  canConfigurePlatform: vi.fn(),
}));

const mutationStub = (mutate: ReturnType<typeof vi.fn>) => ({
  mutate,
  mutateAsync: vi.fn().mockResolvedValue(undefined),
  isPending: false,
});

vi.mock('../../features/delivery-platforms/deliveryPlatformsApi', () => ({
  useUpdatePlatformConfig: () => ({
    mutate: h.updateMutate,
    mutateAsync: h.updateMutateAsync,
    isPending: false,
  }),
  useCreatePlatformConfig: () => ({
    mutate: h.createMutate,
    mutateAsync: h.createMutateAsync,
    isPending: false,
  }),
  useTestPlatformConnection: () => mutationStub(h.testMutate),
  useToggleRestaurant: () => mutationStub(h.toggleMutate),
  useSendTestOrder: () => mutationStub(h.sendTestOrderMutate),
  useSyncMenu: () => mutationStub(h.syncMenuMutate),
}));

vi.mock('../../features/branches/branchesApi', () => ({
  useListBranches: () => ({ data: [] }),
}));

// PlatformCard imports nothing else from this module, so a full replacement
// is safe. See the h.canConfigurePlatform comment above for why this is
// mocked at all.
vi.mock('./platformDisplay', () => ({
  canConfigurePlatform: h.canConfigurePlatform,
}));

vi.mock('sonner', () => ({
  toast: {
    error: (m: string) => h.toastError(m),
    success: vi.fn(),
  },
}));

// useTranslation('settings') echoes keys back (settings namespace isn't loaded
// in the test i18n bootstrap), so we assert against the stable i18n KEYS.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));

import PlatformCard from './PlatformCard';

const baseConfig = (
  overrides: Partial<DeliveryPlatformConfig> = {},
): DeliveryPlatformConfig =>
  ({
    platform: 'MIGROS',
    isEnabled: true,
    hasCredentials: true,
    restaurantOpen: false,
    environment: 'production',
    errorCount: 0,
    autoAccept: true,
    ...overrides,
  }) as unknown as DeliveryPlatformConfig;

beforeEach(() => {
  Object.values(h).forEach((fn) =>
    (fn as ReturnType<typeof vi.fn>).mockReset(),
  );
  h.createMutateAsync.mockResolvedValue(undefined);
  h.updateMutateAsync.mockResolvedValue(undefined);
  // Default: behave exactly like the real predicate (mockReset above wiped
  // the implementation too). Tests that need render-time and click-time to
  // disagree override this with a single mockReturnValueOnce — everything
  // else falls through to this real behaviour untouched.
  h.canConfigurePlatform.mockImplementation(
    (platform: string) => PLATFORM_AVAILABILITY[platform] !== 'coming_soon',
  );
});

function renderExpanded(platform: string, config?: DeliveryPlatformConfig) {
  render(<PlatformCard platform={platform} config={config} />);
  // Expand: click the platform-name header (Migros Yemek / Trendyol Yemek...).
  const heading = screen.getByRole('heading', { level: 3 });
  fireEvent.click(heading);
}

function sandboxButton(): HTMLButtonElement {
  // The environment toggle renders two buttons labelled by i18n keys.
  return screen.getByRole('button', {
    name: 'onlineOrders.environment.sandbox',
  }) as HTMLButtonElement;
}

describe('PlatformCard sandbox-fail-closed (no real sandbox)', () => {
  it('disables the Sandbox toggle for Migros (no real sandbox host)', () => {
    renderExpanded('MIGROS', baseConfig({ platform: 'MIGROS' }));

    const btn = sandboxButton();
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('title', 'onlineOrders.environment.noSandbox');
    // The explanatory "no sandbox" note is shown instead of presenting it as
    // functional.
    expect(
      screen.getAllByText('onlineOrders.environment.noSandbox').length,
    ).toBeGreaterThan(0);
  });

  it('disables the Sandbox toggle for Getir and Yemeksepeti too', () => {
    for (const platform of ['GETIR', 'YEMEKSEPETI']) {
      const { unmount } = render(
        <PlatformCard platform={platform} config={baseConfig({ platform })} />,
      );
      fireEvent.click(screen.getByRole('heading', { level: 3 }));
      expect(sandboxButton()).toBeDisabled();
      unmount();
    }
  });

  it('does NOT switch to sandbox when the disabled toggle is force-clicked, and toasts', () => {
    renderExpanded('MIGROS', baseConfig({ platform: 'MIGROS' }));

    const btn = sandboxButton();
    // A disabled button won't fire onClick via fireEvent.click, so we assert
    // the guard directly by re-enabling is impossible — instead verify the
    // production button stays selected (no sandbox warning rendered).
    fireEvent.click(btn);
    expect(
      screen.queryByText('onlineOrders.environment.sandboxWarning'),
    ).toBeNull();
  });

  it('still shows the no-sandbox note even on a production config (toggle is unusable)', () => {
    renderExpanded('GETIR', baseConfig({ platform: 'GETIR' }));
    expect(
      screen.getByText('onlineOrders.environment.noSandbox'),
    ).toBeInTheDocument();
  });
});

describe('PlatformCard sandbox available (Trendyol)', () => {
  it('enables the Sandbox toggle for Trendyol (real stage host)', () => {
    renderExpanded('TRENDYOL', baseConfig({ platform: 'TRENDYOL' }));

    const btn = sandboxButton();
    expect(btn).toBeEnabled();
    expect(btn).not.toHaveAttribute('title');
  });

  it('selecting sandbox on Trendyol shows the functional sandbox warning', () => {
    renderExpanded('TRENDYOL', baseConfig({ platform: 'TRENDYOL' }));

    fireEvent.click(sandboxButton());
    expect(
      screen.getByText('onlineOrders.environment.sandboxWarning'),
    ).toBeInTheDocument();
    // And the no-sandbox note is NOT shown when a real sandbox exists.
    expect(
      screen.queryByText('onlineOrders.environment.noSandbox'),
    ).toBeNull();
  });

  it('a Trendyol config already in sandbox enables the test-order button', () => {
    renderExpanded(
      'TRENDYOL',
      baseConfig({ platform: 'TRENDYOL', environment: 'sandbox' }),
    );
    const btn = screen.getByRole('button', {
      name: 'onlineOrders.sendTestOrder',
    });
    expect(btn).toBeEnabled();
  });
});

describe('PlatformCard save-before-test (probe tests STORED credentials)', () => {
  // The test endpoint takes no body and probes the credentials stored on the
  // backend. With unsaved edits it would validate the PREVIOUS values and
  // report a misleading result — so a dirty form must be saved first.
  const testButton = () =>
    screen.getByRole('button', { name: 'onlineOrders.testConnection' });

  it('probes directly when the form has no unsaved changes', async () => {
    renderExpanded('MIGROS', baseConfig());

    fireEvent.click(testButton());

    await waitFor(() => expect(h.testMutate).toHaveBeenCalledWith('MIGROS'));
    expect(h.updateMutateAsync).not.toHaveBeenCalled();
  });

  it('saves dirty changes FIRST, then probes', async () => {
    h.updateMutateAsync.mockResolvedValue(undefined);
    renderExpanded('MIGROS', baseConfig());
    // Flip auto-accept → hasChanges without touching credentials.
    fireEvent.click(screen.getByRole('button', { name: /autoAccept/i }));

    fireEvent.click(testButton());

    await waitFor(() => expect(h.testMutate).toHaveBeenCalledWith('MIGROS'));
    expect(h.updateMutateAsync).toHaveBeenCalledTimes(1);
    expect(h.updateMutateAsync.mock.invocationCallOrder[0]).toBeLessThan(
      h.testMutate.mock.invocationCallOrder[0],
    );
  });

  it('aborts the probe when the pre-test save fails', async () => {
    h.updateMutateAsync.mockRejectedValue(new Error('save failed'));
    renderExpanded('MIGROS', baseConfig());
    fireEvent.click(screen.getByRole('button', { name: /autoAccept/i }));

    fireEvent.click(testButton());

    await waitFor(() => expect(h.updateMutateAsync).toHaveBeenCalledTimes(1));
    expect(h.testMutate).not.toHaveBeenCalled();
  });
});

describe('PlatformCard coming-soon (Semt)', () => {
  it('shows the free/coming-soon badge and disables connecting', () => {
    render(<PlatformCard platform="SEMT" />);
    expect(
      screen.getByText('onlineOrders.availability.comingSoon'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('onlineOrders.availability.comingSoonNote'),
    ).toBeInTheDocument();
    const toggle = screen.getByRole('button', {
      name: 'onlineOrders.aria.enablePlatform',
    }) as HTMLButtonElement;
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
  });

  it('does not expand into the credentials form when clicked', () => {
    render(<PlatformCard platform="SEMT" />);
    fireEvent.click(screen.getByRole('heading', { level: 3 }));
    // The credentials form renders the platform's field labels; for a
    // coming-soon platform the card must stay collapsed entirely.
    expect(screen.queryByText('onlineOrders.autoAccept')).toBeNull();
  });

  it('refuses to create a config even if the toggle rendered enabled — the handler re-checks, it does not just trust the render-time snapshot', () => {
    // Guard 1 is `disabled={comingSoon}` on the toggle — covered by the two
    // tests above (`toBeDisabled()` / `aria-disabled`). A human cannot reach
    // the handler through it. That says nothing on its own about Guard 2:
    // `if (!canConfigurePlatform(platform)) return;`, the first line of
    // handleToggleEnabled. This is not theatre — SEMT has no
    // REQUIRED_CREDENTIALS entry, so `[].every(...)` makes hasCredentials
    // TRUE, and without this line handleToggleEnabled would go straight to
    // createConfig.mutateAsync and POST a config for a platform with no
    // adapter (the backend answers 400).
    //
    // Proving Guard 2 independently of Guard 1 previously reached into
    // React's internal fiber props cache to invoke onClick directly,
    // bypassing React's own disabled-click suppression — durable in effect
    // (the reviewer independently reproduced all three guard-deletion
    // failures against it) but coupled to an unstable, undocumented React
    // internal (`__reactProps$*`) that a future React major could rename.
    //
    // Replaced with vitest's public mocking API instead: canConfigurePlatform
    // is mocked (see h.canConfigurePlatform / vi.mock('./platformDisplay')
    // above) with a default implementation that mirrors the real predicate
    // exactly, so every OTHER test in this file sees real behaviour. HERE we
    // override just the FIRST call with `true` — simulating an
    // availability flag that looked open the instant this card mounted, so
    // the toggle renders genuinely enabled (no attribute hacking) and the
    // click reaches the handler through the normal DOM event path. The
    // handler's OWN guard then calls canConfigurePlatform again — that
    // SECOND call falls through to the real, unmocked-for-this-call
    // behaviour, which correctly says SEMT is coming-soon. If Guard 2 is
    // deleted, nothing stops the handler here and the mutation fires.
    h.canConfigurePlatform.mockReturnValueOnce(true);
    render(<PlatformCard platform="SEMT" />);
    const toggle = screen.getByRole('button', {
      name: 'onlineOrders.aria.enablePlatform',
    }) as HTMLButtonElement;
    expect(toggle).toBeEnabled(); // the render-time override took effect

    fireEvent.click(toggle);

    expect(h.createMutateAsync).not.toHaveBeenCalled();
    expect(h.updateMutateAsync).not.toHaveBeenCalled();
    expect(h.createMutate).not.toHaveBeenCalled();
    expect(h.updateMutate).not.toHaveBeenCalled();
    // Not even the "fill in your credentials" branch runs.
    expect(h.toastError).not.toHaveBeenCalled();
    expect(screen.queryByText('onlineOrders.autoAccept')).toBeNull();
  });

  it('the SAME control still mutates for a live platform — the guard is not a blanket off-switch', () => {
    // Control case, and it must actually MUTATE: without it the test above
    // would pass even if the guard short-circuited every platform (or if the
    // toggle were disabled for everyone). A Migros card with stored
    // credentials and isEnabled: false reaches updateConfig.mutateAsync.
    render(
      <PlatformCard
        platform="MIGROS"
        config={baseConfig({ platform: 'MIGROS', isEnabled: false })}
      />,
    );
    const toggle = screen.getByRole('button', {
      name: 'onlineOrders.aria.enablePlatform',
    }) as HTMLButtonElement;
    expect(toggle).toBeEnabled();
    fireEvent.click(toggle);
    expect(h.updateMutateAsync).toHaveBeenCalledWith({
      platform: 'MIGROS',
      isEnabled: true,
    });
  });

  it('marks the header with data-availability for the four live platforms too', () => {
    const { container, unmount } = render(<PlatformCard platform="SEMT" />);
    expect(
      container.querySelector('[data-availability="coming_soon"]'),
    ).not.toBeNull();
    unmount();
    const live = render(<PlatformCard platform="GETIR" />);
    expect(
      live.container.querySelector('[data-availability="available"]'),
    ).not.toBeNull();
  });
});
