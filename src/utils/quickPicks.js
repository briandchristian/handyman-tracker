/**
 * A quick pick is a part saved from a job line.
 * Description, SKU, price (what you charge), and paid (what it cost) are kept.
 * Quantity stays on the job. Adding a pick starts that line at quantity 1
 * unless the blank starter line already has a quantity.
 * A pick already on the job shows that quantity and is not added again.
 * A reimbursable equipment line uses the same pick: paid is the cost,
 * and the price is what is sold to the principal.
 * A bid line uses the description and the paid cost. The bid markup sets the customer price.
 * Build a bid does the same: Paid is the cost, and the customer price is that cost plus 30%.
 * A blank Paid uses Price as the cost. Every part also stores labor hours.
 * Those hours times the company labor rate from Accounting are added to the customer price.
 * A blank bid line is filled, and a different
 * part gets another line. A part already on the bid shows that quantity
 * and is not added again. Quantity stays editable on the bid line.
 * The visible list keeps a dragged order. Lines with no saved position
 * stay in name order. The dropdown is always name order.
 * The Quick picks page edits this same list. Bids, jobs, and work orders read it.
 * A shelf item can become a quick pick: paid is the inventory cost, and the
 * price is that cost plus 30%. A quick pick can become an inventory record
 * with none on the shelf yet, so a part saved from a job can be stocked later.
 */

import { priceFromCostAndMarkup, priceFromPaid } from './linePrice.js';

export function normalizeQuickPick(input) {
  const description = String(input?.description || '').trim();
  const sku = String(input?.sku || '').trim();
  if (!description && !sku) {
    return { ok: false, error: 'Enter a description or SKU before saving a quick pick' };
  }
  const price = readMoney(input?.price, 'Price');
  if (!price.ok) return price;
  const paid = readMoney(input?.paid, 'Paid');
  if (!paid.ok) return paid;
  const laborHours = readMoney(input?.laborHours, 'Labor hours');
  if (!laborHours.ok) return laborHours;
  return {
    ok: true,
    value: {
      description,
      sku,
      price: price.value,
      paid: paid.value,
      laborHours: laborHours.value == null ? 0 : laborHours.value,
    },
  };
}

function storedMoney(value) {
  if (value === '' || value == null) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return amount;
}

/** Paid is the cost. When Paid is blank, Price is the cost. */
export function quickPickCost(pick) {
  const paid = storedMoney(pick?.paid);
  if (paid != null) return paid;
  return storedMoney(pick?.price);
}

/** What the customer pays for the part before labor: the cost plus 30%. */
export function quickPickCustomerPrice(pick) {
  const cost = quickPickCost(pick);
  if (cost == null) return null;
  return priceFromPaid(cost);
}

/** Labor hours on the part times the company labor rate from Accounting. */
export function quickPickLaborCharge(pick, laborRate) {
  const hours = storedMoney(pick?.laborHours);
  const rate = storedMoney(laborRate);
  if (hours == null || rate == null) return 0;
  return Math.round(hours * rate * 100) / 100;
}

/** Customer price plus labor. Null when the part has no cost. */
export function quickPickCharge(pick, laborRate) {
  const materials = quickPickCustomerPrice(pick);
  if (materials == null) return null;
  return Math.round((materials + quickPickLaborCharge(pick, laborRate)) * 100) / 100;
}

function readMoney(value, label) {
  if (value === '' || value == null) return { ok: true, value: null };
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) {
    return { ok: false, error: `${label} must be zero or more` };
  }
  return { ok: true, value: Math.round(amount * 100) / 100 };
}

/** Same SKU is the same part. Without a SKU, the description is the identity. */
export function matchingQuickPick(list, value) {
  const items = Array.isArray(list) ? list : [];
  const sku = String(value?.sku || '').trim().toLowerCase();
  if (sku) {
    return items.find((item) => String(item.sku || '').trim().toLowerCase() === sku) || null;
  }
  const description = String(value?.description || '').trim().toLowerCase();
  return items.find((item) => (
    !String(item.sku || '').trim()
    && String(item.description || '').trim().toLowerCase() === description
  )) || null;
}

