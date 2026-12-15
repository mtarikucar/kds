import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const get = vi.fn();
const post = vi.fn();
vi.mock('../../../lib/api', () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
  },
}));

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, arg?: Record<string, unknown>) =>
      arg && Object.keys(arg).length ? `${key}::${Object.values(arg).join(',')}` : key,
    i18n: { language: 'tr' },
  }),
}));

import PaytrPaymentPage from './PaytrPaymentPage';

const SESSION_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const CARD = {
  owner: 'Ayse Yilmaz',
  number: '4355084355084358',
  expiry: '1230',
  cvv: '000',
};

const signedFields = {
  merchant_id: '123456',
  user_ip: '203.0.113.7',
  merchant_oid: 'CK0193d1b2c3d4e5f60718293a4b5c6d7e',
  email: 'owner@example.com',
  payment_type: 'card',
  payment_amount: '4990.00',
  installment_count: '0',
  currency: 'TL',
  client_lang: 'tr',
  test_mode: '1',
  non_3d: '0',
  merchant_ok_url: 'https://app.example.com/api/v1/payments/paytr/return/x/ok',
  merchant_fail_url: 'https://app.example.com/api/v1/payments/paytr/return/x/fail',
  user_name: 'Ayse Yilmaz',
  user_address: 'Istanbul',
  user_phone: '05000000000',
  user_basket: '[["Lisans","4990.00",1]]',
  debug_on: '1',
  paytr_token: 'c2lnbmVk',
};

function sessionView(offered: boolean) {
  return {
    id: SESSION_ID,
    purpose: 'checkout',
    status: 'pending',
    amountCents: 499_000,
    currency: 'TRY',
    basket: [{ name: 'Lisans', price: '4990.00', qty: 1 }],
    storeCard: {
      offered,
      renewalCents: offered ? 499_000 : null,
      renewalChargeAt: offered ? '2027-12-14T21:00:00.000Z' : null,
    },
    testMode: true,
    expiresAt: '2026-12-16T12:00:00.000Z',
    form: { action: 'https://www.paytr.com/odeme', fields: signedFields },
  };
}

