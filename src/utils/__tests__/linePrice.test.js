/**
 * Entering a line's paid amount suggests a price of that cost plus 30%.
 * $100 paid becomes $130. A blank paid amount does not suggest a price.
 * A bid uses the same rounding with the markup percent typed on that bid.
 */

import { priceFromCostAndMarkup, priceFromPaid } from '../linePrice';

describe('price from paid', () => {
  test('sets the price to the paid amount plus 30 percent', () => {
    expect(priceFromPaid(32.07)).toBe(41.69);
    expect(priceFromPaid(265.25)).toBe(344.83);
    expect(priceFromPaid(100)).toBe(130);
    expect(priceFromPaid('13.92')).toBe(18.1);
    expect(priceFromPaid(0)).toBe(0);
  });

  test('leaves the price alone when paid is blank or not a number', () => {
    expect(priceFromPaid('')).toBeNull();
    expect(priceFromPaid(null)).toBeNull();
    expect(priceFromPaid('abc')).toBeNull();
  });

  test('prices a bid from the cost and the markup percent', () => {
    expect(priceFromCostAndMarkup(100, 30)).toBe(130);
    expect(priceFromCostAndMarkup(32.07, 30)).toBe(41.69);
    expect(priceFromCostAndMarkup(100, 0)).toBe(100);
    expect(priceFromCostAndMarkup(100, 10)).toBe(110);
    expect(priceFromCostAndMarkup('13.92', 30)).toBe(18.1);
  });

  test('does not price a bid line when the cost or markup cannot be used', () => {
    expect(priceFromCostAndMarkup('', 30)).toBeNull();
    expect(priceFromCostAndMarkup(null, 30)).toBeNull();
    expect(priceFromCostAndMarkup(100, -1)).toBeNull();
  });
});
