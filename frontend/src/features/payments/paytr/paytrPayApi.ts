import api from '../../../lib/api';

/** The signed hidden fields and the PayTR endpoint they are posted to. */
export interface PaytrDirectForm {
  action: string;
  fields: Record<string, string>;
}

export interface PaytrSessionView {
  id: string;
  purpose: string;
  status: string;
  amountCents: number;
  currency: string;
  basket: Array<{ name: string; price: string; qty: number }>;
  storeCard: {
    offered: boolean;
    renewalCents: number | null;
    renewalChargeAt: string | null;
    /**
     * Monthly billing: the card MUST be stored (it is charged every month),
     * so the box is shown ticked and locked. Absent on older backends.
     */
    required?: boolean;
    billingInterval?: 'annual' | 'monthly';
  };
  testMode: boolean;
  expiresAt: string;
  form: PaytrDirectForm;
}

const base = (id: string) => `/v1/payments/paytr/sessions/${encodeURIComponent(id)}`;

export async function fetchPaytrSession(id: string, lang: string): Promise<PaytrSessionView> {
  const { data } = await api.get<PaytrSessionView>(base(id), { params: { lang } });
  return data;
}

/**
 * Records the store-card choice and returns the form signed for this
 * request's IP. The body carries the choice ONLY — no card data, ever.
 */
export async function submitPaytrSession(
  id: string,
  storeCard: boolean,
  lang: string,
): Promise<PaytrDirectForm> {
  const { data } = await api.post<{ form: PaytrDirectForm }>(
    `${base(id)}/submit`,
    { storeCard },
    { params: { lang } },
  );
  return data.form;
}

export interface CardInputs {
  ccOwner: string;
  cardNumber: string;
  expiryMonth: string;
  expiryYear: string;
  cvv: string;
}

/**
 * Build a real <form> and post it to PayTR — a top-level navigation, so the
 * card fields leave the browser for PayTR directly and 3D Secure takes over.
 * Returns the form so tests can inspect it; callers just let it navigate.
 */
export function postToPaytr(
  form: PaytrDirectForm,
  card: CardInputs,
  doc: Document = document,
): HTMLFormElement {
  const el = doc.createElement('form');
  el.method = 'POST';
  el.action = form.action;
  el.acceptCharset = 'UTF-8';
  el.style.display = 'none';
  const add = (name: string, value: string) => {
    const input = doc.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    el.appendChild(input);
  };
  for (const [name, value] of Object.entries(form.fields)) add(name, value);
  add('cc_owner', card.ccOwner.trim());
  add('card_number', card.cardNumber.replace(/\D+/g, ''));
  add('expiry_month', card.expiryMonth);
  add('expiry_year', card.expiryYear);
  add('cvv', card.cvv);
  doc.body.appendChild(el);
  el.submit();
  return el;
}
