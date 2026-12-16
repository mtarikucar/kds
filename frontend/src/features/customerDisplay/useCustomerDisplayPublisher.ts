import { useCallback, useEffect, useRef } from 'react';
import type { CartItem } from '../../pages/pos/posTypes';
import {
  openCustomerDisplayChannel,
  type CustomerDisplayMessage,
  type CustomerDisplayPort,
} from './customerDisplayChannel';
import { toCustomerDisplayLines } from './customerDisplayLines';

interface Args {
  cartItems: CartItem[];
  subtotal: number;
  discount: number;
  /** Kuver and service charge already included in `total`. */
  cover?: number;
  service?: number;
  total: number;
  /** Amount the guest is about to pay; set while the payment modal is open. */
  dueAmount: number | null;
  brandName?: string | null;
  format: (n: number) => string;
}

/**
 * POS side of the customer display: mirrors the cart, the amount due while
 * paying, and a thank-you after payment. Cheap when no display is open
 * (a BroadcastChannel post with no listener does nothing).
 */
export function useCustomerDisplayPublisher({
  cartItems,
  subtotal,
  discount,
  cover = 0,
  service = 0,
  total,
  dueAmount,
  brandName,
  format,
}: Args) {
  const portRef = useRef<CustomerDisplayPort | null>(null);
  const lastRef = useRef<CustomerDisplayMessage>({ type: 'idle' });
  const brandRef = useRef<string | null | undefined>(brandName);
  brandRef.current = brandName;

  const send = useCallback((msg: CustomerDisplayMessage) => {
    lastRef.current = msg;
    portRef.current?.post(msg);
  }, []);

  useEffect(() => {
    const port = openCustomerDisplayChannel();
    portRef.current = port;
    // A display that opens later asks for the current state.
    const off = port.subscribe((msg) => {
      if (msg.type !== 'hello') return;
      if (brandRef.current) port.post({ type: 'brand', name: brandRef.current });
      port.post(lastRef.current);
    });
    return () => {
      off();
      port.close();
      portRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (brandName) portRef.current?.post({ type: 'brand', name: brandName });
  }, [brandName]);

  useEffect(() => {
    // A "paid" screen stays up until the next sale starts.
    if (lastRef.current.type === 'paid' && cartItems.length === 0 && dueAmount === null) return;
    if (dueAmount !== null) {
      send({ type: 'due', total: format(dueAmount) });
      return;
    }
    send({
      type: 'cart',
      lines: toCustomerDisplayLines(cartItems, format),
      subtotal: format(subtotal),
      discount: discount > 0 ? format(discount) : undefined,
      cover: cover > 0 ? format(cover) : undefined,
      service: service > 0 ? format(service) : undefined,
      total: format(total),
    });
  }, [cartItems, subtotal, discount, cover, service, total, dueAmount, format, send]);

  const publishPaid = useCallback(
    (amount: number) => send({ type: 'paid', total: format(amount) }),
    [format, send],
  );

  return { publishPaid };
}
