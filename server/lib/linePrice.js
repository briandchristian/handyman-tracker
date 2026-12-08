/**
 * Line paid is the cost of the part. A markup percent turns that cost into
 * the price the customer pays. Jobs use 30%. A bid uses the percent on that bid.
 * $100 at 30% becomes $130. Rounding is done in cents, so $32.07 becomes $41.69.
 * A blank or unusable cost does not suggest a price.
 */

export function priceFromCostAndMarkup(paid, markupPercent = 0) {
  if (paid === '' || paid == null) return null;
  const amount = Number(paid);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const markup = Number(markupPercent);
  if (!Number.isFinite(markup) || markup < 0) return null;
  const cents = Math.round(amount * 100);
  return Math.round((cents * (100 + markup)) / 100) / 100;
}

export function priceFromPaid(paid) {
  return priceFromCostAndMarkup(paid, 30);
}
