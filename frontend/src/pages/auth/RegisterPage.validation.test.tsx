import { describe, it, expect, vi, beforeEach } from 'vitest';
import { forwardRef } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RegisterPage from './RegisterPage';
import { UserRole } from '../../types';

/**
 * Validation-path specs for RegisterPage — unlike RegisterPage.test.tsx these
 * run the REAL zod resolver, because the bugs under guard lived inside the
 * schema itself:
 *
 *  - review F5: the "restaurant required" refine attached its error to
 *    ['restaurantName'], a field that is not rendered for staff — a staff
 *    submit with no tenant silently did nothing. The error must land on
 *    ['tenantId'] (the restaurant-address field staff actually see).
 *  - review F7: the FE schema only enforced min(8) while the backend requires
 *    lower+upper+digit — a "valid" form died on an untranslated English
 *    class-validator message. The FE regex must mirror the backend rule.
 */

const navigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<any>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, fallback?: any) => (typeof fallback === 'string' ? fallback : key),
  }),
  Trans: ({ defaults }: any) => <span>{defaults}</span>,
}));

const registerUser = vi.fn();
const googleAuth = vi.fn();
vi.mock('../../features/auth/authApi', () => ({
  useRegister: () => ({ mutate: registerUser, isPending: false }),
  useGoogleAuth: () => ({ mutate: googleAuth, isPending: false }),
}));

vi.mock('../../api/tenantsApi', () => ({
  useGetPublicTenants: () => ({
    data: [
      { id: 't1', name: 'Pizza Place', subdomain: 'pizza-place' },
      { id: 't2', name: 'Burger Joint', subdomain: 'burger-joint' },
    ],
    isLoading: false,
  }),
}));

vi.mock('@react-oauth/google', () => ({ useGoogleLogin: () => vi.fn() }));

