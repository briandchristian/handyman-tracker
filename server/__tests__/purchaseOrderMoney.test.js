/**
 * A purchase order's header has to equal its lines.
 * Tax and shipping are added once. A wrong total sent by the client is replaced.
 */

import { purchaseOrderMoney } from '../lib/purchaseOrderMoney.js';

describe('purchaseOrderMoney', () => {
  test('line totals, tax, and shipping make the order total', () => {
    const priced = purchaseOrderMoney({
      items: [
        { sku: 'DOME-200', description: 'Dome camera', quantity: 2, unitPrice: 95 },
        { sku: 'PANEL-4', description: 'Alarm panel', quantity: 1, unit: 'each', unitPrice: 210, total: 1 },
      ],
      tax: 32,
      shipping: 18,
      total: 999,
    });

    expect(priced.items.map((item) => item.total)).toEqual([190, 210]);
    expect(priced).toMatchObject({
      subtotal: 400,
      tax: 32,
      shipping: 18,
      total: 450,
    });
  });

  test('blank or negative money is zero', () => {
    expect(purchaseOrderMoney({
      items: [{ quantity: -1, unitPrice: '' }],
      tax: -5,
      shipping: 'nope',
    })).toMatchObject({
      subtotal: 0,
      tax: 0,
      shipping: 0,
      total: 0,
    });
  });
});
