/**
 * Supplier tax and shipping stay on the purchase order.
 * Spreading them adds a per-unit amount to the part cost.
 * The supplier bill does not change.
 * Each line's share follows its extended cost. The last line takes the leftover cents.
 */

function money(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function nonNegative(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  return amount;
}

export function landedCostShares(items = [], { tax = 0, shipping = 0 } = {}) {
  const extra = money(nonNegative(tax) + nonNegative(shipping));
  const rows = (Array.isArray(items) ? items : []).map((item) => {
    const quantity = nonNegative(item?.quantity);
    const unitPrice = nonNegative(item?.unitPrice);
    return {
      sku: String(item?.sku || '').trim(),
      quantity,
      unitPrice,
      line: money(quantity * unitPrice),
    };
  }).filter((row) => row.quantity > 0 && row.line > 0);

  const subtotal = money(rows.reduce((sum, row) => sum + row.line, 0));
  let assigned = 0;
  return rows.map((row, index) => {
    const last = index === rows.length - 1;
    let share = 0;
    if (extra > 0 && subtotal > 0) {
      share = last ? money(extra - assigned) : money(extra * (row.line / subtotal));
      if (!last) assigned = money(assigned + share);
    }
    const perUnit = money(share / row.quantity);
    return {
      sku: row.sku,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
      share,
      perUnit,
      landedUnit: money(row.unitPrice + perUnit),
    };
  });
}

function sameMoney(left, right) {
  return Math.round((Number(left) || 0) * 100) === Math.round((Number(right) || 0) * 100);
}

/** Raise a job line's paid amount when it still matches the supplier unit price. */
export function applyLandedCostToLines(lines = [], shares = []) {
  const bySku = new Map();
  for (const share of shares) {
    const sku = String(share?.sku || '').trim().toLowerCase();
    if (!sku || !(Number(share?.perUnit) > 0)) continue;
    bySku.set(sku, share);
  }
  let updated = 0;
  const next = (Array.isArray(lines) ? lines : []).map((line) => {
    const sku = String(line?.sku || '').trim().toLowerCase();
    const share = bySku.get(sku);
    if (!share) return line;
    if (line?.paid == null || line.paid === '') return line;
    if (!sameMoney(line.paid, share.unitPrice)) return line;
    updated += 1;
    return { ...line, paid: share.landedUnit };
  });
  return { lines: next, updated };
}
