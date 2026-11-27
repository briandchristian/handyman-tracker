/**
 * Customer directory defaults to newest first and can flip to oldest first.
 */

import {
  CUSTOMER_SORT_NEWEST,
  CUSTOMER_SORT_OLDEST,
  DEFAULT_CUSTOMER_SORT,
  customerCreatedAtMs,
  customerSortLabel,
  nextCustomerSort,
  sortCustomers,
} from '../customerDirectory.js';

describe('customer directory sort', () => {
  const older = { _id: '000000000000000000000001', name: 'Older', createdAt: '2024-01-01T00:00:00.000Z' };
  const newer = { _id: '000000000000000000000002', name: 'Newer', createdAt: '2025-06-01T00:00:00.000Z' };
  const midById = { _id: '65a000000000000000000000', name: 'From id' };

  test('defaults to newest first', () => {
    expect(DEFAULT_CUSTOMER_SORT).toBe(CUSTOMER_SORT_NEWEST);
    expect(sortCustomers([older, newer]).map((c) => c.name)).toEqual(['Newer', 'Older']);
  });

  test('oldest first puts the earliest created customer on top', () => {
    expect(sortCustomers([newer, older], CUSTOMER_SORT_OLDEST).map((c) => c.name)).toEqual(['Older', 'Newer']);
  });

  test('uses the Mongo id timestamp when createdAt is missing', () => {
    expect(customerCreatedAtMs(midById)).toBe(parseInt('65a00000', 16) * 1000);
    expect(sortCustomers([older, midById, newer]).map((c) => c.name)).toEqual(['Newer', 'From id', 'Older']);
  });

  test('toggle flips newest and oldest labels', () => {
    expect(nextCustomerSort(CUSTOMER_SORT_NEWEST)).toBe(CUSTOMER_SORT_OLDEST);
    expect(nextCustomerSort(CUSTOMER_SORT_OLDEST)).toBe(CUSTOMER_SORT_NEWEST);
    expect(customerSortLabel(CUSTOMER_SORT_NEWEST)).toBe('Newest first');
    expect(customerSortLabel(CUSTOMER_SORT_OLDEST)).toBe('Oldest first');
  });
});
