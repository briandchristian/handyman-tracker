/**
 * Customer directory list order.
 * Newest first is the default. Oldest first and account number are the other choices.
 * Creation time comes from the Mongo id. A saved createdAt is only a fallback when
 * the id is not a Mongo ObjectId, because Mongoose can stamp missing createdAt as now.
 */

export const CUSTOMER_SORT_NEWEST = 'newest';
export const CUSTOMER_SORT_OLDEST = 'oldest';
export const CUSTOMER_SORT_ACCOUNT = 'account';
export const DEFAULT_CUSTOMER_SORT = CUSTOMER_SORT_NEWEST;

export const CUSTOMER_SORT_OPTIONS = [
  { value: CUSTOMER_SORT_NEWEST, label: 'Newest first' },
  { value: CUSTOMER_SORT_OLDEST, label: 'Oldest first' },
  { value: CUSTOMER_SORT_ACCOUNT, label: 'Account' },
];

export function customerCreatedAtMs(customer = {}) {
  const id = String(customer._id || '');
  if (/^[a-f0-9]{24}$/i.test(id)) {
    return parseInt(id.slice(0, 8), 16) * 1000;
  }
  if (customer.createdAt != null && customer.createdAt !== '') {
    const fromField = new Date(customer.createdAt).getTime();
    if (Number.isFinite(fromField)) return fromField;
  }
  return 0;
}

/** Account like A-1044 sorts by the number, then by the full account text. */
export function customerAccountSortParts(customer = {}) {
  const raw = String(customer.accountNumber || '').trim();
  if (!raw) {
    return { hasAccount: false, number: Number.POSITIVE_INFINITY, text: '' };
  }
  const match = raw.match(/(\d+)/);
  const number = match ? Number(match[1]) : Number.POSITIVE_INFINITY;
  return {
    hasAccount: true,
    number: Number.isFinite(number) ? number : Number.POSITIVE_INFINITY,
    text: raw.toLowerCase(),
  };
}

function compareByAccount(left, right) {
  const a = customerAccountSortParts(left);
  const b = customerAccountSortParts(right);
  if (a.hasAccount !== b.hasAccount) return a.hasAccount ? -1 : 1;
  if (a.number !== b.number) return a.number - b.number;
  return a.text.localeCompare(b.text);
}

function compareByCreated(left, right, oldestFirst) {
  const delta = customerCreatedAtMs(left) - customerCreatedAtMs(right);
  if (delta !== 0) return oldestFirst ? delta : -delta;
  return compareByAccount(left, right);
}

export function sortCustomers(customers = [], sortKey = DEFAULT_CUSTOMER_SORT) {
  const copy = [...(Array.isArray(customers) ? customers : [])];
  if (sortKey === CUSTOMER_SORT_ACCOUNT) {
    copy.sort(compareByAccount);
    return copy;
  }
  const oldestFirst = sortKey === CUSTOMER_SORT_OLDEST;
  copy.sort((left, right) => compareByCreated(left, right, oldestFirst));
  return copy;
}

export function nextCustomerSort(sortKey = DEFAULT_CUSTOMER_SORT) {
  const order = CUSTOMER_SORT_OPTIONS.map((option) => option.value);
  const index = order.indexOf(sortKey);
  return order[(index + 1) % order.length];
}

export function customerSortLabel(sortKey = DEFAULT_CUSTOMER_SORT) {
  return CUSTOMER_SORT_OPTIONS.find((option) => option.value === sortKey)?.label
    || CUSTOMER_SORT_OPTIONS[0].label;
}