export function compareQuickPicks(a, b) {
  const description = String(a?.description || '').localeCompare(String(b?.description || ''), undefined, { sensitivity: 'base' });
  if (description) return description;
  return String(a?.sku || '').localeCompare(String(b?.sku || ''), undefined, { sensitivity: 'base' });
}

function savedOrder(pick) {
  return typeof pick?.sortOrder === 'number' && Number.isFinite(pick.sortOrder)
    ? pick.sortOrder
    : Number.POSITIVE_INFINITY;
}

/** Dragged positions first. A line that has never been placed stays in name order after those. */
export function orderQuickPicks(list) {
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
    const order = savedOrder(a) - savedOrder(b);
    if (order) return order;
    return compareQuickPicks(a, b);
  });
}

/** Place one line above or below another and number the list from the top. */
export function moveQuickPick(list, fromId, toId, place) {
  const items = orderQuickPicks(list);
  const fromIndex = items.findIndex((item) => String(item._id) === String(fromId));
  const toIndex = items.findIndex((item) => String(item._id) === String(toId));
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return items;
  const next = items.slice();
  const [moved] = next.splice(fromIndex, 1);
  let insertAt = next.findIndex((item) => String(item._id) === String(toId));
  if (place === 'below') insertAt += 1;
  next.splice(insertAt, 0, moved);
  return next.map((item, index) => ({ ...item, sortOrder: index }));
}

