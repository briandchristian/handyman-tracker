import { useEffect, useState } from 'react';
import axios from 'axios';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';

export function POCreationModal({ poData, suppliers, onClose, onSuccess }) {
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [items, setItems] = useState([]);
  const [notes, setNotes] = useState('');
  const [expectedDelivery, setExpectedDelivery] = useState('');

  useEffect(() => {
    // If only one supplier, auto-select it
    const supplierIds = Object.keys(poData);
    if (supplierIds.length === 1 && supplierIds[0] !== 'no-supplier') {
      setSelectedSupplier(supplierIds[0]);
      setItems(poData[supplierIds[0]].items.map(item => ({
        ...item,
        unitPrice: 0
      })));
    }
  }, [poData]);

  const handleSupplierChange = (supplierId) => {
    setSelectedSupplier(supplierId);
    if (poData[supplierId]) {
      setItems(poData[supplierId].items.map(item => ({
        ...item,
        unitPrice: 0
      })));
    }
  };

  const updateItemPrice = (itemId, price) => {
    setItems(items.map(i => 
      i._id === itemId ? { ...i, unitPrice: parseFloat(price) || 0 } : i
    ));
  };

  const calculateSubtotal = () => {
    return items.reduce((sum, item) => sum + (item.quantity * item.unitPrice), 0);
  };

  const createPO = async () => {
    if (!selectedSupplier) {
      alert('Please select a supplier');
      return;
    }

    if (items.some(item => item.unitPrice === 0)) {
      if (!confirm('Some items have no price set. Continue anyway?')) {
        return;
      }
    }

    try {
      const subtotal = calculateSubtotal();
      const tax = subtotal * 0.08; // 8% tax, make configurable later
      const shipping = 0; // Add shipping logic later
      const total = subtotal + tax + shipping;

      const poPayload = {
        supplier: selectedSupplier,
        items: items.map(item => ({
          sku: item.sku || '',
          description: item.name,
          quantity: item.quantity,
          unit: item.unit,
          unitPrice: item.unitPrice,
          total: item.quantity * item.unitPrice
        })),
        subtotal,
        tax,
        shipping,
        total,
        notes,
        expectedDelivery: expectedDelivery || null,
        status: 'Draft'
      };

      await axios.post(`${API_BASE_URL}/api/purchase-orders`, poPayload, authConfig());

      onSuccess('Purchase order saved');
    } catch (err) {
      console.error('Error creating PO:', err);
      alert('❌ Failed to create purchase order: ' + (err.response?.data?.msg || err.message));
    }
  };

  const supplierList = Object.entries(poData).filter(([id]) => id !== 'no-supplier');

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="sticky top-0 bg-white border-b border-gray-300 p-6 flex justify-between items-center">
          <h2 className="text-2xl font-bold text-black">Create Purchase Order</h2>
          <button
            onClick={onClose}
            className="text-gray-600 hover:text-gray-900 text-2xl font-bold"
          >
            ×
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-6 space-y-4">
          {/* Supplier Selection */}
          <div>
            <label className="block text-sm font-medium text-black mb-1">Select Supplier *</label>
            <select
              value={selectedSupplier}
              onChange={(e) => handleSupplierChange(e.target.value)}
              className="w-full p-2 border border-gray-300 rounded text-black bg-white"
            >
              <option value="">-- Select Supplier --</option>
              {supplierList.map(([id, data]) => (
                <option key={id} value={id}>{data.supplier?.name || 'Unknown Supplier'}</option>
              ))}
            </select>
            {supplierList.length === 0 && (
              <p className="text-sm text-red-600 mt-1">⚠️ No suppliers assigned to items. Please assign suppliers in inventory.</p>
            )}
          </div>

          {/* Items List */}
          {items.length > 0 && (
            <div>
              <h3 className="font-bold text-black mb-2">Items</h3>
              <div className="bg-gray-50 border border-gray-300 rounded-lg p-4">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-300">
                      <th className="text-left p-2 text-black text-sm">Item</th>
                      <th className="text-left p-2 text-black text-sm">Qty</th>
                      <th className="text-left p-2 text-black text-sm">Unit</th>
                      <th className="text-left p-2 text-black text-sm">Unit Price</th>
                      <th className="text-left p-2 text-black text-sm">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map(item => (
                      <tr key={item._id} className="border-b border-gray-200">
                        <td className="p-2 text-black">{item.name}</td>
                        <td className="p-2 text-black">{item.quantity}</td>
                        <td className="p-2 text-black">{item.unit}</td>
                        <td className="p-2">
                          <input
                            type="number"
                            value={item.unitPrice}
                            onChange={(e) => updateItemPrice(item._id, e.target.value)}
                            className="w-24 p-1 border border-gray-300 rounded text-black bg-white"
                            placeholder="0.00"
                            step="0.01"
                          />
                        </td>
                        <td className="p-2 text-black font-medium">
                          ${(item.quantity * item.unitPrice).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-gray-300 font-bold">
                      <td colSpan="4" className="p-2 text-right text-black">Subtotal:</td>
                      <td className="p-2 text-black">${calculateSubtotal().toFixed(2)}</td>
                    </tr>
                    <tr>
                      <td colSpan="4" className="p-2 text-right text-gray-600 text-sm">Tax (8%):</td>
                      <td className="p-2 text-gray-600 text-sm">${(calculateSubtotal() * 0.08).toFixed(2)}</td>
                    </tr>
                    <tr className="font-bold text-lg">
                      <td colSpan="4" className="p-2 text-right text-black">Total:</td>
                      <td className="p-2 text-black">${(calculateSubtotal() * 1.08).toFixed(2)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* Additional Details */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="po-expected-delivery" className="block text-base md:text-sm font-medium text-black mb-2">
                Expected Delivery Date (Optional)
              </label>
              <div className="relative">
                <div className="absolute left-3 top-1/2 transform -translate-y-1/2 pointer-events-none text-blue-600 text-lg">
                  📅
                </div>
                <input
                  id="po-expected-delivery"
                  name="po-expected-delivery"
                  type="date"
                  value={expectedDelivery}
                  onChange={(e) => setExpectedDelivery(e.target.value)}
                  className="w-full p-2 pl-10 pr-3 border-2 border-blue-400 rounded text-black bg-white hover:border-blue-500 focus:border-blue-600 focus:ring-2 focus:ring-blue-200 cursor-pointer text-base"
                  style={{ colorScheme: 'light' }}
                />
              </div>
              <p className="text-xs text-gray-600 mt-1">👆 Click field to open calendar picker</p>
            </div>
            <div>
              <label htmlFor="po-status" className="block text-sm font-medium text-black mb-1">Status</label>
              <select 
                id="po-status"
                name="po-status"
                className="w-full p-2 border border-gray-300 rounded text-black bg-gray-100" 
                disabled
              >
                <option>Draft</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="po-notes" className="block text-sm font-medium text-black mb-1">Notes</label>
            <textarea
              id="po-notes"
              name="po-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full p-2 border border-gray-300 rounded text-black bg-white h-24 resize-none"
              placeholder="Add any notes for this purchase order..."
            />
          </div>
        </div>

        {/* Modal Footer */}
        <div className="sticky bottom-0 bg-gray-50 border-t border-gray-300 p-6 flex justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 border border-gray-300 rounded text-black bg-white hover:bg-gray-100 font-medium"
          >
            Cancel
          </button>
          <button
            onClick={createPO}
            className="px-4 py-2 bg-green-500 text-white rounded hover:bg-green-600 font-medium"
          >
            Create Purchase Order
          </button>
        </div>
      </div>
    </div>
  );
}

export function ManualPOCreationModal({ suppliers, onClose, onSuccess }) {
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [expectedDelivery, setExpectedDelivery] = useState('');
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState([
    { sku: '', description: '', quantity: 1, unit: 'each', unitPrice: 0 }
  ]);
  const [selectedCatalogItem, setSelectedCatalogItem] = useState('');

  const activeSupplier = suppliers.find((s) => s._id === selectedSupplier) || null;
  const activeSupplierCatalog = Array.isArray(activeSupplier?.catalog) ? activeSupplier.catalog : [];

  const updateItem = (idx, key, value) => {
    setItems((prev) => prev.map((item, i) => (i === idx ? { ...item, [key]: value } : item)));
  };

  const addItemRow = () => {
    setItems((prev) => [...prev, { sku: '', description: '', quantity: 1, unit: 'each', unitPrice: 0 }]);
  };

  /**
   * Lets users build a PO from supplier catalog items without retyping.
   */
  const addCatalogItemRow = () => {
    if (!selectedCatalogItem) return;
    const [sku, description] = selectedCatalogItem.split('||');
    const catalogItem = activeSupplierCatalog.find(
      (entry) => (entry.sku || '') === (sku || '') && (entry.description || '') === (description || '')
    );
    if (!catalogItem) return;
    setItems((prev) => [
      ...prev,
      {
        sku: catalogItem.sku || '',
        description: catalogItem.description || '',
        quantity: 1,
        unit: catalogItem.unit || 'each',
        unitPrice: parseFloat(catalogItem.price) || 0
      }
    ]);
    setSelectedCatalogItem('');
  };

  const removeItemRow = (idx) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev));
  };

  const subtotal = items.reduce(
    (sum, item) => sum + (parseFloat(item.quantity) || 0) * (parseFloat(item.unitPrice) || 0),
    0
  );
  const tax = subtotal * 0.08;
  const shipping = 0;
  const total = subtotal + tax + shipping;

  const createManualPO = async () => {
    if (!selectedSupplier) {
      alert('Please select a supplier');
      return;
    }
    const cleanItems = items
      .map((item) => ({
        sku: (item.sku || '').trim(),
        description: (item.description || '').trim(),
        quantity: parseFloat(item.quantity) || 0,
        unit: item.unit || 'each',
        unitPrice: parseFloat(item.unitPrice) || 0
      }))
      .filter((item) => item.description && item.quantity > 0);

    if (cleanItems.length === 0) {
      alert('Add at least one line item with description and quantity');
      return;
    }

    try {
      const payload = {
        supplier: selectedSupplier,
        items: cleanItems.map((item) => ({
          ...item,
          total: item.quantity * item.unitPrice
        })),
        subtotal,
        tax,
        shipping,
        total,
        notes,
        expectedDelivery: expectedDelivery || null,
        status: 'Draft'
      };

      await axios.post(`${API_BASE_URL}/api/purchase-orders`, payload, authConfig());
      onSuccess('Purchase order saved');
    } catch (err) {
      console.error('Error creating manual PO:', err);
      alert('❌ Failed to create purchase order');
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-gray-300 p-6 flex justify-between items-center">
          <h2 className="text-2xl font-bold text-black">Create Manual Purchase Order</h2>
          <button onClick={onClose} className="text-gray-600 hover:text-gray-900 text-2xl font-bold">×</button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label htmlFor="manual-po-supplier" className="block text-sm font-medium text-black mb-1">Supplier *</label>
            <select
              id="manual-po-supplier"
              value={selectedSupplier}
              onChange={(e) => {
                setSelectedSupplier(e.target.value);
                setSelectedCatalogItem('');
              }}
              className="w-full p-2 border border-gray-300 rounded text-black bg-white"
            >
              <option value="">-- Select Supplier --</option>
              {suppliers.map((s) => (
                <option key={s._id} value={s._id}>{s.name}</option>
              ))}
            </select>
          </div>

          {selectedSupplier && activeSupplierCatalog.length > 0 && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <label htmlFor="manual-po-catalog-pick" className="block text-sm font-medium text-black mb-2">
                Add from supplier catalog
              </label>
              <div className="flex gap-2">
                <select
                  id="manual-po-catalog-pick"
                  value={selectedCatalogItem}
                  onChange={(e) => setSelectedCatalogItem(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                >
                  <option value="">-- Select catalog item --</option>
                  {activeSupplierCatalog.map((item, idx) => (
                    <option
                      key={`${item.sku || 'no-sku'}-${idx}`}
                      value={`${item.sku || ''}||${item.description || ''}`}
                    >
                      {(item.sku || 'NO-SKU')} - {item.description} (${(parseFloat(item.price) || 0).toFixed(2)})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={addCatalogItemRow}
                  className="bg-blue-500 text-white px-3 py-2 rounded hover:bg-blue-600 whitespace-nowrap"
                >
                  Add Item
                </button>
              </div>
            </div>
          )}

          <div className="bg-gray-50 border border-gray-300 rounded-lg p-4">
            <h3 className="font-bold text-black mb-3">Line Items</h3>
            <div className="space-y-3">
              {items.map((item, idx) => (
                <div key={`manual-po-item-${idx}`} className="grid grid-cols-1 md:grid-cols-6 gap-2">
                  <input
                    placeholder="SKU"
                    value={item.sku}
                    onChange={(e) => updateItem(idx, 'sku', e.target.value)}
                    className="p-2 border border-gray-300 rounded text-black bg-white"
                  />
                  <input
                    placeholder="Description"
                    value={item.description}
                    onChange={(e) => updateItem(idx, 'description', e.target.value)}
                    className="p-2 border border-gray-300 rounded text-black bg-white md:col-span-2"
                  />
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="Qty"
                    value={item.quantity}
                    onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                    className="p-2 border border-gray-300 rounded text-black bg-white"
                  />
                  <input
                    placeholder="Unit"
                    value={item.unit}
                    onChange={(e) => updateItem(idx, 'unit', e.target.value)}
                    className="p-2 border border-gray-300 rounded text-black bg-white"
                  />
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Price"
                      value={item.unitPrice}
                      onChange={(e) => updateItem(idx, 'unitPrice', e.target.value)}
                      className="p-2 border border-gray-300 rounded text-black bg-white w-full"
                    />
                    <button
                      type="button"
                      onClick={() => removeItemRow(idx)}
                      className="px-3 py-2 bg-red-500 text-white rounded hover:bg-red-600"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={addItemRow}
              className="mt-3 bg-blue-500 text-white px-3 py-2 rounded hover:bg-blue-600"
            >
              + Add Line Item
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-black mb-1">Expected Delivery</label>
              <input
                type="date"
                value={expectedDelivery}
                onChange={(e) => setExpectedDelivery(e.target.value)}
                className="w-full p-2 border border-gray-300 rounded text-black bg-white"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-black mb-1">Notes</label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional notes"
                className="w-full p-2 border border-gray-300 rounded text-black bg-white"
              />
            </div>
          </div>

          <div className="bg-gray-100 border border-gray-300 rounded-lg p-4 text-sm text-black">
            <p>Subtotal: ${subtotal.toFixed(2)}</p>
            <p>Tax (8%): ${tax.toFixed(2)}</p>
            <p className="font-bold text-lg mt-1">Total: ${total.toFixed(2)}</p>
          </div>
        </div>

        <div className="sticky bottom-0 bg-gray-50 border-t border-gray-300 p-6 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 border border-gray-300 rounded text-black bg-white hover:bg-gray-100 font-medium">
            Cancel
          </button>
          <button onClick={createManualPO} className="px-4 py-2 bg-green-500 text-white rounded hover:bg-green-600 font-medium">
            Create Purchase Order
          </button>
        </div>
      </div>
    </div>
  );
}
