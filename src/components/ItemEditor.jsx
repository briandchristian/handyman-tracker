import { useEffect, useState } from 'react';
import axios from 'axios';
import { format } from 'date-fns';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';
import { mergedInventoryFields } from '../utils/inventoryIdentity';
import { fetchAdiPriceInventory } from '../services/adiSupplierApi';
import SectionToggle from './SectionToggle';
import {
  adiAllowedLabel,
  adiItemNumberFromSku,
  inventoryUpdateFromAdiQuote,
  plainAdiItemMessage,
  priceChangeForUpdate,
  formatPriceChangeAmount,
  formatPriceChangePercent,
  keepLatestPriceHistory,
  priceUpdateFailureMessage,
  removePriceHistoryAt,
  supplierPriceLookupAccount,
  supplierPartForPriceLookup,
  adiAccountFromSuppliers,
} from '../utils/adiIntegration';
import BarcodeScanner from './BarcodeScanner';

function unitPriceTextFromItem(invItem) {
  const n = Number(invItem?.lastPrice);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(n);
}

function priceInfoFromQuote(item, quote) {
  if (!quote) return null;
  const update = inventoryUpdateFromAdiQuote(item, quote);
  return {
    itemNumber: update.adiQuote.itemNumber,
    price: update.adiQuote.itemPrice ? `$${update.adiQuote.itemPrice}` : '',
    stock: update.adiQuote.nationalInventory,
    allowed: adiAllowedLabel(update.adiQuote.allowedToBuy),
    message: plainAdiItemMessage(update.adiQuote.returnMessage, update.adiQuote.itemNumber),
    adiQuote: update.adiQuote,
    lastPrice: update.lastPrice,
  };
}

function priceInfoFromSaved(item) {
  const saved = item?.adiQuote;
  if (!saved?.itemNumber && !saved?.returnMessage && !saved?.nationalInventory) return null;
  const priceNumber = Number(saved.itemPrice);
  return {
    itemNumber: saved.itemNumber || adiItemNumberFromSku(item.sku),
    price: Number.isFinite(priceNumber) && priceNumber > 0 ? `$${priceNumber.toFixed(2)}` : '',
    stock: saved.nationalInventory || '',
    allowed: adiAllowedLabel(saved.allowedToBuy),
    message: plainAdiItemMessage(saved.returnMessage, saved.itemNumber || item.sku),
    adiQuote: saved,
    lastPrice: Number(item.lastPrice) || 0,
  };
}

