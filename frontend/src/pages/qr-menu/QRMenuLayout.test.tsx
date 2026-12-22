import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AxiosError } from 'axios';

// getApiErrorMessage only reads the body off genuine AxiosErrors
// (isAxiosError gate), so the rejection fixture is a real one carrying the
// server message rather than a bare { response } literal.
function axiosErrorWithMessage(message: string): AxiosError {
  const err = new AxiosError('Request failed');
  err.response = { data: { message } } as AxiosError['response'];
  return err;
}

/**
 * Specs for QRMenuLayout — the QR menu shell that fetches menu data and
 * drives the loading/error/loaded states plus the onMenuDataLoaded /
 * onSessionIdChange callbacks. We mock axios, framer-motion (pass-through
 * tags), and the heavy children so we can assert: the menu fetch URL is
 * tenant-scoped (and subdomain-scoped in subdomain mode), a successful
 * fetch invokes onMenuDataLoaded with the payload, and a failed fetch
 * renders the error state with the server message.
 */

const get = vi.fn();
const post = vi.fn();
// Keep the real AxiosError / isAxiosError named exports (getApiErrorMessage,
// reached via the error branch, gates on isAxiosError) while stubbing the
// default client's get/post.
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  return {
    ...actual,
    default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) },
  };
});

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() } }));

// Stable t + i18n identities — the fetch effect lists `t` in its deps, so a
// fresh function per render would retrigger the fetch in a loop and keep the
// component pinned in the loading state.
const stableT = (k: string, fb?: any) => (typeof fb === 'string' ? fb : k);
const stableI18n = { language: 'en' };
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: stableT, i18n: stableI18n }),
}));

vi.mock('framer-motion', () => ({
  motion: new Proxy({}, { get: (_t, tag: string) => ({ children, ...p }: any) => {
    const Tag = tag as any;
    const { initial, animate, exit, transition, variants, whileHover, whileTap, ...rest } = p;
    return <Tag {...rest}>{children}</Tag>;
  } }),
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

vi.mock('../../components/qr-menu/MenuDrawer', () => ({ default: () => null }));

vi.mock('../../utils/subdomain', () => ({ buildQRMenuUrl: () => '/url' }));
vi.mock('../../lib/utils', () => ({
  formatCurrency: (n: number) => `$${n}`,
  cn: (...parts: unknown[]) => parts.filter(Boolean).join(' '),
}));
// Avoid pulling in the real i18n bootstrap (LanguageDetector init) — we only
// need the RTL language list the layout reads.
vi.mock('../../i18n/config', () => ({ RTL_LANGUAGES: ['ar', 'he'], default: {} }));

const initializeSession = vi.fn();
const syncWithMenu = vi.fn();
let mockStoreSessionId: string | null = 'sess-1';
vi.mock('../../store/cartStore', () => ({
  useCartStore: (selector: any) => selector({
    sessionId: mockStoreSessionId,
    items: [],
    getTotal: () => 0,
    initializeSession,
    syncWithMenu,
  }),
}));

// Review C1: the layout bootstraps the SERVER session mint after binding the
// cart. The rail itself is unit-tested in customerSession.test.ts.
const ensureCustomerSession = vi.fn().mockResolvedValue('a'.repeat(64));
vi.mock('../../features/qr-menu/customerSession', () => ({
  ensureCustomerSession: (...a: unknown[]) => ensureCustomerSession(...a),
  retryWith401Remint: async (fn: (sid: string) => Promise<unknown>, sid: string) => fn(sid),
}));

let mockParams: Record<string, string | null> = {};
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<any>('react-router-dom');
  return {
    ...actual,
    useParams: () => ({ tenantId: 't-1' }),
    useSearchParams: () => [{ get: (k: string) => mockParams[k] ?? null }],
    useNavigate: () => vi.fn(),
  };
});

import { toast } from 'sonner';
import QRMenuLayout from './QRMenuLayout';
import { clearMenuCache } from '../../features/qr-menu/menuData';

function renderLayout(props: any = {}) {
  return render(
    <MemoryRouter>
      <QRMenuLayout currentPage="menu" {...props}>
        <div data-testid="child" />
      </QRMenuLayout>
    </MemoryRouter>,
  );
}

const menuData = {
  tenant: { id: 't-1', name: 'Acme Diner', currency: 'TRY' },
  settings: { primaryColor: '#fff', backgroundColor: '#fff', fontFamily: 'sans', showImages: true },
  enableCustomerOrdering: true,
  enableTablelessMode: false,
  categories: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  clearMenuCache();
  syncWithMenu.mockReturnValue({ removed: [], repriced: false });
  mockStoreSessionId = 'sess-1';
  mockParams = {};
});

