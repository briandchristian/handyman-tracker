/**
 * Quick picks reuse a job line's description, SKU, price, and paid amount.
 * Quantity is chosen on the job, not stored on the pick.
 * A bid line takes the description and the paid cost. The bid markup sets the customer price.
 * A blank bid line is filled. A different part gets another line.
 * A part already on the bid is counted and is not added again.
 */

import { priceFromPaid } from '../linePrice.js';
import {
  applyQuickPick,
  applyQuickPickToBid,
  applyQuickPickToEquipment,
  moveQuickPick,
  orderQuickPicks,
  compareQuickPicks,
  inventoryAddForPick,
  inventoryQuantityChange,
  inventoryOnQuickPickList,
  inventoryRecordFromQuickPick,
  matchingQuickPick,
  normalizeQuickPick,
  picksMissingFromInventory,
  quickPickFromInventory,
  quickPickAvailability,
  quickPickCharge,
  quickPickCustomerPrice,
  quickPickLabel,
  quickPickLaborCharge,
  quickPickStock,
  quickPickUsage,
} from '../quickPicks';

describe('quick picks', () => {
  test('keeps description, SKU, price, and paid from a job line', () => {
    expect(normalizeQuickPick({
      description: '  Door contact ',
      sku: ' DC-1 ',
      price: '32.5',
      paid: 13.926,
    })).toEqual({
      ok: true,
      value: { description: 'Door contact', sku: 'DC-1', price: 32.5, paid: 13.93, laborHours: 0 },
    });
  });

  test('keeps the labor hours entered for a part', () => {
    expect(normalizeQuickPick({ description: 'Door contact', laborHours: '0.5' }).value.laborHours).toBe(0.5);
    expect(normalizeQuickPick({ description: 'Door contact', laborHours: '' }).value.laborHours).toBe(0);
    expect(normalizeQuickPick({ sku: 'DC-1', laborHours: -1 }).error).toBe('Labor hours must be zero or more');
  });

  test('the customer price is the cost plus 30 percent, and labor uses the company rate', () => {
    expect(quickPickCustomerPrice({ price: 32.5, paid: 13 })).toBe(priceFromPaid(13));
    expect(quickPickCustomerPrice({ price: 10, paid: '' })).toBe(priceFromPaid(10));
    expect(quickPickCustomerPrice({ price: '', paid: '' })).toBeNull();
    expect(quickPickLaborCharge({ laborHours: 0.5 }, 120)).toBe(60);
    expect(quickPickLaborCharge({ laborHours: 0.5 }, 0)).toBe(0);
    expect(quickPickCharge({ price: 32.5, paid: 13, laborHours: 0.5 }, 120)).toBe(priceFromPaid(13) + 60);
  });

  test('allows a blank paid amount and a zero price', () => {
    expect(normalizeQuickPick({ description: 'Labor trip', sku: '', price: 0, paid: '' }).value).toEqual({
      description: 'Labor trip',
      sku: '',
      price: 0,
      paid: null,
      laborHours: 0,
    });
  });

  test('requires a description or a SKU', () => {
    expect(normalizeQuickPick({ description: '  ', sku: '', price: 10 })).toEqual({
      ok: false,
      error: 'Enter a description or SKU before saving a quick pick',
    });
  });

  test('rejects a negative price or paid amount', () => {
    expect(normalizeQuickPick({ description: 'Relay', price: -1 }).ok).toBe(false);
    expect(normalizeQuickPick({ sku: 'RL-1', paid: -0.01 }).error).toBe('Paid must be zero or more');
  });

  test('matches an existing part by SKU regardless of letter case', () => {
    const saved = [{ _id: 'qp1', description: 'Door contact', sku: 'DC-1', price: 32, paid: 14 }];
    expect(matchingQuickPick(saved, { description: 'Contact', sku: 'dc-1' })?._id).toBe('qp1');
  });

  test('matches a description only when the saved part has no SKU', () => {
    const saved = [
      { _id: 'sku', description: 'Service call', sku: 'SVC', price: 85, paid: null },
      { _id: 'plain', description: 'Service call', sku: '', price: 85, paid: null },
    ];
    expect(matchingQuickPick(saved, { description: 'service call', sku: '' })?._id).toBe('plain');
  });

  test('builds a quick pick from an inventory item using cost plus 30 percent', () => {
    expect(quickPickFromInventory({
      name: 'Door contact',
      sku: 'DC-1',
      lastPrice: 13.92,
      currentStock: 4,
    })).toEqual({
      description: 'Door contact',
      sku: 'DC-1',
      price: 18.1,
      paid: 13.92,
    });
    expect(quickPickFromInventory({ name: 'Scrap', sku: '', lastPrice: 0 })).toEqual({
      description: 'Scrap',
      sku: '',
      price: 0,
      paid: 0,
    });
    expect(quickPickFromInventory({ name: 'Unpriced', sku: 'UP-1' })).toEqual({
      description: 'Unpriced',
      sku: 'UP-1',
      price: '',
      paid: '',
    });
  });

  test('builds an inventory record from a quick pick with none on the shelf', () => {
    expect(inventoryRecordFromQuickPick({
      description: 'Switch',
      sku: 'SW-1',
      price: 500,
      paid: 180,
    })).toEqual({
      name: 'Switch',
      sku: 'SW-1',
      description: 'Switch',
      currentStock: 0,
      lastPrice: 180,
      unit: 'each',
    });
  });

  test('adds a quantity to an out-of-stock shelf item and creates a record when none exists', () => {
    const shelf = [{ _id: 'i1', name: 'Relay', sku: 'RL-1', currentStock: 0 }];
    const relay = { description: 'Relay', sku: 'RL-1', paid: 22 };
    expect(inventoryAddForPick(relay, shelf)).toEqual({
      kind: 'stock',
      itemId: 'i1',
      body: { type: 'add', quantity: 1, reason: 'Added from quick picks' },
    });
    expect(inventoryAddForPick(relay, shelf, 4).body.quantity).toBe(4);
    expect(inventoryAddForPick({ description: 'Keypad', sku: 'KP-1', paid: 40 }, shelf)).toEqual({
      kind: 'create',
      body: {
        name: 'Keypad',
        sku: 'KP-1',
        description: 'Keypad',
        currentStock: 0,
        lastPrice: 40,
        unit: 'each',
      },
    });
    expect(inventoryAddForPick(
      { description: 'Contact', sku: 'DC-1' },
      [{ _id: 's', name: 'Contact', sku: 'DC-1', currentStock: 4 }],
    )).toBeNull();
  });

  test('keeps a quantity change available after the part is already in stock', () => {
    const shelf = [{ _id: 'i1', name: 'Relay', sku: 'RL-1', currentStock: 3 }];
    const relay = { description: 'Relay', sku: 'RL-1', paid: 22 };
    expect(inventoryQuantityChange(relay, shelf, 2, 'add')).toEqual({
      kind: 'stock',
      itemId: 'i1',
      body: { type: 'add', quantity: 2, reason: 'Added from quick picks' },
    });
    expect(inventoryQuantityChange(relay, shelf, 1, 'set')).toEqual({
      kind: 'stock',
      itemId: 'i1',
      body: { type: 'set', quantity: 1, reason: 'Corrected from quick picks' },
    });
    expect(inventoryQuantityChange(relay, shelf, 0, 'set').body.quantity).toBe(0);
    expect(inventoryQuantityChange(relay, shelf, '', 'set')).toBeNull();
    expect(inventoryQuantityChange(relay, shelf, -1, 'set')).toBeNull();
    expect(inventoryQuantityChange({ description: 'New', sku: 'NEW' }, shelf, 1, 'add')).toBeNull();
  });

  test('knows which shelf items are already quick picks and which picks are not on the shelf', () => {
    const picks = [{ _id: 'qp1', description: 'Door contact', sku: 'DC-1' }];
    const items = [
      { _id: 'i1', name: 'Door contact', sku: 'DC-1', currentStock: 4 },
      { _id: 'i2', name: 'Keypad', sku: 'KP-9', currentStock: 2, lastPrice: 80 },
    ];
    expect(inventoryOnQuickPickList(items[0], picks)?._id).toBe('qp1');
    expect(inventoryOnQuickPickList(items[1], picks)).toBeNull();
    expect(picksMissingFromInventory(picks, items)).toEqual([]);
    expect(picksMissingFromInventory(
      [...picks, { _id: 'qp2', description: 'Relay', sku: 'RL-1' }],
      items,
    ).map((pick) => pick._id)).toEqual(['qp2']);
  });

  test('labels a pick with the charge and the cost', () => {
    expect(quickPickLabel({ description: 'Switch', sku: 'SW-1', price: 500, paid: 180 }))
      .toBe('Switch · SW-1 · $500.00 · paid $180.00');
  });

  test('keeps a saved list order and falls back to name when a line has none', () => {
    const ordered = orderQuickPicks([
      { _id: 'sw', description: 'Switch', sku: 'SW-1' },
      { _id: 'rl', description: 'Relay', sku: 'RL-1', sortOrder: 1 },
      { _id: 'dc', description: 'Contact', sku: 'DC-1', sortOrder: 0 },
    ]);
    expect(ordered.map((pick) => pick._id)).toEqual(['dc', 'rl', 'sw']);
  });

  test('moves a quick pick above or below another line', () => {
    const picks = [
      { _id: 'sw', description: 'Switch', sortOrder: 0 },
      { _id: 'rl', description: 'Relay', sortOrder: 1 },
      { _id: 'dc', description: 'Contact', sortOrder: 2 },
    ];
    expect(moveQuickPick(picks, 'dc', 'sw', 'above').map((pick) => pick._id)).toEqual(['dc', 'sw', 'rl']);
    expect(moveQuickPick(picks, 'sw', 'rl', 'below').map((pick) => pick._id)).toEqual(['rl', 'sw', 'dc']);
    expect(moveQuickPick(picks, 'sw', 'sw', 'below').map((pick) => pick._id)).toEqual(['sw', 'rl', 'dc']);
  });

  test('sorts picks by description, then SKU', () => {
    const picks = [
      { description: 'Switch', sku: 'SW-2' },
      { description: 'relay', sku: 'RL-1' },
      { description: 'Switch', sku: 'SW-1' },
    ];
    expect([...picks].sort(compareQuickPicks).map((pick) => pick.sku)).toEqual(['RL-1', 'SW-1', 'SW-2']);
  });

  test('fills the blank starter line and keeps a quantity already typed there', () => {
    expect(applyQuickPick(
      [{ description: '', sku: '', quantity: 3, price: '', paid: '' }],
      { description: 'Switch', sku: 'SW-1', price: 500, paid: 180 },
    )).toEqual([
      { description: 'Switch', sku: 'SW-1', quantity: 3, price: 500, paid: 180 },
    ]);
  });

  test('says a quick pick is missing until an inventory item exists', () => {
    expect(quickPickStock({ description: 'Switch', sku: 'SW-1' }, [])).toEqual({
      status: 'missing',
      onHand: 0,
      item: null,
    });
  });

  test('marks an inventory item with nothing on hand as out of stock', () => {
    const item = { _id: 'item1', name: 'Switch', sku: 'SW-1', currentStock: 0 };
    expect(quickPickStock({ description: 'Switch', sku: 'sw-1' }, [item])).toEqual({
      status: 'out',
      onHand: 0,
      item,
    });
  });

  test('marks stock on hand and reduces it by quantities already chosen on the job', () => {
    const item = { _id: 'item1', name: 'Switch', sku: 'SW-1', currentStock: 4 };
    expect(quickPickAvailability({ sku: 'SW-1' }, [item], 1)).toEqual({
      status: 'in',
      onHand: 4,
      item,
      available: 3,
      cue: 'In stock, 3 on hand',
    });
    expect(quickPickAvailability({ sku: 'SW-1' }, [item], 4).cue).toBe('Out of stock');
  });

  test('fills a blank reimbursable equipment line from a quick pick', () => {
    expect(applyQuickPickToEquipment(
      [{ description: '', sku: '', quantity: 2, cost: '', sold: '', reimbursable: true }],
      { description: 'Door contact', sku: 'DC-1', price: 32.5, paid: 13.92 },
    )).toEqual([
      {
        description: 'Door contact',
        sku: 'DC-1',
        quantity: 2,
        cost: 13.92,
        sold: 32.5,
        reimbursable: true,
      },
    ]);
  });

  test('keeps an equipment line that is not reimbursable when the starter line was unchecked', () => {
    expect(applyQuickPickToEquipment(
      [{ description: '', sku: '', quantity: '', cost: '', sold: '', reimbursable: false }],
      { description: 'Door contact', sku: 'DC-1', price: null, paid: null },
    )[0]).toMatchObject({ cost: '', sold: '', reimbursable: false, quantity: 1 });
  });

  test('adds another equipment line when reimbursable equipment is already entered', () => {
    const lines = applyQuickPickToEquipment(
      [{ description: 'Motion', sku: '', quantity: 1, cost: 18, sold: '', reimbursable: true }],
      { description: 'Door contact', sku: 'DC-1', price: 32.5, paid: 13.92 },
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]).toEqual({
      description: 'Door contact',
      sku: 'DC-1',
      quantity: 1,
      cost: 13.92,
      sold: 32.5,
      reimbursable: true,
    });
  });

  test('fills a blank bid line with the paid cost and the markup price', () => {
    expect(applyQuickPickToBid(
      [{ description: '', quantity: 4, estimate: '', paid: '' }],
      { description: 'Switch', sku: 'SW-1', price: 500, paid: 180 },
      30,
    )).toEqual([
      { description: 'Switch', quantity: 4, paid: 180, estimate: 234 },
    ]);
  });

  test('uses the SKU as the bid description when the pick has no description', () => {
    expect(applyQuickPickToBid(
      [{ description: '', quantity: '', estimate: '', paid: '' }],
      { description: '', sku: 'SW-1', price: null, paid: 12 },
      30,
    )).toEqual([
      { description: 'SW-1', quantity: 1, paid: 12, estimate: 15.6 },
    ]);
  });

  test('adds another bid line when the quote already has a part', () => {
    const lines = applyQuickPickToBid(
      [{ description: 'Keypad', quantity: 1, estimate: 85, paid: '' }],
      { description: 'Switch', sku: 'SW-1', price: 500, paid: 180 },
      30,
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]).toEqual({ description: 'Switch', quantity: 1, paid: 180, estimate: 234 });
  });

  test('adds a new line when the job already has a part', () => {
    const lines = applyQuickPick(
      [{ description: 'Keypad', sku: '', quantity: 1, price: 85, paid: '' }],
      { description: 'Switch', sku: 'SW-1', price: 500, paid: null },
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]).toEqual({ description: 'Switch', sku: 'SW-1', quantity: 1, price: 500, paid: '' });
  });

  test('counts how many of a quick pick are already on the job', () => {
    const lines = [
      { description: 'Switch', sku: 'SW-1', quantity: 2 },
      { description: 'Extra switch', sku: 'sw-1', quantity: '3' },
      { description: 'Keypad', sku: 'KP-1', quantity: 1 },
      { description: 'Trip', sku: '', quantity: 4 },
    ];
    expect(quickPickUsage({ description: 'Switch', sku: 'SW-1' }, lines)).toEqual({
      used: true,
      quantity: 5,
      cue: 'On this job, 5',
    });
    expect(quickPickUsage({ description: 'Trip', sku: '' }, lines)).toEqual({
      used: true,
      quantity: 4,
      cue: 'On this job, 4',
    });
    expect(quickPickUsage({ description: 'Panel', sku: 'PN-1' }, lines)).toEqual({
      used: false,
      quantity: 0,
      cue: '',
    });
    expect(quickPickUsage({ description: 'Switch', sku: 'SW-1' }, [
      { description: 'Switch', sku: 'SW-1', quantity: '' },
    ]).used).toBe(false);
  });

  test('counts a quick pick already on a bid and does not add that part again', () => {
    const lines = [
      { description: 'Switch', quantity: 2, estimate: 500 },
      { description: 'Keypad', quantity: 1, estimate: 85 },
    ];
    expect(quickPickUsage(
      { description: 'Switch', sku: 'SW-1' },
      lines,
      { place: 'bid' },
    )).toEqual({
      used: true,
      quantity: 2,
      cue: 'On this bid, 2',
    });
    expect(quickPickUsage(
      { description: '', sku: 'SW-1' },
      [{ description: 'SW-1', quantity: 4, estimate: '' }],
      { place: 'bid' },
    ).cue).toBe('On this bid, 4');
    expect(applyQuickPickToBid(lines, { description: 'Switch', sku: 'SW-1', price: 500 })).toBe(lines);
  });
});
