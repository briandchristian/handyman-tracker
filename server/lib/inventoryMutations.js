/**
 * Inventory writes shared by purchase orders, job lines, and the inventory screen.
 * Stock changes record a movement. A duplicate SKU is a conflict, not a second item.
 */
import mongoose from 'mongoose';

import { applyStockChange, isDuplicateKeyError, normalizeSku } from './inventoryStock.js';
import { syncPartLines } from './jobParts.js';
import { stockStillOwed, syncServiceJobInventory } from './jobLineInventory.js';
import { InventoryItem, InventoryMovement } from '../models/index.js';

// ===== INVENTORY ROUTES =====

/** Normalize client body so ObjectId fields don’t use "" (cast error aborts the whole update). */
export function inventoryPayloadFromBody(body) {
  const supplierRaw = body.preferredSupplier;
  const preferredSupplier =
    supplierRaw != null && String(supplierRaw).trim() !== '' ? supplierRaw : null;

  const stockRaw = body.currentStock;
  const currentStock =
    stockRaw === undefined || stockRaw === null || stockRaw === ''
      ? 0
      : Number(stockRaw);

  return {
    name: String(body.name ?? '').trim(),
    sku: normalizeSku(body.sku),
    supplierPartNumber: String(body.supplierPartNumber ?? '').trim(),
    description: body.description != null ? String(body.description) : '',
    category: body.category != null ? String(body.category) : '',
    currentStock,
    unit: body.unit != null ? String(body.unit) : 'each',
    parLevel: Math.max(0, Number(body.parLevel) || 0),
    lastPrice: Math.max(0, Number(body.lastPrice) || 0),
    autoReorder: Boolean(body.autoReorder),
    preferredSupplier,
  };
}

export function priceChangeFromBody(change) {
  if (!change || typeof change !== 'object') return null;
  const previousPrice = Number(change.previousPrice);
  const newPrice = Number(change.newPrice);
  if (!Number.isFinite(previousPrice) || previousPrice < 0) return null;
  if (!Number.isFinite(newPrice) || newPrice < 0) return null;
  const updatedAt = change.updatedAt ? new Date(change.updatedAt) : new Date();
  if (Number.isNaN(updatedAt.getTime())) return null;
  const roundedPrevious = Math.round(previousPrice * 100) / 100;
  const roundedNext = Math.round(newPrice * 100) / 100;
  const changeAmount = Math.round((roundedNext - roundedPrevious) * 100) / 100;
  const changePercent = roundedPrevious > 0
    ? Math.round(((changeAmount / roundedPrevious) * 100) * 100) / 100
    : null;
  return {
    previousPrice: roundedPrevious,
    newPrice: roundedNext,
    changeAmount,
    changePercent,
    updatedAt,
  };
}

export function adiQuoteFromBody(quote) {
  if (!quote || typeof quote !== 'object') return null;
  return {
    itemNumber: String(quote.itemNumber || ''),
    itemPrice: String(quote.itemPrice || ''),
    allowedToBuy: String(quote.allowedToBuy || ''),
    nationalInventory: String(quote.nationalInventory || ''),
    saleStartDate: String(quote.saleStartDate || ''),
    saleEndDate: String(quote.saleEndDate || ''),
    returnMessage: String(quote.returnMessage || ''),
    checkedAt: quote.checkedAt ? new Date(quote.checkedAt) : new Date(),
  };
}

export async function ensureUniqueInventorySku(sku, excludeId) {
  if (!sku) return;
  const query = { sku };
  if (excludeId) query._id = { $ne: excludeId };
  const existing = await InventoryItem.findOne(query);
  if (existing) {
    const err = new Error('SKU already exists');
    err.statusCode = 409;
    throw err;
  }
}