const dollars = (value) => `$${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function quickPickLabel(pick) {
  const name = [pick?.description, pick?.sku].map((part) => String(part || '').trim()).filter(Boolean).join(' · ');
  const price = pick?.price == null || pick?.price === '' ? '' : dollars(pick.price);
  const paid = pick?.paid == null || pick?.paid === '' ? '' : `paid ${dollars(pick.paid)}`;
  return [name, price, paid].filter(Boolean).join(' · ');
}

/**
 * Match a quick pick to a stocked part.
 * missing: no inventory item yet. out: the item exists and none are on hand.
 * in: at least one is on the shelf.
 */
export function quickPickStock(pick, items = []) {
  const list = Array.isArray(items) ? items : [];
  const sku = String(pick?.sku || '').trim().toLowerCase();
  const description = String(pick?.description || '').trim().toLowerCase();
  const item = sku
    ? list.find((row) => String(row?.sku || '').trim().toLowerCase() === sku) || null
    : list.find((row) => (
      !String(row?.sku || '').trim()
      && String(row?.name || '').trim().toLowerCase() === description
    )) || null;
  if (!item) return { status: 'missing', onHand: 0, item: null };
  const onHand = Math.max(0, Number(item.currentStock) || 0);
  if (onHand <= 0) return { status: 'out', onHand: 0, item };
  return { status: 'in', onHand, item };
}

/** Shelf cost becomes Paid. The charge is that cost plus 30%. */
export function quickPickFromInventory(item) {
  const description = String(item?.name || item?.description || '').trim();
  const sku = String(item?.sku || '').trim();
  const raw = item?.lastPrice;
  const known = !(raw === '' || raw == null) && Number.isFinite(Number(raw)) && Number(raw) >= 0;
  if (!known) return { description, sku, price: '', paid: '' };
  const paid = Math.round(Number(raw) * 100) / 100;
  const price = priceFromPaid(paid);
  return { description, sku, price: price == null ? '' : price, paid };
}

/** Same record the job list creates when a quick pick is not on the shelf yet. */
export function inventoryRecordFromQuickPick(pick) {
  return {
    name: String(pick?.description || pick?.sku || '').trim(),
    sku: String(pick?.sku || '').trim(),
    description: pick?.description || '',
    currentStock: 0,
    lastPrice: Number(pick?.paid) || 0,
    unit: 'each',
  };
}

/** The shelf item is already a quick pick when the SKU matches, or the name matches a pick with no SKU. */
export function inventoryOnQuickPickList(item, picks) {
  return matchingQuickPick(picks, {
    description: String(item?.name || '').trim(),
    sku: String(item?.sku || '').trim(),
  });
}

/** Quick picks that still need an inventory record. */
export function picksMissingFromInventory(picks, items) {
  const shelf = Array.isArray(items) ? items : [];
  return (Array.isArray(picks) ? picks : []).filter((pick) => quickPickStock(pick, shelf).status === 'missing');
}

function readAddQuantity(quantity) {
  if (quantity === '' || quantity == null) return 1;
  const amount = Number(quantity);
  if (!Number.isFinite(amount) || amount <= 0) return 1;
  return Math.round(amount * 100) / 100;
}

function readSetQuantity(quantity) {
  if (quantity === '' || quantity == null) return null;
  const amount = Number(quantity);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 100) / 100;
}

/**
 * Not in inventory: create the shelf record.
 * Out of stock: the record exists, so add a quantity onto it.
 * In stock: the job list stops here. The admin list uses inventoryQuantityChange.
 */
export function inventoryAddForPick(pick, items, quantity) {
  const stock = quickPickStock(pick, items);
  if (stock.status === 'missing') {
    return { kind: 'create', body: inventoryRecordFromQuickPick(pick) };
  }
  if (stock.status === 'out' && stock.item?._id) {
    return {
      kind: 'stock',
      itemId: String(stock.item._id),
      body: {
        type: 'add',
        quantity: readAddQuantity(quantity),
        reason: 'Added from quick picks',
      },
    };
  }
  return null;
}

/**
 * The shelf record already exists, including when units are already on hand.
 * add puts the typed quantity on top of the count.
 * set replaces the count, so a wrong quantity can be corrected. Blank or negative is refused. Zero is allowed.
 */
export function inventoryQuantityChange(pick, items, quantity, mode = 'add') {
  const stock = quickPickStock(pick, items);
  if (!stock.item?._id) return null;
  const set = mode === 'set';
  const amount = set ? readSetQuantity(quantity) : readAddQuantity(quantity);
  if (set && amount == null) return null;
  return {
    kind: 'stock',
    itemId: String(stock.item._id),
    body: {
      type: set ? 'set' : 'add',
      quantity: amount,
      reason: set ? 'Corrected from quick picks' : 'Added from quick picks',
    },
  };
}

function samePart(pick, line) {
  const sku = String(pick?.sku || '').trim().toLowerCase();
  const lineSku = String(line?.sku || '').trim().toLowerCase();
  if (sku || lineSku) return Boolean(sku) && sku === lineSku;
  const description = String(pick?.description || '').trim().toLowerCase();
  const lineDescription = String(line?.description || '').trim().toLowerCase();
  return Boolean(description) && description === lineDescription;
}

function sameBidPart(pick, line) {
  const description = String(pick?.description || '').trim().toLowerCase();
  const sku = String(pick?.sku || '').trim().toLowerCase();
  const lineDescription = String(line?.description || '').trim().toLowerCase();
  if (!lineDescription) return false;
  if (description) return lineDescription === description;
  return Boolean(sku) && lineDescription === sku;
}

/** How many of this pick are already lines. place "bid" matches the quote description. */
export function quickPickUsage(pick, lines = [], options = {}) {
  const onBid = options?.place === 'bid';
  const matches = onBid ? sameBidPart : samePart;
  const quantity = (Array.isArray(lines) ? lines : []).reduce((sum, line) => {
    if (!matches(pick, line)) return sum;
    const amount = Number(line?.quantity);
    return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
  }, 0);
  const counted = Math.round(quantity * 100) / 100;
  const where = onBid ? 'On this bid' : 'On this job';
  return {
    used: counted > 0,
    quantity: counted,
    cue: counted > 0 ? `${where}, ${counted}` : '',
  };
}

/** Cue after lines already on this job have claimed some of the on-hand quantity. */
export function quickPickAvailability(pick, items = [], reserved = 0) {
  const stock = quickPickStock(pick, items);
  if (stock.status === 'missing') return { ...stock, available: 0, cue: 'Not in inventory' };
  const available = Math.max(0, stock.onHand - (Number(reserved) || 0));
  if (available <= 0) return { ...stock, available: 0, cue: 'Out of stock' };
  return { ...stock, available, cue: `In stock, ${available} on hand` };
}

export function lineFromQuickPick(pick) {
  return {
    description: pick?.description || '',
    sku: pick?.sku || '',
    quantity: 1,
    price: pick?.price ?? '',
    paid: pick?.paid ?? '',
  };
}

function blankIdentity(line) {
  return !String(line?.description || '').trim()
    && !String(line?.sku || '').trim()
    && (line?.price === '' || line?.price == null)
    && (line?.paid === '' || line?.paid == null);
}

/** Fill the empty starter line, or add another line when the job already has parts. */
export function applyQuickPick(lines, pick) {
  const next = lineFromQuickPick(pick);
  const current = Array.isArray(lines) && lines.length ? lines : [];
  if (current.length === 1 && blankIdentity(current[0])) {
    const quantity = current[0].quantity;
    return [{
      ...next,
      quantity: quantity === '' || quantity == null ? 1 : quantity,
    }];
  }
  return [...current, next];
}

/** The pick's paid amount is the bid cost. The bid markup is the customer price. */
export function bidLineFromQuickPick(pick, markupPercent = 30) {
  const description = String(pick?.description || '').trim() || String(pick?.sku || '').trim();
  const paid = pick?.paid == null || pick?.paid === '' ? '' : pick.paid;
  const price = priceFromCostAndMarkup(paid, markupPercent);
  return {
    description,
    quantity: 1,
    paid,
    estimate: price == null ? '' : price,
  };
}

function blankBidLine(line) {
  return !String(line?.description || '').trim()
    && (line?.estimate === '' || line?.estimate == null)
    && (line?.paid === '' || line?.paid == null);
}

/** Fill the empty bid line, or add a different part. A part already on the bid stays put. */
export function applyQuickPickToBid(lines, pick, markupPercent = 30) {
  const next = bidLineFromQuickPick(pick, markupPercent);
  const current = Array.isArray(lines) && lines.length ? lines : [];
  if (quickPickUsage(pick, current, { place: 'bid' }).used) return current;
  if (current.length === 1 && blankBidLine(current[0])) {
    const quantity = current[0].quantity;
    return [{
      ...next,
      quantity: quantity === '' || quantity == null ? 1 : quantity,
    }];
  }
  return [...current, next];
}

/** Paid on the pick is the equipment cost. The pick's price is what is sold. */
export function equipmentLineFromQuickPick(pick) {
  return {
    description: pick?.description || '',
    sku: pick?.sku || '',
    quantity: 1,
    cost: pick?.paid ?? '',
    sold: pick?.price ?? '',
    reimbursable: true,
  };
}

function blankEquipment(line) {
  return !String(line?.description || '').trim()
    && !String(line?.sku || '').trim()
    && (line?.cost === '' || line?.cost == null)
    && (line?.sold === '' || line?.sold == null);
}

/** Fill the empty equipment line, or add another line when one is already entered. */
export function applyQuickPickToEquipment(lines, pick) {
  const next = equipmentLineFromQuickPick(pick);
  const current = Array.isArray(lines) && lines.length ? lines : [];
  if (current.length === 1 && blankEquipment(current[0])) {
    const quantity = current[0].quantity;
    return [{
      ...next,
      quantity: quantity === '' || quantity == null ? 1 : quantity,
      reimbursable: current[0].reimbursable !== false,
    }];
  }
  return [...current, next];
}
