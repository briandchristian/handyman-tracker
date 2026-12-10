import { INVENTORY_CATEGORIES } from '../inventoryCategories';

describe('INVENTORY_CATEGORIES', () => {
  it('lists security, networking, and structured-wiring categories in order', () => {
    expect(INVENTORY_CATEGORIES).toEqual([
      'Intrusion',
      'Fire',
      'CCTV',
      'Access Control',
      'Monitoring',
      'Networking',
      'Structured Wiring',
    ]);
  });
});