export async function applyAndRecordStockMovement({
  item,
  type,
  quantity,
  reason = '',
  unitCost,
  unitPrice,
  source,
  userId,
}) {
  const result = applyStockChange(item.currentStock, { type, quantity });
  if (result.error) {
    const err = new Error(result.error);
    err.statusCode = 400;
    throw err;
  }

  item.currentStock = result.newStock;
  if (result.delta > 0) item.lastRestocked = new Date();
  if (
    type === 'receive' &&
    unitCost != null &&
    Number.isFinite(Number(unitCost)) &&
    Number(unitCost) >= 0
  ) {
    item.lastPrice = Number(unitCost);
  }
  await item.save();

  const movement = await InventoryMovement.create({
    itemId: item._id,
    sku: item.sku,
    type,
    quantity: Number(quantity),
    previousStock: result.previousStock,
    newStock: result.newStock,
    unitCost: unitCost != null ? Number(unitCost) : item.lastPrice,
    ...(unitPrice != null && unitPrice !== '' && Number.isFinite(Number(unitPrice))
      ? { unitPrice: Number(unitPrice) }
      : {}),
    reason: reason ? String(reason) : '',
    source: source || { kind: 'manual' },
    createdBy: userId,
  });

  return { item, movement };
}

export async function findOrCreatePartItem({ description, sku, paid, supplierId }) {
  const skuValue = normalizeSku(sku);
  const supplier = supplierId && mongoose.Types.ObjectId.isValid(String(supplierId)) ? supplierId : null;
  const assignSupplier = async (item) => {
    if (!supplier) return item;
    item.preferredSupplier = supplier;
    await item.save();
    return item;
  };
  if (skuValue) {
    const existing = await InventoryItem.findOne({ sku: skuValue });
    if (existing) return assignSupplier(existing);
    return InventoryItem.create({
      name: description || skuValue,
      sku: skuValue,
      currentStock: 0,
      lastPrice: Number(paid) || 0,
      ...(supplier ? { preferredSupplier: supplier } : {}),
    });
  }
  const name = String(description || '').trim();
  if (!name) return null;
  const named = await InventoryItem.find({ name });
  const unnamedSku = named.find((item) => !normalizeSku(item.sku));
  if (unnamedSku) return assignSupplier(unnamedSku);
  return InventoryItem.create({
    name,
    currentStock: 0,
    lastPrice: Number(paid) || 0,
    ...(supplier ? { preferredSupplier: supplier } : {}),
  });
}

export function syncJobParts({ previous, next, source, reason, userId }) {
  return syncPartLines({
    previous,
    next,
    source,
    reason,
    findOrCreate: findOrCreatePartItem,
    applyMovement: (movement) => applyAndRecordStockMovement({
      ...movement,
      userId,
    }),
  });
}

export async function repairKeptStock({ lines, source, reason, userId }) {
  const groups = new Map();
  for (const line of lines || []) {
    if (line?.inventoryDisposition !== 'stock') continue;
    const quantity = Number(line.quantity) || 0;
    const itemId = String(line.inventoryItemId || '');
    if (quantity <= 0 || !itemId) continue;
    const group = groups.get(itemId) || { quantity: 0, paid: line.paid, price: line.price };
    group.quantity += quantity;
    if (line.paid != null && line.paid !== '') group.paid = line.paid;
    if (line.price != null && line.price !== '') group.price = line.price;
    groups.set(itemId, group);
  }
  for (const [itemId, group] of groups) {
    const item = await InventoryItem.findById(itemId);
    if (!item) continue;
    const movements = await InventoryMovement.find({
      itemId: item._id,
      'source.kind': source.kind,
      'source.id': source.id,
    });
    const owed = stockStillOwed(group.quantity, movements);
    if (owed <= 0) continue;
    await applyAndRecordStockMovement({
      item,
      type: 'receive',
      quantity: owed,
      unitCost: group.paid,
      unitPrice: group.price,
      reason: `Purchased for ${reason}`,
      source,
      userId,
    });
  }
}

export function syncServiceJobParts({ previous, next, source, reason, userId }) {
  return syncServiceJobInventory({
    previous,
    next,
    source,
    reason,
    findOrCreate: findOrCreatePartItem,
    applyMovement: (movement) => applyAndRecordStockMovement({
      ...movement,
      userId,
    }),
  }).then(async (synced) => {
    await repairKeptStock({ lines: synced?.lines || next, source, reason, userId });
    return synced;
  });
}

export function inventoryConflictResponse(res, err) {
  if (err.statusCode === 409 || isDuplicateKeyError(err)) {
    return res.status(409).json({ msg: 'SKU already exists' });
  }
  if (err.statusCode === 400) {
    return res.status(400).json({ msg: err.message });
  }
  return null;
}
