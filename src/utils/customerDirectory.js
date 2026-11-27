/**
 * Customer directory list order.
 * Newest first is the default. Oldest first is the other toggle.
 * Creation time comes from createdAt, or from the Mongo id when that is missing.
 */

export const CUSTOMER_SORT_NEWEST = 'newest';
export const CUSTOMER_SORT_OLDEST = 'oldest';
export const DEFAULT_CUSTOMER_SORT = CUSTOMER_SORT_NEWEST;

export function customerCreatedAtMs(customer = {}) {
  if (customer.createdAt != null && customer.createdAt !== '') {
    const fromField = new Date(customer.createdAt).getTime();
    if (Number.isFinite(fromField)) return fromField;
  }
  const id = String(customer._id || '');
  if (/^[a-f0-9]{24}$/i.test(id)) {
    return parseInt(id.slice(0, 8), 16) * 1000;
  }
  return 0;
}

export function sortCustomers(customers = [], sortKey = DEFAULT_CUSTOMER_SORT) {
  const copy = [...(Array.isArray(customers) ? customers : [])];
  copy.sort((left, right) => {
    const delta = customerCreatedAtMs(left) - customerCreatedAtMs(right);
    return sortKey === CUSTOMER_SORT_OLDEST ? delta : -delta;
  });
  return copy;
}

export function nextCustomerSort(sortKey = DEFAULT_CUSTOMER_SORT) {
  return sortKey === CUSTOMER_SORT_OLDEST ? CUSTOMER_SORT_NEWEST : CUSTOMER_SORT_OLDEST;
}

export function customerSortLabel(sortKey = DEFAULT_CUSTOMER_SORT) {
  return sortKey === CUSTOMER_SORT_OLDEST ? 'Oldest first' : 'Newest first';
}
