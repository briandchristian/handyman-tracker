/**
 * A part chosen on the inventory page becomes a line on a bid.
 * Paid is the shelf cost. The bid's markup is the customer price.
 * Nothing is taken off the shelf. A quote has not used the part.
 * A part number is kept so Import into job can find the same item.
 */

import { money } from './laborPricing.js';
import { priceFromCostAndMarkup } from './linePrice.js';
import { DEFAULT_BID_MARKUP_PERCENT } from './customerWork.js';

function markupOf(markupPercent) {
  if (markupPercent === '' || markupPercent == null) return DEFAULT_BID_MARKUP_PERCENT;
  const markup = Number(markupPercent);
  if (!Number.isFinite(markup) || markup < 0) return DEFAULT_BID_MARKUP_PERCENT;
  return markup;
}

function storedBidLine(line = {}) {
  const source = typeof line?.toObject === 'function' ? line.toObject() : line;
  const description = String(source?.description || '').trim();
  const sku = String(source?.sku || '').trim();
  const quantity = Number(source?.quantity);
  const estimate = Number(source?.estimate);
  const stored = {
    description,
    quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 0,
    estimate: Number.isFinite(estimate) && estimate > 0 ? money(estimate) : 0,
  };
  if (sku) stored.sku = sku;
  const paidBlank = source?.paid === '' || source?.paid == null;
  if (!paidBlank) {
    const paid = Number(source.paid);
    if (Number.isFinite(paid) && paid >= 0) stored.paid = money(paid);
  }
  return stored;
}

export function lineForInventoryOnBid(item = {}, { quantity, markupPercent } = {}) {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return { error: 'Quantity must be greater than zero' };
  }
  const description = String(item.name || '').trim();
  const sku = String(item.sku || '').trim();
  if (!description && !sku) return { error: 'Item name is required' };

  const paidRaw = Number(item.lastPrice);
  const hasPaid = Number.isFinite(paidRaw) && paidRaw >= 0;
  const paid = hasPaid ? money(paidRaw) : null;
  const markedUp = hasPaid ? priceFromCostAndMarkup(paid, markupOf(markupPercent)) : null;
  const line = {
    description,
    quantity: qty,
    estimate: markedUp == null ? 0 : markedUp,
  };
  if (sku) line.sku = sku;
  if (hasPaid) line.paid = paid;
  return { line };
}

/** Append the quote line. A hand-typed quoted amount grows by this line. */
export function bidWithInventoryLine(bid = {}, line = {}) {
  const stored = storedBidLine(line);
  const lines = (Array.isArray(bid.lines) ? bid.lines : []).map(storedBidLine);
  lines.push(stored);
  const linesTotal = money(lines.reduce((sum, row) => (
    sum + money(row.quantity * row.estimate)
  ), 0));
  const added = money(stored.quantity * stored.estimate);
  return {
    lines,
    linesTotal,
    quotedAmount: money((Number(bid.quotedAmount) || 0) + added),
  };
}
