/**
 * Customer directory defaults to newest first and can sort by oldest or account.
 * Newest/oldest follow the Mongo id, not a hydrated createdAt stamp.
 */

import {
  CUSTOMER_SORT_ACCOUNT,
  CUSTOMER_SORT_NEWEST,
  CUSTOMER_SORT_OLDEST,
  DEFAULT_CUSTOMER_SORT,
  customerCreatedAtMs,
  customerSortLabel,
  nextCustomerSort,
  sortCustomers,
} from '../customerDirectory.js';

describe('customer directory sort', () => {
  // ObjectId timestamps: 2024-01-01, 2024-06-01, 2025-01-01 (approx via hex seconds).
  const older = {
    _id: '659200000000000000000001',
    name: 'Older',
    accountNumber: 'A-1001',
    createdAt: '2025-12-01T00:00:00.000Z',
  };
  const mid = {
    _id: '665a00000000000000000002',
    name: 'Mid',
    accountNumber: 'A-1044',
    createdAt: '2025-12-01T00:00:00.000Z',
  };
  const newer = {
    _id: '677000000000000000000003',
    name: 'Newer',
    accountNumber: 'A-1002',
    createdAt: '2025-12-01T00:00:00.000Z',
  };

  test('defaults to newest first using the Mongo id, not a shared createdAt', () => {
    expect(DEFAULT_CUSTOMER_SORT).toBe(CUSTOMER_SORT_NEWEST);
    expect(customerCreatedAtMs(newer)).toBeGreaterThan(customerCreatedAtMs(mid));
    expect(customerCreatedAtMs(mid)).toBeGreaterThan(customerCreatedAtMs(older));
    expect(sortCustomers([older, newer, mid]).map((c) => c.name)).toEqual(['Newer', 'Mid', 'Older']);
  });

  test('oldest first puts the earliest Mongo id on top', () => {
    expect(sortCustomers([newer, older, mid], CUSTOMER_SORT_OLDEST).map((c) => c.name))
      .toEqual(['Older', 'Mid', 'Newer']);
  });

  test('account sort orders by the account number', () => {
    expect(sortCustomers([mid, newer, older], CUSTOMER_SORT_ACCOUNT).map((c) => c.accountNumber))
      .toEqual(['A-1001', 'A-1002', 'A-1044']);
  });

  test('account sort puts blank accounts after numbered accounts', () => {
    const blank = { _id: '677000000000000000000099', name: 'Blank', accountNumber: '' };
    expect(sortCustomers([blank, mid, older], CUSTOMER_SORT_ACCOUNT).map((c) => c.name))
      .toEqual(['Older', 'Mid', 'Blank']);
  });

  test('sort control cycles newest, oldest, then account', () => {
    expect(nextCustomerSort(CUSTOMER_SORT_NEWEST)).toBe(CUSTOMER_SORT_OLDEST);
    expect(nextCustomerSort(CUSTOMER_SORT_OLDEST)).toBe(CUSTOMER_SORT_ACCOUNT);
    expect(nextCustomerSort(CUSTOMER_SORT_ACCOUNT)).toBe(CUSTOMER_SORT_NEWEST);
    expect(customerSortLabel(CUSTOMER_SORT_ACCOUNT)).toBe('Account');
  });
});