// Item Edit Modal
export default function ItemModal({ item, items = [], suppliers, categories, onClose, onSave }) {
  const [showSkuScanner, setShowSkuScanner] = useState(false);
  const [mergeWithId, setMergeWithId] = useState('');
  const [formData, setFormData] = useState({
    name: item.name || '',
    sku: item.sku || '',
    supplierPartNumber: item.supplierPartNumber || '',
    description: item.description || '',
    category: item.category || '',
    currentStock: item.currentStock || 0,
    unit: item.unit || 'each',
    parLevel: item.parLevel || 0,
    autoReorder: item.autoReorder || false,
    preferredSupplier: item.preferredSupplier?._id || ''
  });
  const [unitPriceText, setUnitPriceText] = useState(() => unitPriceTextFromItem(item));
  const [priceInfo, setPriceInfo] = useState(() => priceInfoFromSaved(item));
  const [priceHistory, setPriceHistory] = useState(() => (Array.isArray(item.priceHistory) ? item.priceHistory : []));
  const [trackedPrice, setTrackedPrice] = useState(() => Math.max(0, Number(item.lastPrice) || 0));
  const [priceNotice, setPriceNotice] = useState('');
  const [priceLoading, setPriceLoading] = useState(false);
  const selectedSupplier = suppliers.find((supplier) => supplier._id === formData.preferredSupplier);
  const catalogPriceAccount = adiAccountFromSuppliers(suppliers);
  const supplierAccount = supplierPriceLookupAccount(selectedSupplier);
  const priceAccount = supplierAccount || (!selectedSupplier ? catalogPriceAccount : null);
  const showPriceCheck = Boolean(selectedSupplier || (supplierPartForPriceLookup(formData) && catalogPriceAccount));

  useEffect(() => {
    setUnitPriceText(unitPriceTextFromItem(item));
  }, [item._id, item.isNew, item.lastPrice]);

  const units = ['each', 'box', 'ft', 'yd', 'lb', 'gallon', 'pack', 'roll', 'sheet'];

  const mergeWithSelectedItem = async () => {
    const other = items.find((entry) => entry._id === mergeWithId);
    if (!other) {
      alert('Choose the other inventory item that is the same product.');
      return;
    }
    const preview = mergedInventoryFields(item, other);
    const dropped = preview.dropped.length ? ` Removed codes: ${preview.dropped.join(', ')}.` : '';
    const confirmed = window.confirm(
      `Merge "${other.name}" into "${item.name}"? Quantity becomes ${preview.currentStock}. SKU: ${preview.sku || 'none'}. Supplier part: ${preview.supplierPartNumber || 'none'}.${dropped}`
    );
    if (!confirmed) return;
    try {
      await axios.post(
        `${API_BASE_URL}/api/inventory/merge`,
        { keeperId: item._id, removeId: other._id },
        authConfig()
      );
      onSave('Items merged');
    } catch (err) {
      console.error('Error merging inventory items:', err);
      alert('Failed to merge items: ' + (err.response?.data?.msg || err.message));
    }
  };

  const handleSave = async () => {
    if (!formData.name) {
      alert('Item name is required');
      return;
    }

    try {
      const lastPrice = Math.max(0, parseFloat(String(unitPriceText).replace(/,/g, '')) || 0);
      const payload = {
        ...formData,
        lastPrice,
        ...(priceInfo?.adiQuote ? { adiQuote: priceInfo.adiQuote } : {}),
      };
      if (item.isNew) {
        await axios.post(`${API_BASE_URL}/api/inventory`, payload, authConfig());
        onSave('Inventory item saved');
      } else {
        await axios.put(`${API_BASE_URL}/api/inventory/${item._id}`, payload, authConfig());
        onSave('Inventory item saved');
      }
    } catch (err) {
      console.error('Error saving inventory item:', err);
      alert('❌ Failed to save item');
    }
  };

  const updateSupplierPrice = async () => {
    if (selectedSupplier && !supplierAccount) {
      setPriceNotice('This supplier is not setup for price check');
      return;
    }
    if (!priceAccount) {
      setPriceNotice('This supplier is not setup for price check');
      return;
    }
    const itemNumber = supplierPartForPriceLookup(formData);
    if (!itemNumber) {
      setPriceNotice('Enter a part number.');
      return;
    }

    try {
      setPriceLoading(true);
      setPriceNotice('');
      const response = await fetchAdiPriceInventory({
        customerNumber: priceAccount.customerNumber,
        customerSuffix: priceAccount.customerSuffix,
        itemList: [{ ItemNumber: itemNumber, Quantity: 1 }],
      });
      const line = Array.isArray(response?.ItemList) ? response.ItemList[0] || {} : {};
      const info = priceInfoFromQuote(
        { ...item, sku: formData.sku, description: formData.description, lastPrice: trackedPrice },
        line
      );
      const updatedAt = new Date().toISOString();
      const priceChange = priceChangeForUpdate(trackedPrice, info, updatedAt);
      if (info.adiQuote.itemPrice) setUnitPriceText(info.adiQuote.itemPrice);
      setPriceInfo(info);
      if (priceChange) {
        setPriceHistory((history) => [priceChange, ...history]);
        setTrackedPrice(info.lastPrice);
      }

      if (item.isNew || !item._id) return;

      await axios.put(
        `${API_BASE_URL}/api/inventory/${item._id}`,
        {
          ...formData,
          lastPrice: info.lastPrice,
          adiQuote: info.adiQuote,
          ...(priceChange ? { priceChange } : {}),
        },
        authConfig()
      );
    } catch (err) {
      console.error('Error updating supplier price:', err);
      setPriceNotice(priceUpdateFailureMessage(err));
    } finally {
      setPriceLoading(false);
    }
  };

  const savePriceHistory = async (nextHistory) => {
    setPriceHistory(nextHistory);
    if (item.isNew) return;
    try {
      const lastPrice = Math.max(0, parseFloat(String(unitPriceText).replace(/,/g, '')) || trackedPrice || 0);
      await axios.put(
        `${API_BASE_URL}/api/inventory/${item._id}`,
        {
          ...formData,
          lastPrice,
          replacePriceHistory: true,
          priceHistory: nextHistory,
        },
        authConfig()
      );
    } catch (err) {
      console.error('Error deleting price history:', err);
      setPriceNotice('Could not delete that price history.');
    }
  };

  const deletePriceHistoryAt = (index) => {
    savePriceHistory(removePriceHistoryAt(priceHistory, index));
  };

  const deleteOlderPriceHistory = () => {
    if (priceHistory.length < 2) return;
    if (!window.confirm('Delete every price update except the latest?')) return;
    savePriceHistory(keepLatestPriceHistory(priceHistory, 1));
  };

  const keepLatestTenPriceHistory = () => {
    if (priceHistory.length <= 10) return;
    if (!window.confirm('Keep the latest 10 price updates and delete the rest?')) return;
    savePriceHistory(keepLatestPriceHistory(priceHistory, 10));
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="sticky top-0 bg-white border-b border-gray-300 p-4 md:p-6 flex justify-between items-center">
          <h2 className="text-xl md:text-2xl font-bold text-black">
            {item.isNew ? 'Add Inventory Item' : 'Edit Inventory Item'}
          </h2>
          <button
            onClick={onClose}
            className="text-gray-600 hover:text-gray-900 text-3xl md:text-2xl font-bold w-11 h-11 md:w-8 md:h-8 flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-4 md:p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="item-name" className="block text-base md:text-sm font-medium text-black mb-2">Item Name *</label>
              <input
                id="item-name"
                name="item-name"
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                placeholder="e.g., 2x4 Lumber (8ft)"
              />
            </div>
            <div>
              <label htmlFor="item-sku" className="block text-base md:text-sm font-medium text-black mb-2">
                SKU / barcode
              </label>
              <div className="flex gap-2">
                <input
                  id="item-sku"
                  name="item-sku"
                  type="text"
                  value={formData.sku}
                  onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                  className="min-w-0 flex-1 p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                  placeholder="SKU, UPC, or EAN from label"
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => setShowSkuScanner(true)}
                  className="shrink-0 px-3 py-3 md:py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 font-medium text-sm md:text-sm"
                  title="Scan barcode into this field"
                >
                  📷 Scan
                </button>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Scanned codes are stored here. Scanning from the inventory page fills this when adding a new item.
              </p>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="supplier-part-number" className="block text-base md:text-sm font-medium text-black mb-2">
                Supplier part number
              </label>
              <input
                id="supplier-part-number"
                name="supplier-part-number"
                type="text"
                value={formData.supplierPartNumber}
                onChange={(e) => setFormData({ ...formData, supplierPartNumber: e.target.value })}
                className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                placeholder="Q9-IQRPG"
                autoComplete="off"
              />
              <p className="text-xs text-gray-500 mt-1">
                The supplier’s own part number, such as an ADI or Wave Electronics item. A combined code like barcode | part counts as both.
              </p>
            </div>
          </div>

          {!item.isNew && (
            <div className="border border-slate-200 rounded-lg p-3">
              <label htmlFor="merge-with-item" className="block text-sm font-medium text-black mb-1">
                Same product as another row
              </label>
              <p className="text-xs text-gray-600 mb-2">
                Use this when one row has the barcode and another has the supplier part number.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  id="merge-with-item"
                  value={mergeWithId}
                  onChange={(e) => setMergeWithId(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded text-black bg-white text-sm"
                >
                  <option value="">Choose the other item</option>
                  {items.filter((entry) => entry._id && entry._id !== item._id).map((entry) => (
                    <option key={entry._id} value={entry._id}>
                      {`${entry.name}${entry.sku ? ` · SKU ${entry.sku}` : ''}${entry.supplierPartNumber ? ` · Part ${entry.supplierPartNumber}` : ''}`}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={mergeWithSelectedItem} className="btn-row btn-row-staff">
                  Merge items
                </button>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="item-description" className="block text-base md:text-sm font-medium text-black mb-2">Description</label>
            <textarea
              id="item-description"
              name="item-description"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white h-24 md:h-20 resize-none text-base md:text-sm"
              placeholder="Additional details about this item..."
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="item-category" className="block text-base md:text-sm font-medium text-black mb-2">Category</label>
              <select
                id="item-category"
                name="item-category"
                value={formData.category}
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
              >
                <option value="">Select Category</option>
                {categories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="item-unit" className="block text-base md:text-sm font-medium text-black mb-2">Unit</label>
              <select
                id="item-unit"
                name="item-unit"
                value={formData.unit}
                onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
              >
                {units.map(unit => (
                  <option key={unit} value={unit}>{unit}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="current-stock" className="block text-base md:text-sm font-medium text-black mb-2">Current Stock</label>
              <input
                id="current-stock"
                name="current-stock"
                type="number"
                value={formData.currentStock}
                onChange={(e) => setFormData({ ...formData, currentStock: parseInt(e.target.value) || 0 })}
                className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                min="0"
              />
            </div>
            <div>
              <label htmlFor="par-level" className="block text-base md:text-sm font-medium text-black mb-2">
                Par Level
                <span className="text-gray-500 text-sm md:text-xs ml-1">(Minimum stock)</span>
              </label>
              <input
                id="par-level"
                name="par-level"
                type="number"
                value={formData.parLevel}
                onChange={(e) => setFormData({ ...formData, parLevel: parseInt(e.target.value) || 0 })}
                className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                min="0"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="item-unit-price" className="block text-base md:text-sm font-medium text-black mb-2">
                Unit price
                <span className="text-gray-500 text-sm md:text-xs ml-1">(per unit, Est. Value)</span>
              </label>
              <div className="flex gap-2 items-center">
                <input
                  id="item-unit-price"
                  name="item-unit-price"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={unitPriceText}
                  onChange={(e) => setUnitPriceText(e.target.value)}
                  className="min-w-0 flex-1 p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                  placeholder="0.00"
                />
                {showPriceCheck && (
                  <button
                    type="button"
                    onClick={updateSupplierPrice}
                    disabled={priceLoading}
                    className="shrink-0 bg-indigo-600 text-white px-3 py-2 rounded hover:bg-indigo-700 disabled:opacity-60 text-sm"
                  >
                    {priceLoading ? 'Updating price...' : 'Update price'}
                  </button>
                )}
              </div>
              {priceNotice && <p className="text-sm text-red-700 mt-2">{priceNotice}</p>}
              {priceInfo && (
                <div role="status" aria-label="Supplier price" className="mt-2 grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <p className="text-gray-600">ADI item</p>
                    <p className="text-black">{priceInfo.itemNumber}</p>
                  </div>
                  <div>
                    <p className="text-gray-600">Price</p>
                    <p className="text-black">{priceInfo.price || '—'}</p>
                  </div>
                  <div>
                    <p className="text-gray-600">ADI stock</p>
                    <p className="text-black">{priceInfo.stock || '—'}</p>
                  </div>
                  <div>
                    <p className="text-gray-600">Can buy</p>
                    <p className="text-black">{priceInfo.allowed || '—'}</p>
                  </div>
                  {priceInfo.message && <p className="col-span-2 text-gray-700">{priceInfo.message}</p>}
                </div>
              )}
              {priceHistory.length > 0 && (
                <SectionToggle
                  nested
                  plain
                  title="Price history"
                  ariaLabel="Price history"
                  className="mt-3"
                  actions={(
                    <div className="flex flex-wrap gap-2">
                      {priceHistory.length > 10 && (
                        <button
                          type="button"
                          onClick={keepLatestTenPriceHistory}
                          className="text-sm text-indigo-700 underline"
                        >
                          Keep latest 10
                        </button>
                      )}
                      {priceHistory.length > 1 && (
                        <button
                          type="button"
                          onClick={deleteOlderPriceHistory}
                          className="text-sm text-red-700 underline"
                        >
                          Delete older
                        </button>
                      )}
                    </div>
                  )}
                >
                  <ul className="space-y-2">
                    {priceHistory.map((record, index) => (
                      <li key={`${record.updatedAt}-${index}`} className="text-sm text-black border border-gray-200 rounded p-2">
                        <div className="flex justify-between gap-2">
                          <p>{format(new Date(record.updatedAt), 'MMM d, yyyy h:mm a')}</p>
                          <button
                            type="button"
                            onClick={() => deletePriceHistoryAt(index)}
                            className="text-red-700 underline shrink-0"
                            aria-label={`Delete price update ${format(new Date(record.updatedAt), 'MMM d, yyyy h:mm a')}`}
                          >
                            Delete
                          </button>
                        </div>
                        <p>
                          ${Number(record.previousPrice).toFixed(2)} to ${Number(record.newPrice).toFixed(2)}
                        </p>
                        <p>{formatPriceChangeAmount(record.changeAmount)}</p>
                        <p>{formatPriceChangePercent(record.changePercent)}</p>
                      </li>
                    ))}
                  </ul>
                </SectionToggle>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="preferred-supplier" className="block text-base md:text-sm font-medium text-black mb-2">Preferred Supplier</label>
            <select
              id="preferred-supplier"
              name="preferred-supplier"
              value={formData.preferredSupplier}
              onChange={(e) => setFormData({ ...formData, preferredSupplier: e.target.value })}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
            >
              <option value="">No Supplier</option>
              {suppliers.map(supplier => (
                <option key={supplier._id} value={supplier._id}>{supplier.name}</option>
              ))}
            </select>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <label className="flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={formData.autoReorder}
                onChange={(e) => setFormData({ ...formData, autoReorder: e.target.checked })}
                className="mr-3 h-5 w-5"
              />
              <div>
                <span className="font-medium text-black">Enable Auto-Reorder Alerts</span>
                <p className="text-xs text-gray-600 mt-1">
                  Get notified when stock falls below par level
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="sticky bottom-0 bg-gray-50 border-t border-gray-300 p-4 md:p-6 flex flex-col sm:flex-row justify-end gap-3">
          <button
            onClick={onClose}
            className="px-6 py-3 md:px-4 md:py-2 border border-gray-300 rounded text-black bg-white hover:bg-gray-100 font-medium text-base md:text-sm w-full sm:w-auto"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="px-6 py-3 md:px-4 md:py-2 bg-blue-500 text-white rounded hover:bg-blue-600 font-medium text-base md:text-sm w-full sm:w-auto"
          >
            {item.isNew ? 'Create Item' : 'Save Changes'}
          </button>
        </div>
      </div>

      {showSkuScanner && (
        <BarcodeScanner
          title="Scan SKU or barcode"
          onScan={(scanned) => {
            setFormData((f) => ({ ...f, sku: String(scanned ?? '').trim() }));
            setShowSkuScanner(false);
          }}
          onClose={() => setShowSkuScanner(false)}
        />
      )}
    </div>
  );
}
