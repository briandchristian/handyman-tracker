/**
 * A Brinks receipt is one payment Brinks says it sent.
 * The date is the date on that receipt. The amount is the bulk total.
 * Allocations split that total across work orders and must add up to it.
 */

import { paymentForWorkOrder, validateBrinksReceipt } from '../lib/brinksReceipts.js';

describe('brinks receipts', () => {
  test('splits one receipt across several jobs', () => {
    const checked = validateBrinksReceipt({
      receiptDate: '2026-11-18',
      reference: 'CHK-9',
      amount: 1688,
      allocations: [
        { workOrderId: 'wo-king', amount: 1273 },
        { workOrderId: 'wo-short', amount: 415 },
      ],
    });
    expect(checked.error).toBeUndefined();
    expect(checked.value).toMatchObject({
      reference: 'CHK-9',
      amount: 1688,
      allocations: [
        { workOrderId: 'wo-king', amount: 1273 },
        { workOrderId: 'wo-short', amount: 415 },
      ],
    });
    expect(checked.value.receiptDate).toBeInstanceOf(Date);
  });

  test('keeps the variance when a bulk deposit is not fully placed, until a person marks it complete', () => {
    const open = validateBrinksReceipt({
      receiptDate: '2026-11-18',
      amount: 1688,
      allocations: [
        { workOrderId: 'wo-king', amount: 1273 },
        { workOrderId: 'wo-short', amount: 400 },
      ],
    });
    expect(open.error).toBeUndefined();
    expect(open.value).toMatchObject({
      amount: 1688,
      assigned: 1673,
      variance: 15,
      complete: false,
    });

    const decided = validateBrinksReceipt({
      receiptDate: '2026-11-18',
      amount: 1688,
      complete: true,
      allocations: [
        { workOrderId: 'wo-king', amount: 1273 },
        { workOrderId: 'wo-short', amount: 400 },
      ],
    });
    expect(decided.value.complete).toBe(true);
    expect(decided.value.variance).toBe(15);
  });

  test('rejects a missing date, a missing job, and the same job twice', () => {
    expect(validateBrinksReceipt({ amount: 10, allocations: [{ workOrderId: 'wo', amount: 10 }] }).error)
      .toBe('Enter the date on the Brinks receipt');
    expect(validateBrinksReceipt({
      receiptDate: '2026-11-18',
      amount: 10,
      allocations: [],
    }).error).toBe('Choose at least one job for this receipt');
    expect(validateBrinksReceipt({
      receiptDate: '2026-11-18',
      amount: 20,
      allocations: [
        { workOrderId: 'wo', amount: 10 },
        { workOrderId: 'wo', amount: 10 },
      ],
    }).error).toBe('A job can only be on a receipt once');
  });

  test('paid on a job is the sum of every receipt that includes it', () => {
    const receipts = [
      {
        _id: 'r1',
        receiptDate: '2026-11-18',
        reference: 'CHK-9',
        allocations: [
          { workOrderId: 'wo-king', amount: 1273 },
          { workOrderId: 'wo-short', amount: 415 },
        ],
      },
      {
        _id: 'r2',
        receiptDate: '2026-12-02',
        reference: 'CHK-10',
        allocations: [{ workOrderId: 'wo-king', amount: 20 }],
      },
    ];
    expect(paymentForWorkOrder('wo-king', receipts)).toMatchObject({
      paidAmount: 1293,
      lines: [
        { receiptId: 'r1', reference: 'CHK-9', amount: 1273 },
        { receiptId: 'r2', reference: 'CHK-10', amount: 20 },
      ],
    });
    expect(paymentForWorkOrder('wo-king', receipts).paidDate.toISOString().slice(0, 10)).toBe('2026-12-02');
    expect(paymentForWorkOrder('wo-other', receipts)).toBeNull();
  });
});