describe('QRMenuLayout — loading', () => {
  it('shows the outline of the menu, not a bare spinner, before data resolves', () => {
    get.mockReturnValue(new Promise(() => {})); // never resolves
    renderLayout();
    expect(screen.getByTestId('menu-skeleton')).toBeInTheDocument();
  });
});

describe('QRMenuLayout — successful fetch', () => {
  it('fetches the tenant-scoped menu and reports the data via onMenuDataLoaded', async () => {
    get.mockResolvedValue({ data: menuData });
    const onMenuDataLoaded = vi.fn();
    renderLayout({ onMenuDataLoaded });

    await waitFor(() => expect(onMenuDataLoaded).toHaveBeenCalledWith(menuData));
    expect(get).toHaveBeenCalledWith(expect.stringContaining('/qr-menu/t-1'));
    // Header shows the tenant name once loaded.
    await waitFor(() => expect(screen.getByText('Acme Diner')).toBeInTheDocument());
    // Cart session initialized from the loaded tenant.
    expect(initializeSession).toHaveBeenCalledWith('t-1', null, 'TRY');
  });

  // The existing assertion above uses a TRY fixture, so it also passes if the
  // currency is hardcoded to 'TRY' — which is exactly what the whole public
  // menu did while the backend omitted the column. A non-Turkish fixture is
  // what makes this a real check: an Uzbek tenant must seed the cart with UZS,
  // because every price component falls back to lira when this argument is
  // wrong.
  it('seeds the cart with a non-Turkish tenant currency', async () => {
    get.mockResolvedValue({
      data: { ...menuData, tenant: { ...menuData.tenant, currency: 'UZS' } },
    });

    renderLayout();

    await waitFor(() =>
      expect(initializeSession).toHaveBeenCalledWith('t-1', null, 'UZS'),
    );
  });

  it('mints a SERVER customer session once the menu is loaded (C1)', async () => {
    get.mockResolvedValue({ data: menuData });
    renderLayout();
    await waitFor(() => expect(ensureCustomerSession).toHaveBeenCalled());
  });

  it('uses the subdomain endpoint in subdomain mode', async () => {
    get.mockResolvedValue({ data: menuData });
    renderLayout({ subdomain: 'acme' });
    await waitFor(() => expect(get).toHaveBeenCalledWith(expect.stringContaining('/qr-menu/by-subdomain/acme')));
  });
});

describe('QRMenuLayout — session is not hijackable from the URL (FH5)', () => {
  it('ignores ?sessionId on a fresh device and never exposes it via onSessionIdChange', async () => {
    // Attacker appends ?sessionId=<victim>; this device has no stored session.
    mockParams = { sessionId: 'victim-session' };
    mockStoreSessionId = null;
    get.mockResolvedValue({ data: menuData });
    const onSessionIdChange = vi.fn();
    renderLayout({ onSessionIdChange });

    await waitFor(() => expect(get).toHaveBeenCalled());
    // The victim's URL session must never become this device's identity (it
    // would otherwise drive order/loyalty PII fetches for the victim).
    expect(onSessionIdChange).not.toHaveBeenCalledWith('victim-session');
  });
});

describe('QRMenuLayout — error', () => {
  it('says what went wrong and loads the menu when the guest retries', async () => {
    // The only way out used to be "Back Home": our own marketing page.
    get.mockRejectedValueOnce(axiosErrorWithMessage('menu offline'));
    renderLayout();
    await waitFor(() => expect(screen.getByText('menu offline')).toBeInTheDocument());
    get.mockResolvedValue({ data: menuData });
    fireEvent.click(screen.getByText('qrMenu.retry'));
    await waitFor(() => expect(screen.getByText('Acme Diner')).toBeInTheDocument());
  });
});

describe('QRMenuLayout — table and cart', () => {
  it('tells the guest when the QR names a table that no longer exists, and never keeps it', async () => {
    mockParams = { tableId: 'gone' };
    get.mockResolvedValue({ data: { ...menuData, table: null } });
    renderLayout();
    await waitFor(() => expect(screen.getByText('qrMenu.unknownTable')).toBeInTheDocument());
    expect(initializeSession).toHaveBeenLastCalledWith('t-1', null, 'TRY');
  });

  it('names dishes that dropped out of a cart kept from earlier', async () => {
    syncWithMenu.mockReturnValue({ removed: ['Ayran'], repriced: false });
    get.mockResolvedValue({ data: menuData });
    renderLayout();
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith('cart.itemsRemoved'));
  });

  it('mints no guest session and leaves the cart alone inside the design preview', async () => {
    mockParams = { preview: '1' };
    get.mockResolvedValue({ data: menuData });
    renderLayout();
    await waitFor(() => expect(screen.getByText('Acme Diner')).toBeInTheDocument());
    expect(ensureCustomerSession).not.toHaveBeenCalled();
    expect(initializeSession).not.toHaveBeenCalled();
  });
});
