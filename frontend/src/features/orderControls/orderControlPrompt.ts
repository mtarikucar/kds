import { create } from 'zustand';

/**
 * Server contract (backend order-controls module): a money-reducing order
 * action (indirim, iptal, ikram, kalem silme) answers 400/403 with
 * `errorCode: ORDER_CONTROL_REQUIRED` when it needs a reason and/or a manager's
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

/**
 * What the operator has to fill in, read from an API error body; null when
 * the error is something else, or when PIN entry is locked for now.
 */
export function readOrderControlChallenge(data: unknown): OrderControlChallenge | null {
  const d = data as
    | {
        errorCode?: string;
        message?: string;
        actionable?: { control?: OrderControlChallenge & { locked?: boolean } };
      }
    | undefined;
  const control = d?.actionable?.control;
  if (d?.errorCode !== ORDER_CONTROL_CODE || !control || control.locked) return null;
  return {
    needReason: !!control.needReason,
    needApproval: !!control.needApproval,
    wrongPin: !!control.wrongPin,
    actions: control.actions,
    message: d.message,
  };
}