vi.mock('framer-motion', () => ({
  motion: new Proxy(
    {},
    {
      get: (_t, tag: string) => ({ variants, initial, animate, whileHover, whileTap, ...props }: any) => {
        const Tag = tag as any;
        return <Tag {...props} />;
      },
    },
  ),
}));
vi.mock('../../components/auth/AuthLayout', () => ({ default: ({ children }: any) => <div>{children}</div> }));
vi.mock('../../components/ui/PasswordStrength', () => ({ default: () => null }));
vi.mock('../../components/ui/SocialLoginButtons', () => ({ default: () => null }));
// Inputs/selects forwardRef (RHF registration) AND render their error prop so
// the tests can assert WHERE a validation message actually surfaces.
vi.mock('../../components/ui/Input', () => ({
  default: forwardRef(({ label, error, ...props }: any, ref: any) => (
    <div>
      <input ref={ref} aria-label={label} {...props} />
      {error ? <div role="alert">{error}</div> : null}
    </div>
  )),
}));
vi.mock('../../components/ui/PasswordInput', () => ({
  default: forwardRef(({ label, error, ...props }: any, ref: any) => (
    <div>
      <input ref={ref} aria-label={label} {...props} />
      {error ? <div role="alert">{error}</div> : null}
    </div>
  )),
}));
vi.mock('../../components/ui/PhoneInput', () => ({
  default: ({ label, value, onChange, error }: any) => (
    <div>
      <input
        aria-label={label}
        value={value}
        onChange={(e: any) => onChange(e.target.value)}
      />
      {error ? <div role="alert">{error}</div> : null}
    </div>
  ),
}));
vi.mock('../../components/ui/FormSelect', () => ({
  default: forwardRef(({ label, options, error, ...props }: any, ref: any) => (
    <div>
      <select ref={ref} aria-label={label} {...props}>
        <option value="">—</option>
        {options?.map((o: any) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error ? <div role="alert">{error}</div> : null}
    </div>
  )),
}));
vi.mock('../../components/ui/Checkbox', () => ({
  default: ({ label, ...props }: any) => <input type="checkbox" aria-label="terms" {...props} />,
}));
vi.mock('../../components/ui/Button', () => ({
  default: ({ children, isLoading, ...props }: any) => <button {...props}>{children}</button>,
}));

function renderRegister() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RegisterPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const REQUIRED = 'This field is required';
const OWNER_SUBMIT = 'Open my account and start the trial';
const STAFF_SUBMIT = 'Send join request';

function fillCommonFields(password = 'Password1') {
  fireEvent.change(screen.getByLabelText('auth:register.email'), {
    target: { value: 'person@x.com' },
  });
  fireEvent.change(screen.getByLabelText('auth:register.password'), {
    target: { value: password },
  });
  fireEvent.change(screen.getByLabelText('auth:register.firstName'), {
    target: { value: 'Ann' },
  });
  fireEvent.change(screen.getByLabelText('auth:register.lastName'), {
    target: { value: 'Person' },
  });
  fireEvent.change(screen.getByLabelText('Mobile phone'), {
    target: { value: '+905551234567' },
  });
}

beforeEach(() => vi.clearAllMocks());

describe('RegisterPage staff tenant validation (review F5)', () => {
  it('shows the required error ON THE RESTAURANT ADDRESS for staff with no restaurant chosen', async () => {
    renderRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Join as staff' }));
    fillCommonFields();
    fireEvent.click(screen.getByRole('button', { name: STAFF_SUBMIT }));

    await waitFor(() => expect(screen.getByText(REQUIRED)).toBeInTheDocument());
    expect(registerUser).not.toHaveBeenCalled();
    const address = screen.getByLabelText('auth:register.selectRestaurant');
    expect(address.parentElement?.textContent).toContain(REQUIRED);
  });

  it('submits cleanly once the staff user picks a restaurant', async () => {
    renderRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Join as staff' }));
    fillCommonFields();
    fireEvent.change(screen.getByLabelText('Your job'), { target: { value: UserRole.KITCHEN } });
    // Staff type the restaurant's address; the lookup is debounced.
    fireEvent.change(screen.getByLabelText('auth:register.selectRestaurant'), {
      target: { value: 'burger-joint' },
    });
    await waitFor(() =>
      expect(screen.getByText('auth:register.restaurantFound')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: STAFF_SUBMIT }));

    await waitFor(() => expect(registerUser).toHaveBeenCalledTimes(1));
    const payload = registerUser.mock.calls[0][0];
    expect(payload.tenantId).toBe('t2');
    expect(payload.role).toBe(UserRole.KITCHEN);
    expect(payload.restaurantName).toBeUndefined();
  });

  it('attaches the error to the business-name input for an owner', async () => {
    renderRegister();
    fillCommonFields(); // owner path, business name left empty
    fireEvent.click(screen.getByRole('button', { name: OWNER_SUBMIT }));

    await waitFor(() => expect(screen.getByText(REQUIRED)).toBeInTheDocument());
    expect(registerUser).not.toHaveBeenCalled();
    const nameInput = screen.getByLabelText('Business name');
    expect(nameInput.parentElement?.textContent).toContain(REQUIRED);
  });
});

describe('RegisterPage password complexity (review F7)', () => {
  it.each(['alllowercase1', 'ALLUPPERCASE1', 'NoDigitsHere'])(
    'rejects "%s" client-side with the localized complexity message (backend parity)',
    async (badPassword) => {
      renderRegister();
      fillCommonFields(badPassword);
      fireEvent.change(screen.getByLabelText('Business name'), {
        target: { value: 'My Diner' },
      });
      fireEvent.click(screen.getByRole('button', { name: OWNER_SUBMIT }));

      await waitFor(() =>
        expect(
          screen.getByText(
            'Password must contain at least 8 characters, including uppercase, lowercase, and numbers',
          ),
        ).toBeInTheDocument(),
      );
      expect(registerUser).not.toHaveBeenCalled();
    },
  );

  it('accepts a password meeting the backend rule (lower+upper+digit)', async () => {
    renderRegister();
    fillCommonFields('Password1');
    fireEvent.change(screen.getByLabelText('Business name'), {
      target: { value: 'My Diner' },
    });
    fireEvent.click(screen.getByRole('button', { name: OWNER_SUBMIT }));

    await waitFor(() => expect(registerUser).toHaveBeenCalledTimes(1));
  });
});
