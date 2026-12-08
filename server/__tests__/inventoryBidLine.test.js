/**
 * Adding an inventory item onto a bid from the inventory page.
 * The part becomes a quote line. Cost is the shelf price. The bid's markup
 * is the customer price. The shelf count does not change, because a quote
 * has not used the part.
 */

import { bidWithInventoryLine, lineForInventoryOnBid } from '../lib/inventoryBidLine.js';

const switchItem = {
  _id: '507f1f77bcf86cd799439011',
  name: 'Switch',
  sku: 'SW-1',
  currentStock: 4,
  lastPrice: 180,
};

describe('lineForInventoryOnBid', () => {
  test('prices the quote from the shelf cost and the bid markup', () => {
    const built = lineForInventoryOnBid(switchItem, { quantity: 2, markupPercent: 30 });
    expect(built.line).toEqual({
      description: 'Switch',
      sku: 'SW-1',
      quantity: 2,
      paid: 180,
      estimate: 234,
    });
    expect(built.line.inventoryDisposition).toBeUndefined();
    expect(built.line.inventoryItemId).toBeUndefined();
  });

  test('uses the starting 30% markup when the bid has none', () => {
    const built = lineForInventoryOnBid(switchItem, { quantity: 1 });
    expect(built.line.estimate).toBe(234);
    expect(built.line.paid).toBe(180);
  });

  test('charges the cost when the bid markup is zero', () => {
    const built = lineForInventoryOnBid(switchItem, { quantity: 1, markupPercent: 0 });
    expect(built.line.estimate).toBe(180);
  });

  test('quotes a part that is not on the shelf', () => {
    const built = lineForInventoryOnBid(
      { ...switchItem, currentStock: 0 },
      { quantity: 3, markupPercent: 30 }
    );
    expect(built.line.quantity).toBe(3);
    expect(built.line.paid).toBe(180);
    expect(built.line.estimate).toBe(234);
  });

  test('quotes more than the shelf holds', () => {
    const built = lineForInventoryOnBid(switchItem, { quantity: 9, markupPercent: 30 });
    expect(built.error).toBeUndefined();
    expect(built.line.quantity).toBe(9);
  });

  test('adds a part that has no cost yet without inventing a price', () => {
    const built = lineForInventoryOnBid(
      { name: 'Relay', sku: 'RL-1', currentStock: 2 },
      { quantity: 1, markupPercent: 30 }
    );
    expect(built.line).toEqual({
      description: 'Relay',
      sku: 'RL-1',
      quantity: 1,
      estimate: 0,
    });
    expect(built.line.paid).toBeUndefined();
  });

  test('requires a quantity greater than zero', () => {
    expect(lineForInventoryOnBid(switchItem, { quantity: 0, markupPercent: 30 }).error)
      .toBe('Quantity must be greater than zero');
  });

  test('requires a name or a part number', () => {
    expect(lineForInventoryOnBid({ currentStock: 1, lastPrice: 10 }, { quantity: 1 }).error)
      .toBe('Item name is required');
  });
});

describe('bidWithInventoryLine', () => {
  test('adds the part price to the lines and to a hand-typed quote', () => {
    const built = lineForInventoryOnBid(switchItem, { quantity: 1, markupPercent: 30 });
    const next = bidWithInventoryLine({
      quotedAmount: 9100,
      lines: [{ description: 'Camera', quantity: 4, estimate: 1800 }],
    }, built.line);
    expect(next.lines).toHaveLength(2);
    expect(next.lines[1]).toEqual(built.line);
    expect(next.linesTotal).toBe(7434);
    expect(next.quotedAmount).toBe(9334);
  });

  test('keeps the lines already on the bid', () => {
    const next = bidWithInventoryLine({
      quotedAmount: 85,
      lines: [{ description: 'Keypad', quantity: 1, paid: 40, estimate: 85, sku: 'KP-1' }],
    }, { description: 'Switch', sku: 'SW-1', quantity: 1, paid: 180, estimate: 234 });
    expect(next.lines[0]).toEqual({
      description: 'Keypad',
      sku: 'KP-1',
      quantity: 1,
      paid: 40,
      estimate: 85,
    });
  });
});
