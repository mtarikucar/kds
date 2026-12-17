import { describe, it, expect } from 'vitest';
import {
  buildWhatsAppOrderUrl,
  isDeliveryInfoComplete,
} from './deliveryCheckoutUtils';
import { normalizeWhatsApp } from '../settings/normalizeWhatsApp';

const item = (name: string, quantity: number, itemTotal: number) =>
  ({
    id: name,
    product: { id: name, name },
    quantity,
    itemTotal,
    modifiers: [],
  }) as any;

describe('DeliveryCheckout helpers', () => {
  it('needs name, a 10+ digit phone and a real address', () => {
    expect(
      isDeliveryInfoComplete({ name: 'Ay', phone: '0555 111 22 33', address: 'Atatürk Cad. 5/3' }),
    ).toBe(true);
    expect(
      isDeliveryInfoComplete({ name: 'Ay', phone: '555', address: 'Atatürk Cad. 5/3' }),
    ).toBe(false);
    expect(
      isDeliveryInfoComplete({ name: 'Ay', phone: '05551112233', address: 'ev' }),
    ).toBe(false);
  });

  it('builds a wa.me link with the cart, total and address', () => {
    const url = buildWhatsAppOrderUrl(
      '+90 555 111 22 33',
      [item('Lahmacun', 2, 200), item('Ayran', 1, 30)],
      { name: 'Ayşe', phone: '05551112233', address: 'Atatürk Cad. 5/3' },
      'TRY',
      'Zil çalışmıyor',
    );
    expect(url.startsWith('https://wa.me/905551112233?text=')).toBe(true);
    const text = decodeURIComponent(url.split('?text=')[1]);
    expect(text).toContain('2 x Lahmacun');
    expect(text).toContain('Toplam:');
    expect(text).toContain('Adres: Atatürk Cad. 5/3');
    expect(text).toContain('Not: Zil çalışmıyor');
  });
});

describe('normalizeWhatsApp', () => {
  it('turns Turkish local formats into E.164', () => {
    expect(normalizeWhatsApp('0555 111 22 33')).toBe('+905551112233');
    expect(normalizeWhatsApp('555 111 22 33')).toBe('+905551112233');
    expect(normalizeWhatsApp('+90 (555) 111-22-33')).toBe('+905551112233');
    expect(normalizeWhatsApp('0090 555 111 22 33')).toBe('+905551112233');
  });
  it('rejects junk', () => {
    expect(normalizeWhatsApp('abc')).toBeNull();
    expect(normalizeWhatsApp('12')).toBeNull();
  });
});
