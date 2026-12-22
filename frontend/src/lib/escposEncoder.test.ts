import { describe, expect, it } from 'vitest';
import { encodeKitchenTicket, encodeReceipt, toCp857, wrap } from './escposEncoder';
import type { ReceiptSnapshot } from '../types/hardware';

const receipt: ReceiptSnapshot = {
  version: 1,
  restaurant: { name: 'Köşe', currency: 'TRY' },
  order: { id: 'o', orderNumber: '7', type: 'DINE_IN', tableNumber: '3', notes: null },
  items: [{ name: 'Çay', quantity: 2, unitPrice: '15.00', totalPrice: '30.00', modifiers: [], notes: null }],
  totals: { subtotal: '30.00', tax: '0.00', discount: '0.00', total: '30.00' },
  payment: { method: 'CASH', transactionId: null, paidAt: '2026-12-18T18:00:00Z' },
  printedAt: '2026-12-18T18:00:00Z',
};

const ascii = (b: Uint8Array) => Array.from(b, (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : '.')).join('');

describe('escposEncoder', () => {
  it('maps every Turkish letter to CP-857', () => {
    expect(toCp857('ÇçĞğİıÖöŞşÜü')).toEqual([
      0x80, 0x87, 0xa6, 0xa7, 0x98, 0x8d, 0x99, 0x94, 0x9e, 0x9f, 0x9a, 0x81,
    ]);
    expect(toCp857('₺')).toEqual([0x3f]);
  });

  it('starts with init, leaves double-byte mode, selects CP-857 and ends with a cut', () => {
    const b = encodeReceipt(receipt);
    expect(Array.from(b.slice(0, 7))).toEqual([0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x74, 13]);
    expect(Array.from(b.slice(-4))).toEqual([0x1d, 0x56, 0x42, 0x00]);
    const text = ascii(b);
    expect(text).toContain('Masa: 3');
    expect(text).toContain('30,00 TL');
    expect(text).toContain('TOPLAM');
  });

  it('names the meal card and lists what was paid before', () => {
    const text = ascii(
      encodeReceipt({
        ...receipt,
        payment: {
          ...receipt.payment,
          method: 'CASH',
          earlier: [{ method: 'MULTINET', amount: '20.00' }],
        },
      }),
    );
    expect(text).toMatch(/Multinet +20,00 TL/);
    expect(text).toContain('Nakit');
  });

  it('fits 58mm paper (32 columns)', () => {
    const text = ascii(encodeReceipt(receipt, '58mm'));
    expect(text).toContain('-'.repeat(32));
    expect(text).not.toContain('-'.repeat(33));
  });

  it('encodes a kitchen ticket', () => {
    const text = ascii(
      encodeKitchenTicket({
        version: 1,
        order: { id: 'o', orderNumber: '9', type: 'TAKEAWAY', tableNumber: null },
        items: [{ name: 'Lahmacun', quantity: 3, modifiers: ['Acili'], notes: null }],
        specialInstructions: null,
        createdAt: '2026-12-18T18:00:00Z',
      }),
    );
    expect(text).toContain('MUTFAK');
    expect(text).toContain('3x Lahmacun');
    expect(text).toContain('+ Acili');
  });

  it('wraps long words and lines', () => {
    expect(wrap('aaa bbb ccc', 7)).toEqual(['aaa bbb', 'ccc']);
    expect(wrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });
});