let submitted: HTMLFormElement[];

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/pay/${SESSION_ID}`]}>
        <Routes>
          <Route path="/pay/:sessionId" element={<PaytrPaymentPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function fillCard() {
  fireEvent.change(screen.getByLabelText('pay.fields.owner'), { target: { value: CARD.owner } });
  fireEvent.change(screen.getByLabelText('pay.fields.number'), { target: { value: CARD.number } });
  fireEvent.change(screen.getByLabelText('pay.fields.expiry'), { target: { value: CARD.expiry } });
  fireEvent.change(screen.getByLabelText('pay.fields.cvv'), { target: { value: CARD.cvv } });
}

function fieldsOf(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const el of Array.from(form.elements) as HTMLInputElement[]) out[el.name] = el.value;
  return out;
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
  submitted = [];
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    submitted.push(this);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.querySelectorAll('form[action="https://www.paytr.com/odeme"]').forEach((f) => f.remove());
});

describe('PaytrPaymentPage', () => {
  it('posts a real form to PayTR with the signed fields and the card inputs', async () => {
    get.mockResolvedValue({ data: sessionView(true) });
    post.mockResolvedValue({
      data: {
        form: {
          action: 'https://www.paytr.com/odeme',
          fields: { ...signedFields, store_card: '1', utoken: 'U-EXISTING' },
        },
      },
    });
    renderPage();
    await screen.findByText('pay.title');
    fillCard();
    fireEvent.click(screen.getByRole('button', { name: /pay\.submit/ }));

    await waitFor(() => expect(submitted).toHaveLength(1));
    const form = submitted[0];
    expect(form.method.toUpperCase()).toBe('POST');
    expect(form.action).toBe('https://www.paytr.com/odeme');
    const fields = fieldsOf(form);
    expect(fields).toMatchObject({
      ...signedFields,
      store_card: '1',
      utoken: 'U-EXISTING',
      cc_owner: CARD.owner,
      card_number: CARD.number,
      expiry_month: '12',
      expiry_year: '30',
      cvv: CARD.cvv,
    });
    // Every input is hidden: the form exists only to navigate to PayTR.
    for (const el of Array.from(form.elements) as HTMLInputElement[]) {
      expect(el.type).toBe('hidden');
    }
  });

  it('never sends card data to our API', async () => {
    get.mockResolvedValue({ data: sessionView(true) });
    post.mockResolvedValue({ data: { form: sessionView(true).form } });
    renderPage();
    await screen.findByText('pay.title');
    fillCard();
    fireEvent.click(screen.getByRole('button', { name: /pay\.submit/ }));
    await waitFor(() => expect(submitted).toHaveLength(1));

    expect(post).toHaveBeenCalledTimes(1);
    const [url, body] = post.mock.calls[0];
    expect(url).toBe(`/v1/payments/paytr/sessions/${SESSION_ID}/submit`);
    expect(body).toEqual({ storeCard: true });

    const everything = JSON.stringify([...get.mock.calls, ...post.mock.calls]);
    expect(everything).not.toContain(CARD.number);
    expect(everything).not.toContain('4355 0843');
    expect(everything).not.toContain(CARD.owner);
    expect(everything).not.toMatch(/cvv|card_number|cc_owner|expiry/i);
  });

  it('shows the auto-renew checkbox only when offered, checked by default', async () => {
    get.mockResolvedValue({ data: sessionView(true) });
    renderPage();
    const box = (await screen.findByLabelText(/pay\.storeCard\.label/)) as HTMLInputElement;
    expect(box.checked).toBe(true);
    // The consent text quotes the renewal amount.
    expect(screen.getByText(/pay\.storeCard\.label::4\.990,00/)).toBeTruthy();
  });

  it('sends storeCard=false when the buyer unticks the box', async () => {
    get.mockResolvedValue({ data: sessionView(true) });
    post.mockResolvedValue({ data: { form: sessionView(true).form } });
    renderPage();
    const box = (await screen.findByLabelText(/pay\.storeCard\.label/)) as HTMLInputElement;
    fireEvent.click(box);
    expect(box.checked).toBe(false);
    fillCard();
    fireEvent.click(screen.getByRole('button', { name: /pay\.submit/ }));
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(post.mock.calls[0][1]).toEqual({ storeCard: false });
    expect(fieldsOf(submitted[0]).store_card).toBeUndefined();
  });

  it('monthly billing: the box is ticked and locked, and the card is always stored', async () => {
    const monthly = sessionView(true);
    monthly.storeCard = {
      ...monthly.storeCard,
      renewalCents: 49_000,
      required: true,
      billingInterval: 'monthly',
    } as typeof monthly.storeCard;
    get.mockResolvedValue({ data: monthly });
    post.mockResolvedValue({ data: { form: monthly.form } });
    renderPage();
    const box = (await screen.findByLabelText(
      /pay\.storeCard\.monthlyLabel::490,00/,
    )) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(true);
    expect(screen.getByTestId('paytr-store-card-locked')).toHaveTextContent(
      'pay.storeCard.monthlyLocked',
    );
    // A forced change event must not untick it either.
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    fillCard();
    fireEvent.click(screen.getByRole('button', { name: /pay\.submit/ }));
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(post.mock.calls[0][1]).toEqual({ storeCard: true });
  });

  it('hides the checkbox and sends storeCard=false when storing is not offered', async () => {
    get.mockResolvedValue({ data: sessionView(false) });
    post.mockResolvedValue({ data: { form: sessionView(false).form } });
    renderPage();
    await screen.findByText('pay.title');
    expect(screen.queryByLabelText(/pay\.storeCard\.label/)).toBeNull();
    fillCard();
    fireEvent.click(screen.getByRole('button', { name: /pay\.submit/ }));
    await waitFor(() => expect(submitted).toHaveLength(1));
    expect(post.mock.calls[0][1]).toEqual({ storeCard: false });
  });

  it('blocks an invalid card without calling the API', async () => {
    get.mockResolvedValue({ data: sessionView(true) });
    renderPage();
    await screen.findByText('pay.title');
    fillCard();
    fireEvent.change(screen.getByLabelText('pay.fields.number'), {
      target: { value: '4355084355084357' },
    });
    fireEvent.click(screen.getByRole('button', { name: /pay\.submit/ }));
    expect(await screen.findByText('pay.errors.number')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
    expect(submitted).toHaveLength(0);
  });

  it('explains an expired link', async () => {
    get.mockRejectedValue({
      isAxiosError: true,
      response: { status: 410, data: { errorCode: 'PAYMENT_SESSION_EXPIRED' } },
    });
    renderPage();
    expect(await screen.findByText('pay.errors.expired')).toBeTruthy();
  });

  it('marks test mode', async () => {
    get.mockResolvedValue({ data: sessionView(false) });
    renderPage();
    expect(await screen.findByText('pay.testMode')).toBeTruthy();
  });
});
