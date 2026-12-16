/**
 * Shop documents are registered once, from the model module,
 * so every route file shares the same Mongoose models.
 */

import {
  BID_ALERT_SETTINGS_KEY,
  BID_TEMPLATE_KEY,
  COMPANY_LABOR_KEY,
  Customer,
  InventoryItem,
  PurchaseOrder,
  User,
} from '../models/index.js';

describe('shop models', () => {
  test('registers the documents the routes save', () => {
    expect(Customer.modelName).toBe('Customer');
    expect(User.modelName).toBe('User');
    expect(PurchaseOrder.modelName).toBe('PurchaseOrder');
    expect(InventoryItem.modelName).toBe('InventoryItem');
  });

  test('keeps the single settings document keys', () => {
    expect(COMPANY_LABOR_KEY).toBe('company-labor');
    expect(BID_ALERT_SETTINGS_KEY).toBe('bid-alerts');
    expect(BID_TEMPLATE_KEY).toBe('bid-template');
  });
});
