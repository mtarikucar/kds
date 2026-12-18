import { describe, expect, it } from 'vitest';
import { renderKitchenTicketHtml, renderReceiptHtml } from './browserPrint';
import type { KitchenTicketSnapshot, ReceiptSnapshot } from '../types/hardware';

const receipt: ReceiptSnapshot = {
  version: 1,
  restaurant: { name: 'Köşe <Cafe>', currency: 'TRY' },
  order: { id: 'o1', orderNumber: '42', type: 'DINE_IN', tableNumber: '7', notes: null },
  items: [
    { name: 'Çay', quantity: 2, unitPrice: '15.00', totalPrice: '30.00', modifiers: ['Açık'], notes: null },
  ],
  totals: { subtotal: '30.00', tax: '0.00', discount: '5.00', total: '25.00' },
  payment: { method: 'CASH', transactionId: null, paidAt: '2026-12-18T18:00:00.000Z' },
  printedAt: '2026-12-18T18:00:00.000Z',
};

describe('renderReceiptHtml', () => {
  it('lays out an escaped Turkish receipt for 80mm paper', () => {
    const html = renderReceiptHtml(receipt);
    expect(html).toContain('Köşe &lt;Cafe&gt;');
    expect(html).toContain('Masa: 7');
    expect(html).toContain('Nakit');
    expect(html).toContain('İndirim');
    expect(html).toContain('25,00 ₺');
    expect(html).toContain('size: 80mm auto');
    expect(html).not.toContain('<Cafe>');
  });

  it('switches to 58mm paper', () => {
    expect(renderReceiptHtml(receipt, '58mm')).toContain('size: 58mm auto');
  });
});

describe('renderKitchenTicketHtml', () => {
  it('shows table, items, modifiers and notes', () => {
    const k: KitchenTicketSnapshot = {
      version: 1,
      order: { id: 'o1', orderNumber: '42', type: 'DELIVERY', tableNumber: null },
      items: [{ name: 'Lahmacun', quantity: 3, modifiers: ['Soğansız'], notes: 'İyi pişsin' }],
      specialInstructions: 'Kapıda zil çalmasın',
      createdAt: '2026-12-18T18:00:00.000Z',
    };
    const html = renderKitchenTicketHtml(k);
    expect(html).toContain('PAKET SERVİS');
    expect(html).toContain('3x');
    expect(html).toContain('+ Soğansız');
    expect(html).toContain('NOT: İyi pişsin');
    expect(html).toContain('Kapıda zil çalmasın');
  });
});
