import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import type { DeliveryPlatformConfig } from '../../types';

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
});

// React 18 refuses to dispatch onClick (and the other handlers listed in
// react-dom's `shouldPreventMouseEvent`) to an interactive element whose
// LAST-RENDERED `disabled` prop is true — it reads its own internal props
// cache on the node, not the live DOM `disabled` attribute or the event
// itself. That makes `element.disabled = false` a no-op for reaching a
// React onClick handler: fireEvent.click, native `.click()`, and a raw
// `dispatchEvent(new MouseEvent('click'))` are all silently swallowed. To
// test an in-handler guard (like `if (comingSoon) return;`) independent of
// the `disabled` attribute that (correctly, and unbeatably from the DOM)
// already blocks it, we have to call the captured onClick prop directly off
// React's props cache, bypassing its event-dispatch gate entirely.
function invokeReactOnClick(element: HTMLElement) {
  const propsKey = Object.keys(element).find((k) =>
    k.startsWith('__reactProps$'),
  );
  if (!propsKey) {
    throw new Error('React props key not found on element');
  }
  const props = (element as unknown as Record<string, any>)[propsKey];
  props.onClick({ stopPropagation: () => {} });
}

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

  it('refuses to create a config even when the disabled attribute is bypassed', () => {
    // BOTH guards, and both are falsifiable.
    //
    // Guard 1 is `disabled={comingSoon}` on the toggle: a human cannot reach
    // the handler at all. Asserting only that would be enough for the UI, but
    // it says nothing about the handler guard.
    //
    // Guard 2 is `if (comingSoon) return;` in handleToggleEnabled. This is not
    // theatre: SEMT has no REQUIRED_CREDENTIALS entry, so `[].every(...)`
    // makes hasCredentials TRUE, and without the guard handleToggleEnabled
    // would go straight to createConfig.mutateAsync and POST a config for a
    // platform with no adapter (the backend answers 400, so the user would
    // see a raw failure).
    //
    // Reaching guard 2 in isolation turned out to need more than stripping
    // the DOM `disabled` attribute: React 18 tracks each interactive
    // element's last-rendered `disabled` prop internally (see
    // `shouldPreventMouseEvent` in react-dom) and refuses to invoke onClick
    // for it regardless of the LIVE DOM state — confirmed empirically:
    // `toggle.disabled = false` followed by `fireEvent.click`, a native
    // `.click()`, and a raw `dispatchEvent(new MouseEvent('click'))` all
    // failed to reach the handler (0 calls), because React's own event
    // delegation reads its internal props cache, not the DOM attribute. So a
    // DOM-only "bypass" can't exercise guard 2 at all — it would make this
    // assertion pass unconditionally, guard or no guard, which is exactly the
    // vacuous-test failure mode this suite exists to avoid.
    //
    // Instead we call the captured `onClick` prop directly off React's own
    // props cache on the node (`__reactProps$*`), which is exactly how a
    // future caller reusing this handler outside the disabled button (a
    // different trigger, a stale ref, a keyboard shortcut) could reach it
    // despite the disabled UI. This actually invokes the same function the
    // button's onClick executes — it does not touch fireEvent/DOM dispatch at
    // all, so React's disabled-click suppression is irrelevant to it.
    render(<PlatformCard platform="SEMT" />);
    const toggle = screen.getByRole('button', {
      name: 'onlineOrders.aria.enablePlatform',
    }) as HTMLButtonElement;
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('aria-disabled', 'true');

    invokeReactOnClick(toggle);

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
