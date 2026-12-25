import type { ReceiptSnapshot } from '../../types/hardware';

/** What the "print a test receipt" buttons print. */
export const SAMPLE_RECEIPT: ReceiptSnapshot = {
  version: 1,
  restaurant: { name: 'HummyTummy Test', currency: 'TRY' },
  order: { id: 'test', orderNumber: 'TEST', type: 'DINE_IN', tableNumber: '5', notes: null },
  items: [
    { name: 'Çiğ köfte dürüm', quantity: 2, unitPrice: '90.00', totalPrice: '180.00', modifiers: ['Acılı'], notes: null },
    { name: 'Şalgam', quantity: 1, unitPrice: '40.00', totalPrice: '40.00', modifiers: [], notes: 'Buzsuz' },
  ],
  totals: { subtotal: '220.00', tax: '0.00', discount: '0.00', total: '220.00' },
  payment: { method: 'CASH', transactionId: null, paidAt: new Date().toISOString() },
  printedAt: new Date().toISOString(),
};
