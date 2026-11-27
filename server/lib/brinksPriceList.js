/**
 * Brinks price sheet CSV is a separate catalog under Quick picks.
 * Title rows are skipped until Manufacturer SKU / Description / BHS Dealer Price.
 * The list is replaced on import and never bulk-written into quick picks.
 * Add to quick pick keeps an existing Paid, defaults Price to paid + 30%,
 * and can set Price to the BHS dealer price for that SKU instead.
 */

import { parseCsvTable } from './checkingImport.js';
import { priceFromPaid } from '../../src/utils/linePrice.js';

function money(value) {
  // Excel CSV may use $, NBSP, or replacement chars when ANSI is mis-decoded.
  const cleaned = String(value ?? '')
    .replace(/[\u00A0\u202F\uFEFF\uFFFD]/g, '')
    .replace(/[^0-9.-]/g, '')
    .trim();
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return Math.round(amount * 100) / 100;
}

/**
 * Excel "CSV (Comma delimited)" on Windows is usually windows-1252 / ANSI.
 * Detect BOM when present; otherwise decode as windows-1252 so NBSP and
 * curly punctuation in the Brinks sheet keep prices readable.
 */
export function decodeBrinksCsvBytes(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (view.length >= 3 && view[0] === 0xEF && view[1] === 0xBB && view[2] === 0xBF) {
    return new TextDecoder('utf-8').decode(view);
  }
  if (view.length >= 2 && view[0] === 0xFF && view[1] === 0xFE) {
    return new TextDecoder('utf-16le').decode(view);
  }
  if (view.length >= 2 && view[0] === 0xFE && view[1] === 0xFF) {
    return new TextDecoder('utf-16be').decode(view);
  }
  try {
    return new TextDecoder('windows-1252').decode(view);
  } catch {
    return new TextDecoder('utf-8').decode(view);
  }
}

function normHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function headerIndex(headers, names) {
  const wanted = names.map((name) => normHeader(name));
  return headers.findIndex((header) => wanted.includes(normHeader(header)));
}

function paidIsSet(value) {
  if (value === '' || value == null) return false;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0;
}

/** Find the Brinks header row and return catalog rows keyed for storage. */
export function parseBrinksPriceCsv(text) {
  const table = parseCsvTable(text);
  const headerAt = table.findIndex((row) => {
    const headers = row.map(normHeader);
    return headers.includes('manufacturer sku')
      && headers.includes('description')
      && headers.includes('bhs dealer price');
  });
  if (headerAt < 0) {
    return { error: 'CSV must include Manufacturer SKU, Description, and BHS Dealer Price columns' };
  }

  const headers = table[headerAt];
  const skuAt = headerIndex(headers, ['Manufacturer SKU']);
  const descriptionAt = headerIndex(headers, ['Description']);
  const priceAt = headerIndex(headers, ['BHS Dealer Price']);
  const manufacturerAt = headerIndex(headers, ['Manufacturer']);

  const value = [];
  for (const row of table.slice(headerAt + 1)) {
    const sku = String(row[skuAt] ?? '').trim();
    if (!sku) continue;
    const bhsPrice = money(row[priceAt]);
    if (bhsPrice == null) continue;
    const item = {
      sku,
      description: String(row[descriptionAt] ?? '').trim(),
      bhsPrice,
    };
    if (manufacturerAt >= 0) {
      const manufacturer = String(row[manufacturerAt] ?? '').trim();
      if (manufacturer) item.manufacturer = manufacturer;
    }
    value.push(item);
  }
  // Same SKU twice in the sheet: keep the last row.
  const bySku = new Map();
  for (const item of value) {
    bySku.set(item.sku.toLowerCase(), item);
  }
  return { value: [...bySku.values()] };
}

export function filterBrinksPriceList(items = [], query = '') {
  const q = String(query || '').trim().toLowerCase();
  const list = Array.isArray(items) ? items : [];
  if (!q) return list;
  return list.filter((item) => (
    String(item?.sku || '').toLowerCase().includes(q)
    || String(item?.description || '').toLowerCase().includes(q)
    || String(item?.manufacturer || '').toLowerCase().includes(q)
  ));
}

/** Same SKU is the same part. Without a SKU, the description is the identity. */
export function matchingBrinksPriceItem(items = [], value = {}) {
  const list = Array.isArray(items) ? items : [];
  const sku = String(value?.sku || '').trim().toLowerCase();
  if (sku) {
    return list.find((item) => String(item?.sku || '').trim().toLowerCase() === sku) || null;
  }
  const description = String(value?.description || '').trim().toLowerCase();
  if (!description) return null;
  return list.find((item) => (
    String(item?.description || '').trim().toLowerCase() === description
  )) || null;
}

/**
 * Build a quick-pick body from a Brinks row.
 * Paid stays when already set. Price is paid + 30%, or BHS when requested.
 */
export function quickPickFromBrinksItem(item = {}, existing = null, { useBhsAsPrice = false } = {}) {
  const bhsPrice = money(item?.bhsPrice);
  const paid = paidIsSet(existing?.paid) ? money(existing.paid) : bhsPrice;
  const price = useBhsAsPrice ? bhsPrice : priceFromPaid(paid);
  return {
    description: String(item?.description || existing?.description || '').trim(),
    sku: String(item?.sku || existing?.sku || '').trim(),
    paid,
    price,
  };
}
