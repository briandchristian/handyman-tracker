/**
 * Tax and shipping on a purchase order are not job cost until they are spread.
 * The spread follows each line's extended cost and does not change the supplier bill.
 */

import { applyLandedCostToLines, landedCostShares } from '../lib/landedCost.js';

describe('landed cost', () => {
  test('splits tax and shipping onto each unit and gives leftover cents to the last line', () => {
    const shares = landedCostShares([
      { sku: 'DOME-200', quantity: 2, unitPrice: 95 },
      { sku: 'PANEL-4', quantity: 1, unitPrice: 210 },
    ], { tax: 32, shipping: 18 });

    expect(shares.map((share) => share.share)).toEqual([23.75, 26.25]);
    expect(shares.map((share) => share.perUnit)).toEqual([11.88, 26.25]);
    expect(shares.map((share) => share.landedUnit)).toEqual([106.88, 236.25]);
    expect(shares.reduce((sum, share) => sum + share.share, 0)).toBe(50);
  });

  test('puts the whole extra on one line and ignores blank or negative freight', () => {
    expect(landedCostShares(
      [{ sku: 'DOME-200', quantity: 2, unitPrice: 95 }],
      { tax: 32, shipping: 18 },
    )).toEqual([
      expect.objectContaining({ perUnit: 25, landedUnit: 120, share: 50 }),
    ]);
    expect(landedCostShares(
      [{ sku: 'DOME-200', quantity: 2, unitPrice: 95 }],
      { tax: -5, shipping: '' },
    )[0].perUnit).toBe(0);
  });

  test('raises job lines that still carry the supplier unit price and leaves other costs alone', () => {
    const shares = landedCostShares(
      [{ sku: 'DOME-200', quantity: 2, unitPrice: 95 }],
      { tax: 32, shipping: 18 },
    );
    const applied = applyLandedCostToLines([
      { description: 'Dome', sku: 'DOME-200', quantity: 2, price: 180, paid: 95 },
      { description: 'Already landed', sku: 'DOME-200', quantity: 1, price: 180, paid: 120 },
      { description: 'Permit', quantity: 1, price: 25 },
    ], shares);

    expect(applied.updated).toBe(1);
    expect(applied.lines[0].paid).toBe(120);
    expect(applied.lines[1].paid).toBe(120);
    expect(applied.lines[2].paid).toBeUndefined();
  });
});
