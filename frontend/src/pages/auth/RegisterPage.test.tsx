import { describe, it, expect, vi, beforeEach } from 'vitest';
import { forwardRef } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import RegisterPage from './RegisterPage';
import { UserRole } from '../../types';

// --- mocks --------------------------------------------------------------

const navigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<any>('react-router-dom');
  return { ...actual, useNavigate: () => navigate };
});

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: any) => (typeof fallback === 'string' ? fallback : key) }),
  Trans: ({ defaults }: any) => <span>{defaults}</span>,
}));

// Bypass field validation (RegisterPage.validation.test.tsx runs the real
// schema) — these specs drive onSubmit's payload shaping and navigation.
vi.mock('@hookform/resolvers/zod', () => ({
  zodResolver: () => async (values: any) => ({ values, errors: {} }),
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
// Inputs/selects must forwardRef so RHF's register ref reaches the DOM node
// and the typed values land in the submitted payload.
vi.mock('../../components/ui/Input', () => ({
  default: forwardRef((props: any, ref: any) => <input ref={ref} aria-label={props.label} {...props} />),
}));
vi.mock('../../components/ui/PasswordInput', () => ({
  default: forwardRef((props: any, ref: any) => <input ref={ref} aria-label={props.label} {...props} />),
}));
vi.mock('../../components/ui/FormSelect', () => ({
  default: forwardRef(({ label, options, ...props }: any, ref: any) => (
    <select ref={ref} aria-label={label} {...props}>
      {options?.map((o: any) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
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

beforeEach(() => vi.clearAllMocks());

function fillOwner(phone = '+905551234567') {
  fireEvent.change(screen.getByLabelText('Business name'), { target: { value: 'Kebapçı Ali' } });
  fireEvent.change(screen.getByLabelText('auth:register.firstName'), { target: { value: 'Ali' } });
  fireEvent.change(screen.getByLabelText('auth:register.lastName'), { target: { value: 'Veli' } });
  fireEvent.change(screen.getByLabelText('Mobile phone'), { target: { value: phone } });
  fireEvent.change(screen.getByLabelText('auth:register.email'), { target: { value: ' ali@x.com ' } });
  fireEvent.change(screen.getByLabelText('auth:register.password'), { target: { value: 'Password1' } });
}

async function submitOwner() {
  fireEvent.click(screen.getByRole('button', { name: 'Open my account and start the trial' }));
  await waitFor(() => expect(registerUser).toHaveBeenCalledTimes(1));
  return registerUser.mock.calls[0];
}

describe('RegisterPage — owner sign-up form', () => {
  it('asks no role and no country (owner is the default; country comes from the phone)', () => {
    renderRegister();
    expect(screen.queryByLabelText('auth:register.role')).toBeNull();
    expect(screen.queryByLabelText('auth:register.country')).toBeNull();
    expect(screen.queryByLabelText('terms')).toBeNull();
    // Acceptance is stated next to the button instead of a blocking checkbox.
    expect(screen.getByText(/By creating an account you accept/)).toBeInTheDocument();
  });

  it('sends an ADMIN payload with the business name and a trimmed e-mail', async () => {
    renderRegister();
    fillOwner();
    const [payload] = await submitOwner();
    expect(payload.role).toBe(UserRole.ADMIN);
    expect(payload.restaurantName).toBe('Kebapçı Ali');
    expect(payload.tenantId).toBeUndefined();
    expect(payload.email).toBe('ali@x.com');
    expect(payload.countryCode).toBe('TR');
  });

  it("derives the country from the phone's E.164 region (+998 → UZ)", async () => {
    renderRegister();
    fillOwner('+998901234567');
    const [payload] = await submitOwner();
    expect(payload.countryCode).toBe('UZ');
    expect(payload.phone).toBe('+998901234567');
  });
});

describe('RegisterPage — after sign-up', () => {
  it('goes straight into quick setup when the API signed the owner in', async () => {
    renderRegister();
    fillOwner();
    const [, opts] = await submitOwner();
    opts.onSuccess({ accessToken: 'tok', user: { id: 'u1' } });
    expect(navigate).toHaveBeenCalledWith('/setup', { replace: true });
  });

  it('routes to /login with pendingApproval state when the API flags approval', async () => {
    renderRegister();
    fillOwner();
    const [, opts] = await submitOwner();
    opts.onSuccess({ pendingApproval: true, message: 'wait' });
    expect(navigate).toHaveBeenCalledWith('/login', {
      state: { pendingApproval: true, message: 'wait' },
    });
  });

  it('falls back to /login when no session came back', async () => {
    renderRegister();
    fillOwner();
    const [, opts] = await submitOwner();
    opts.onSuccess({});
    expect(navigate).toHaveBeenCalledWith('/login');
  });
});

describe('RegisterPage — staff join path', () => {
  it('is behind a link and sends the found tenant with the chosen job', async () => {
    renderRegister();
    fireEvent.click(screen.getByRole('button', { name: 'Join as staff' }));
    expect(screen.queryByLabelText('Business name')).toBeNull();
    fireEvent.change(screen.getByLabelText('auth:register.selectRestaurant'), {
      target: { value: 'pizza-place' },
    });
    await waitFor(() => expect(screen.getByText('auth:register.restaurantFound')).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Your job'), { target: { value: UserRole.WAITER } });
    fireEvent.change(screen.getByLabelText('auth:register.firstName'), { target: { value: 'Ayşe' } });
    fireEvent.change(screen.getByLabelText('auth:register.lastName'), { target: { value: 'Y' } });
    fireEvent.change(screen.getByLabelText('Mobile phone'), { target: { value: '+905551234567' } });
    fireEvent.change(screen.getByLabelText('auth:register.email'), { target: { value: 'a@x.com' } });
    fireEvent.change(screen.getByLabelText('auth:register.password'), { target: { value: 'Password1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send join request' }));
    await waitFor(() => expect(registerUser).toHaveBeenCalledTimes(1));
    const [payload, opts] = registerUser.mock.calls[0];
    expect(payload.tenantId).toBe('t1');
    expect(payload.role).toBe(UserRole.WAITER);
    expect(payload.restaurantName).toBeUndefined();
    opts.onSuccess({ accessToken: 'tok', user: { id: 'u2' } });
    expect(navigate).toHaveBeenCalledWith('/dashboard', { replace: true });
  });
});
