/**
 * Brinks price sheet CSV becomes a separate catalog under Quick picks.
 * Title rows are skipped until the Manufacturer SKU header.
 * Excel "CSV (Comma delimited)" exports use Windows-1252, $ prices,
 * and padded BHS header labels — those must still import.
 * Add to quick pick keeps an existing Paid, defaults Price to paid + 30%,
 * and can set Price to the BHS dealer price instead.
 */

import fs from 'fs';
import path from 'path';
import {
  decodeBrinksCsvBytes,
  filterBrinksPriceList,
  matchingBrinksPriceItem,
  parseBrinksPriceCsv,
  quickPickFromBrinksItem,
} from '../lib/brinksPriceList.js';

const SAMPLE_CSV = [
  'Pricing Effective 07/10/2026',
  '',
  'Manufacturer,Manufacturer SKU,Part_Type,Description,BHS Dealer Price',
  '2GIG,2GIG-AC1,PWSUPPLY,2GIG Replacement Power Supply,13.84',
  '2GIG,2GIG-ANT2X,ANTENNA,2GIG EXTERNAL ATTIC MOUNT GSM ANTENNA,35.14',
  'Honeywell,,SENSOR,Missing SKU should skip,10.00',
  'DSC,DSC-WS,SENSOR,"Quoted, contact",12.50',
].join('\n');

/** Mirrors Excel Save As CSV: spaced BHS header, $ amounts, NBSP in a price. */
const EXCEL_CSV = [
  ',,,,',
  'Pricing Effective 07/10/2026,,,,',
  'Manufacturer,Manufacturer SKU,Part_Type,Description, BHS Dealer Price ',
  '2GIG,2GIG-AC1,PWSUPPLY,2GIG Replacement Power Supply,$13.84',
  `2GIG,2GIG-DWR100-345,SENSOR,Door/Window Recessed,$${String.fromCharCode(0xA0)} 14.13${String.fromCharCode(0xA0)}`,
  'DSC,DSC-1,SENSOR,One part,$9.00',
].join('\r\n');

describe('brinks price list', () => {
  test('parses the Brinks CSV after the title rows', () => {
    const parsed = parseBrinksPriceCsv(SAMPLE_CSV);
    expect(parsed.error).toBeUndefined();
    expect(parsed.value).toEqual([
      {
        manufacturer: '2GIG',
        sku: '2GIG-AC1',
        description: '2GIG Replacement Power Supply',
        bhsPrice: 13.84,
      },
      {
        manufacturer: '2GIG',
        sku: '2GIG-ANT2X',
        description: '2GIG EXTERNAL ATTIC MOUNT GSM ANTENNA',
        bhsPrice: 35.14,
      },
      {
        manufacturer: 'DSC',
        sku: 'DSC-WS',
        description: 'Quoted, contact',
        bhsPrice: 12.5,
      },
    ]);
  });

  test('parses Excel CSV with dollar prices, padded BHS header, and NBSP', () => {
    const parsed = parseBrinksPriceCsv(EXCEL_CSV);
    expect(parsed.error).toBeUndefined();
    expect(parsed.value).toEqual([
      {
        manufacturer: '2GIG',
        sku: '2GIG-AC1',
        description: '2GIG Replacement Power Supply',
        bhsPrice: 13.84,
      },
      {
        manufacturer: '2GIG',
        sku: '2GIG-DWR100-345',
        description: 'Door/Window Recessed',
        bhsPrice: 14.13,
      },
      {
        manufacturer: 'DSC',
        sku: 'DSC-1',
        description: 'One part',
        bhsPrice: 9,
      },
    ]);
  });

  test('parses the real Price List US SOR CSV export', () => {
    const fixture = path.join(
      process.cwd(),
      'server',
      '__tests__',
      'fixtures',
      'brinks-price-list-us-sor.csv'
    );
    const bytes = fs.readFileSync(fixture);
    const text = decodeBrinksCsvBytes(bytes);
    const parsed = parseBrinksPriceCsv(text);
    expect(parsed.error).toBeUndefined();
    expect(parsed.value.length).toBeGreaterThanOrEqual(300);
    expect(parsed.value.find((item) => item.sku === '2GIG-AC1')).toMatchObject({
      description: '2GIG Replacement Power Supply',
      bhsPrice: 13.84,
      manufacturer: '2GIG',
    });
    expect(parsed.value.find((item) => item.sku === '2GIG-DWR100-345')).toMatchObject({
      bhsPrice: 14.13,
    });
    // Duplicate SKU in the sheet is collapsed to one row.
    expect(parsed.value.filter((item) => item.sku.toLowerCase() === 'qs5519-840')).toHaveLength(1);
  });

  test('rejects a CSV without the Manufacturer SKU header', () => {
    expect(parseBrinksPriceCsv('a,b,c\n1,2,3').error).toMatch(/manufacturer sku/i);
  });

  test('filters the catalog by sku or description', () => {
    const items = parseBrinksPriceCsv(SAMPLE_CSV).value;
    expect(filterBrinksPriceList(items, 'ant2x').map((item) => item.sku)).toEqual(['2GIG-ANT2X']);
    expect(filterBrinksPriceList(items, 'power').map((item) => item.sku)).toEqual(['2GIG-AC1']);
    expect(filterBrinksPriceList(items, '')).toHaveLength(3);
  });

  test('matches a Brinks row by sku first, then description', () => {
    const items = parseBrinksPriceCsv(SAMPLE_CSV).value;
    expect(matchingBrinksPriceItem(items, { sku: '2gig-ac1' })?.bhsPrice).toBe(13.84);
    expect(matchingBrinksPriceItem(items, { description: 'Quoted, contact' })?.sku).toBe('DSC-WS');
    expect(matchingBrinksPriceItem(items, { sku: 'missing' })).toBeNull();
  });

  test('adds to quick pick with paid from BHS and price at paid plus 30 percent', () => {
    const item = {
      sku: '2GIG-AC1',
      description: '2GIG Replacement Power Supply',
      bhsPrice: 13.84,
    };
    expect(quickPickFromBrinksItem(item)).toEqual({
      description: '2GIG Replacement Power Supply',
      sku: '2GIG-AC1',
      paid: 13.84,
      price: 17.99,
    });
  });

  test('retains an existing paid amount and still prices from that paid', () => {
    const item = {
      sku: '2GIG-AC1',
      description: '2GIG Replacement Power Supply',
      bhsPrice: 13.84,
    };
    expect(quickPickFromBrinksItem(item, { paid: 10, price: 20, description: 'Old', sku: '2GIG-AC1' }))
      .toEqual({
        description: '2GIG Replacement Power Supply',
        sku: '2GIG-AC1',
        paid: 10,
        price: 13,
      });
  });

  test('can set price to the BHS dealer price while retaining paid', () => {
    const item = {
      sku: '2GIG-AC1',
      description: '2GIG Replacement Power Supply',
      bhsPrice: 13.84,
    };
    expect(quickPickFromBrinksItem(item, { paid: 10 }, { useBhsAsPrice: true }))
      .toEqual({
        description: '2GIG Replacement Power Supply',
        sku: '2GIG-AC1',
        paid: 10,
        price: 13.84,
      });
    expect(quickPickFromBrinksItem(item, null, { useBhsAsPrice: true }))
      .toEqual({
        description: '2GIG Replacement Power Supply',
        sku: '2GIG-AC1',
        paid: 13.84,
        price: 13.84,
      });
  });
});
