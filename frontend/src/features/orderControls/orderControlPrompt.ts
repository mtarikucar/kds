import { create } from 'zustand';

/**
 * Server contract (backend order-controls module): a money-reducing order
 * action (indirim, iptal, ikram, kalem silme) answers 400/403 with
 * `code: ORDER_CONTROL_REQUIRED` when it needs a reason and/or a manager's
 * approval PIN. The api interceptor asks the operator through this store and
 * retries the same request with the answers in two headers, so no call site
 * has to know about the control.
 */
export const ORDER_CONTROL_CODE = 'ORDER_CONTROL_REQUIRED';
export const APPROVAL_PIN_HEADER = 'X-Approval-Pin';
export const ACTION_REASON_HEADER = 'X-Action-Reason';

export interface OrderControlChallenge {
  needReason: boolean;
  needApproval: boolean;
  wrongPin?: boolean;
  actions?: string[];
  message?: string;
}

export interface OrderControlAnswer {
  reason?: string;
  approverPin?: string;
}

interface State {
  challenge: OrderControlChallenge | null;
  resolve: ((a: OrderControlAnswer | null) => void) | null;
  ask: (c: OrderControlChallenge) => Promise<OrderControlAnswer | null>;
  answer: (a: OrderControlAnswer | null) => void;
}

export const useOrderControlPrompt = create<State>((set, get) => ({
  challenge: null,
  resolve: null,
  ask: (c) =>
    new Promise((resolve) => {
      // A second challenge while one is open cancels the first.
      get().resolve?.(null);
      set({ challenge: c, resolve });
    }),
  answer: (a) => {
    const r = get().resolve;
    set({ challenge: null, resolve: null });
    r?.(a);
  },
}));

/** True when an axios error is a control challenge the operator can answer. */
export function isOrderControlChallenge(data: unknown): data is OrderControlChallenge & {
  code: string;
  locked?: boolean;
} {
  const d = data as { code?: string; locked?: boolean } | undefined;
  return !!d && d.code === ORDER_CONTROL_CODE && !d.locked;
}
