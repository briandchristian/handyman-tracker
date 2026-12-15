import { useState } from 'react';
import axios from 'axios';
import { format } from 'date-fns';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';
import FormStatus from './FormStatus';

// Supplier Detail Modal Component
export default function SupplierModal({ supplier, onClose, onSaved }) {
  const [formData, setFormData] = useState({
    name: supplier.supplier?.name || supplier.name || '',
    contactName: supplier.supplier?.contactName || supplier.contactName || '',
    phone: supplier.supplier?.phone || supplier.phone || '',
    email: supplier.supplier?.email || supplier.email || '',
    website: supplier.supplier?.website || supplier.website || '',
    categories: supplier.supplier?.categories || supplier.categories || [],
    leadTimeDays: supplier.supplier?.leadTimeDays || supplier.leadTimeDays || 0,
    minimumOrder: supplier.supplier?.minimumOrder || supplier.minimumOrder || 0,
    paymentTerms: supplier.supplier?.paymentTerms || supplier.paymentTerms || '',
    notes: supplier.supplier?.notes || supplier.notes || '',
    adiAccount: {
      customerNumber: supplier.supplier?.adiAccount?.customerNumber || supplier.adiAccount?.customerNumber || '',
      customerSuffix: supplier.supplier?.adiAccount?.customerSuffix || supplier.adiAccount?.customerSuffix || '000',
    },
  });
  const [activeTab, setActiveTab] = useState('details'); // 'details', 'catalog', 'orders'
  const [notice, setNotice] = useState('');

  const handleSave = async () => {
    try {
      if (supplier.isNew) {
        await axios.post(`${API_BASE_URL}/api/suppliers`, formData, authConfig());
        onSaved?.('Supplier saved');
      } else {
        await axios.put(`${API_BASE_URL}/api/suppliers/${supplier.supplier?._id || supplier._id}`, formData, authConfig());
        onSaved?.('Supplier saved');
      }
      onClose();
    } catch (err) {
      console.error('Error saving supplier:', err);
      alert('❌ Failed to save supplier');
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="sticky top-0 bg-white border-b border-gray-300 p-6 flex justify-between items-center">
          <h2 className="text-2xl font-bold text-black">
            {supplier.isNew ? 'Add New Supplier' : formData.name}
          </h2>
          <button
            onClick={onClose}
            className="text-gray-600 hover:text-gray-900 text-2xl font-bold"
          >
            ×
          </button>
        </div>
        <div className="px-6 pt-4">
          <FormStatus message={notice} tone="success" />
        </div>

        {/* Tabs */}
        <div className="flex gap-4 border-b border-gray-300 px-6">
          <button
            onClick={() => setActiveTab('details')}
            className={`pb-2 px-4 ${activeTab === 'details' ? 'border-b-2 border-blue-600 text-blue-600 font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
          >
            Details
          </button>
          {!supplier.isNew && (
            <>
              <button
                onClick={() => setActiveTab('catalog')}
                className={`pb-2 px-4 ${activeTab === 'catalog' ? 'border-b-2 border-blue-600 text-blue-600 font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
              >
                Catalog
              </button>
              <button
                onClick={() => setActiveTab('orders')}
                className={`pb-2 px-4 ${activeTab === 'orders' ? 'border-b-2 border-blue-600 text-blue-600 font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
              >
                Order History
              </button>
            </>
          )}
        </div>

        {/* Modal Content */}
        <div className="p-6">
          {activeTab === 'details' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="supplier-name" className="block text-base md:text-sm font-medium text-black mb-2">Supplier Name *</label>
                  <input
                    id="supplier-name"
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="contact-name" className="block text-sm font-medium text-black mb-1">Contact Name</label>
                  <input
                    id="contact-name"
                    type="text"
                    value={formData.contactName}
                    onChange={(e) => setFormData({ ...formData, contactName: e.target.value })}
                    className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="supplier-phone" className="block text-base md:text-sm font-medium text-black mb-2">Phone</label>
                  <input
                    id="supplier-phone"
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="supplier-email" className="block text-sm font-medium text-black mb-1">Email</label>
                  <input
                    id="supplier-email"
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="supplier-website" className="block text-sm font-medium text-black mb-1">Website</label>
                <input
                  id="supplier-website"
                  type="url"
                  value={formData.website}
                  onChange={(e) => setFormData({ ...formData, website: e.target.value })}
                  className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                  placeholder="https://"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="lead-time-days" className="block text-base md:text-sm font-medium text-black mb-2">Lead Time (days)</label>
                  <input
                    id="lead-time-days"
                    type="number"
                    value={formData.leadTimeDays}
                    onChange={(e) => setFormData({ ...formData, leadTimeDays: parseInt(e.target.value) || 0 })}
                    className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="minimum-order" className="block text-sm font-medium text-black mb-1">Minimum Order ($)</label>
                  <input
                    id="minimum-order"
                    type="number"
                    value={formData.minimumOrder}
                    onChange={(e) => setFormData({ ...formData, minimumOrder: parseFloat(e.target.value) || 0 })}
                    className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="supplier-adi-customer-number" className="block text-sm font-medium text-black mb-1">ADI customer number</label>
                  <input
                    id="supplier-adi-customer-number"
                    type="text"
                    value={formData.adiAccount?.customerNumber || ''}
                    onChange={(e) => setFormData({
                      ...formData,
                      adiAccount: { ...formData.adiAccount, customerNumber: e.target.value },
                    })}
                    className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                    placeholder="Saved on this supplier"
                  />
                </div>
                <div>
                  <label htmlFor="supplier-adi-account-suffix" className="block text-sm font-medium text-black mb-1">Account suffix</label>
                  <input
                    id="supplier-adi-account-suffix"
                    type="text"
                    value={formData.adiAccount?.customerSuffix || ''}
                    onChange={(e) => setFormData({
                      ...formData,
                      adiAccount: { ...formData.adiAccount, customerSuffix: e.target.value },
                    })}
                    className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                    placeholder="000"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="payment-terms" className="block text-sm font-medium text-black mb-1">Payment Terms</label>
                <input
                  id="payment-terms"
                  type="text"
                  value={formData.paymentTerms}
                  onChange={(e) => setFormData({ ...formData, paymentTerms: e.target.value })}
                  className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                  placeholder="e.g., Net 30, COD, etc."
                />
              </div>

              <div>
                <label htmlFor="supplier-notes" className="block text-sm font-medium text-black mb-1">Notes</label>
                <textarea
                  id="supplier-notes"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  className="w-full p-2 border border-gray-300 rounded text-black bg-white h-24 resize-none"
                />
              </div>
            </div>
          )}

          {activeTab === 'catalog' && !supplier.isNew && (
            <CatalogTab 
              supplier={supplier.supplier || supplier} 
              onUpdate={() => {
                // Refresh supplier data
              }}
            />
          )}

          {activeTab === 'orders' && !supplier.isNew && (
            <div>
              <h3 className="text-lg font-bold text-black mb-4">Order History</h3>
              {supplier.orders?.length > 0 ? (
                <div className="space-y-2">
                  {supplier.orders.map((order, idx) => (
                    <div key={idx} className="border border-gray-300 rounded p-3 bg-gray-50">
                      <div className="flex justify-between">
                        <span className="font-semibold text-black">{order.poNumber}</span>
                        <span className={`px-2 py-1 rounded text-xs font-medium ${
                          order.status === 'Paid' ? 'bg-green-100 text-green-800' :
                          order.status === 'Received' ? 'bg-blue-100 text-blue-800' :
                          'bg-yellow-100 text-yellow-800'
                        }`}>
                          {order.status}
                        </span>
                      </div>
                      <div className="text-sm text-gray-600 mt-1">
                        {format(new Date(order.orderDate), 'MMM d, yyyy')} • ${order.total?.toFixed(2)}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-gray-50 border border-gray-300 rounded-lg p-8 text-center">
                  <p className="text-gray-600">No orders yet</p>
                </div>
              )}
            </div>
          )}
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
            onClick={handleSave}
            className="px-4 py-2 bg-blue-500 text-white rounded hover:bg-blue-600 font-medium"
          >
            {supplier.isNew ? 'Create Supplier' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

function CatalogTab({ supplier, onUpdate }) {
  const [catalogItems, setCatalogItems] = useState(supplier.catalog || []);
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newItem, setNewItem] = useState({ sku: '', description: '', unit: 'each', price: 0 });
  const [editingIndex, setEditingIndex] = useState(-1);
  const [editItem, setEditItem] = useState({ sku: '', description: '', unit: 'each', price: 0 });
  const [uploading, setUploading] = useState(false);

  const filteredCatalog = catalogItems.filter(item =>
    item.description?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.sku?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleAddItem = async () => {
    if (!newItem.description || newItem.price <= 0) {
      alert('Description and price are required');
      return;
    }

    try {
      const updatedCatalog = [...catalogItems, { ...newItem, lastUpdated: new Date() }];
      
      await axios.put(`${API_BASE_URL}/api/suppliers/${supplier._id}`, {
        catalog: updatedCatalog
      }, authConfig());

      setCatalogItems(updatedCatalog);
      setNewItem({ sku: '', description: '', unit: 'each', price: 0 });
      setShowAddForm(false);
      setNotice('Catalog item saved');
    } catch (err) {
      console.error('Error adding catalog item:', err);
      alert('❌ Failed to add item');
    }
  };

  const handleDeleteItem = async (itemToDelete) => {
    if (!confirm(`Delete "${itemToDelete.description}" from catalog?`)) return;

    try {
      const updatedCatalog = catalogItems.filter(item => 
        !(item.sku === itemToDelete.sku && item.description === itemToDelete.description)
      );
      
      await axios.put(`${API_BASE_URL}/api/suppliers/${supplier._id}`, {
        catalog: updatedCatalog
      }, authConfig());

      setCatalogItems(updatedCatalog);
      setNotice('Catalog item saved');
    } catch (err) {
      console.error('Error deleting catalog item:', err);
      alert('❌ Failed to delete item');
    }
  };

  const startEditItem = (item, idx) => {
    setEditingIndex(idx);
    setEditItem({
      sku: item.sku || '',
      description: item.description || '',
      unit: item.unit || 'each',
      price: parseFloat(item.price) || 0
    });
  };

  const cancelEditItem = () => {
    setEditingIndex(-1);
    setEditItem({ sku: '', description: '', unit: 'each', price: 0 });
  };

  const handleSaveEditedItem = async () => {
    if (!editItem.description || editItem.price <= 0) {
      alert('Description and price are required');
      return;
    }
    if (editingIndex < 0 || editingIndex >= catalogItems.length) {
      alert('Unable to update item');
      return;
    }

    try {
      const updatedCatalog = catalogItems.map((item, idx) =>
        idx === editingIndex
          ? { ...item, ...editItem, lastUpdated: new Date() }
          : item
      );
      await axios.put(`${API_BASE_URL}/api/suppliers/${supplier._id}`, {
        catalog: updatedCatalog
      }, authConfig());

      setCatalogItems(updatedCatalog);
      cancelEditItem();
      setNotice('Catalog item saved');
      onUpdate?.();
    } catch (err) {
      console.error('Error updating catalog item:', err);
      alert('❌ Failed to update item');
    }
  };

  const handleCSVUpload = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith('.csv')) {
      alert('Please upload a CSV file');
      return;
    }

    setUploading(true);
    const reader = new FileReader();
    
    reader.onload = async (e) => {
      try {
        const text = e.target.result;
        const rows = text.split('\n').map(row => row.split(',').map(cell => cell.trim()));
        
        // Skip header row
        const dataRows = rows.slice(1).filter(row => row.length >= 3 && row[0]);
        
        // Parse: assume format is SKU, Description, Unit, Price
        const parsedItems = dataRows.map(row => ({
          sku: row[0] || '',
          description: row[1] || '',
          unit: row[2] || 'each',
          price: parseFloat(row[3]) || 0,
          lastUpdated: new Date()
        }));

        if (parsedItems.length === 0) {
          alert('No valid items found in CSV');
          setUploading(false);
          return;
        }

        const updatedCatalog = [...catalogItems, ...parsedItems];
        
        await axios.put(`${API_BASE_URL}/api/suppliers/${supplier._id}`, {
          catalog: updatedCatalog
        }, authConfig());

        setCatalogItems(updatedCatalog);
        setNotice(`Imported ${parsedItems.length} items`);
      } catch (err) {
        console.error('Error parsing CSV:', err);
        alert('❌ Failed to parse CSV file. Expected format: SKU, Description, Unit, Price');
      } finally {
        setUploading(false);
        event.target.value = '';
      }
    };

    reader.readAsText(file);
  };

  const exportToCSV = () => {
    if (catalogItems.length === 0) {
      alert('No items to export');
      return;
    }

    const csv = [
      ['SKU', 'Description', 'Unit', 'Price', 'Last Updated'],
      ...catalogItems.map(item => [
        item.sku || '',
        item.description || '',
        item.unit || 'each',
        item.price || 0,
        item.lastUpdated ? format(new Date(item.lastUpdated), 'yyyy-MM-dd') : ''
      ])
    ].map(row => row.join(',')).join('\n');

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${supplier.name.replace(/\s+/g, '-')}-catalog-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  return (
    <div>
      {/* Header with Actions */}
      <div className="flex justify-between items-center mb-4">
        <div className="flex-1">
          <h3 className="text-lg font-bold text-black">Product Catalog</h3>
          <p className="text-sm text-gray-600">{catalogItems.length} items in catalog</p>
        </div>
        <div className="flex gap-2">
          <label className="bg-purple-500 text-white px-4 py-2 rounded hover:bg-purple-600 cursor-pointer font-medium">
            📤 Import CSV
            <input
              type="file"
              accept=".csv"
              onChange={handleCSVUpload}
              className="hidden"
              disabled={uploading}
            />
          </label>
          {catalogItems.length > 0 && (
            <button
              onClick={exportToCSV}
              className="bg-green-500 text-white px-4 py-2 rounded hover:bg-green-600 font-medium"
            >
              📥 Export CSV
            </button>
          )}
          <button
            onClick={() => setShowAddForm(!showAddForm)}
            className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600 font-medium"
          >
            {showAddForm ? 'Cancel' : '+ Add Item'}
          </button>
        </div>
      </div>

      {/* CSV Format Help */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 mb-4 text-sm">
        <p className="text-black font-medium">📄 CSV Format:</p>
        <p className="text-gray-600">
          <code className="bg-white px-2 py-1 rounded">SKU, Description, Unit, Price</code>
        </p>
        <p className="text-gray-600 text-xs mt-1">
          Example: <code className="bg-white px-1 rounded">LUM-2X4-8, 2x4 Lumber 8ft, each, 3.99</code>
        </p>
      </div>

      {/* Add Item Form */}
      {showAddForm && (
        <div className="bg-white border-2 border-blue-400 rounded-lg p-4 mb-4">
          <h4 className="font-bold text-black mb-3">Add Catalog Item</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label htmlFor="cat-sku" className="block text-base md:text-sm font-medium text-black mb-2">SKU</label>
              <input
                id="cat-sku"
                name="cat-sku"
                type="text"
                value={newItem.sku}
                onChange={(e) => setNewItem({ ...newItem, sku: e.target.value })}
                className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                placeholder="LUM-2X4-8"
              />
            </div>
            <div>
              <label htmlFor="cat-description" className="block text-sm font-medium text-black mb-1">Description *</label>
              <input
                id="cat-description"
                name="cat-description"
                type="text"
                value={newItem.description}
                onChange={(e) => setNewItem({ ...newItem, description: e.target.value })}
                className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                placeholder="2x4 Lumber 8ft"
              />
            </div>
            <div>
              <label htmlFor="cat-unit" className="block text-sm font-medium text-black mb-1">Unit</label>
              <select
                id="cat-unit"
                name="cat-unit"
                value={newItem.unit}
                onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })}
                className="w-full p-2 border border-gray-300 rounded text-black bg-white"
              >
                <option value="each">each</option>
                <option value="box">box</option>
                <option value="ft">ft</option>
                <option value="yd">yd</option>
                <option value="lb">lb</option>
                <option value="gallon">gallon</option>
                <option value="pack">pack</option>
              </select>
            </div>
            <div>
              <label htmlFor="cat-price" className="block text-sm font-medium text-black mb-1">Price *</label>
              <input
                id="cat-price"
                name="cat-price"
                type="number"
                step="0.01"
                value={newItem.price}
                onChange={(e) => setNewItem({ ...newItem, price: parseFloat(e.target.value) || 0 })}
                className="w-full p-2 border border-gray-300 rounded text-black bg-white"
                placeholder="0.00"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-3">
            <button
              onClick={() => {
                setShowAddForm(false);
                setNewItem({ sku: '', description: '', unit: 'each', price: 0 });
              }}
              className="px-3 py-1 border border-gray-300 rounded text-black bg-white hover:bg-gray-100 text-sm"
            >
              Cancel
            </button>
            <button
              onClick={handleAddItem}
              className="px-3 py-1 bg-blue-500 text-white rounded hover:bg-blue-600 text-sm font-medium"
            >
              Add to Catalog
            </button>
          </div>
        </div>
      )}

      {/* Search */}
      {catalogItems.length > 0 && (
        <div className="mb-4">
          <input
            type="text"
            placeholder="Search catalog by SKU or description..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full p-2 border border-gray-300 rounded text-black bg-white"
          />
        </div>
      )}

      {/* Catalog Items Table */}
      {catalogItems.length === 0 ? (
        <div className="bg-gray-50 border border-gray-300 rounded-lg p-8 text-center">
          <p className="text-gray-600 font-medium mb-2">No catalog items yet</p>
          <p className="text-sm text-gray-600">
            Add items manually or import from a CSV file to get started.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-gray-300 rounded-lg overflow-hidden">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left p-3 text-black font-semibold text-sm">SKU</th>
                <th className="text-left p-3 text-black font-semibold text-sm">Description</th>
                <th className="text-left p-3 text-black font-semibold text-sm">Unit</th>
                <th className="text-left p-3 text-black font-semibold text-sm">Price</th>
                <th className="text-left p-3 text-black font-semibold text-sm">Last Updated</th>
                <th className="text-left p-3 text-black font-semibold text-sm">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCatalog.map((item, idx) => (
                <tr key={idx} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="p-3 text-gray-600 text-sm">
                    {editingIndex === idx ? (
                      <input
                        aria-label="Edit Catalog SKU"
                        value={editItem.sku}
                        onChange={(e) => setEditItem({ ...editItem, sku: e.target.value })}
                        className="w-full p-1 border border-gray-300 rounded text-black bg-white"
                      />
                    ) : (
                      item.sku || '-'
                    )}
                  </td>
                  <td className="p-3 text-black">
                    {editingIndex === idx ? (
                      <input
                        aria-label="Edit Catalog Description"
                        value={editItem.description}
                        onChange={(e) => setEditItem({ ...editItem, description: e.target.value })}
                        className="w-full p-1 border border-gray-300 rounded text-black bg-white"
                      />
                    ) : (
                      item.description
                    )}
                  </td>
                  <td className="p-3 text-gray-600 text-sm">
                    {editingIndex === idx ? (
                      <select
                        aria-label="Edit Catalog Unit"
                        value={editItem.unit}
                        onChange={(e) => setEditItem({ ...editItem, unit: e.target.value })}
                        className="w-full p-1 border border-gray-300 rounded text-black bg-white"
                      >
                        <option value="each">each</option>
                        <option value="box">box</option>
                        <option value="ft">ft</option>
                        <option value="yd">yd</option>
                        <option value="lb">lb</option>
                        <option value="gallon">gallon</option>
                        <option value="pack">pack</option>
                      </select>
                    ) : (
                      item.unit
                    )}
                  </td>
                  <td className="p-3 text-black font-semibold">
                    {editingIndex === idx ? (
                      <input
                        aria-label="Edit Catalog Price"
                        type="number"
                        step="0.01"
                        value={editItem.price}
                        onChange={(e) => setEditItem({ ...editItem, price: parseFloat(e.target.value) || 0 })}
                        className="w-24 p-1 border border-gray-300 rounded text-black bg-white"
                      />
                    ) : (
                      `$${item.price?.toFixed(2)}`
                    )}
                  </td>
                  <td className="p-3 text-gray-600 text-xs">
                    {item.lastUpdated ? format(new Date(item.lastUpdated), 'MMM d, yyyy') : '-'}
                  </td>
                  <td className="p-3">
                    {editingIndex === idx ? (
                      <div className="flex gap-2">
                        <button
                          onClick={handleSaveEditedItem}
                          className="text-blue-600 hover:text-blue-800 text-sm"
                        >
                          Save
                        </button>
                        <button
                          onClick={cancelEditItem}
                          className="text-gray-600 hover:text-gray-800 text-sm"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          onClick={() => startEditItem(item, idx)}
                          className="text-blue-600 hover:text-blue-800 text-sm"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDeleteItem(item)}
                          className="text-red-600 hover:text-red-800 text-sm"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          
          {filteredCatalog.length === 0 && searchTerm && (
            <div className="p-4 text-center text-gray-600">
              No items match "{searchTerm}"
            </div>
          )}
        </div>
      )}

      {/* Quick Stats */}
      {catalogItems.length > 0 && (
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-gray-50 border border-gray-300 rounded p-3">
            <p className="text-base md:text-sm text-gray-600">Total Items</p>
            <p className="text-2xl font-bold text-black">{catalogItems.length}</p>
          </div>
          <div className="bg-gray-50 border border-gray-300 rounded p-3">
            <p className="text-sm text-gray-600">Avg Price</p>
            <p className="text-2xl font-bold text-black">
              ${catalogItems.length > 0 
                ? (catalogItems.reduce((sum, i) => sum + (i.price || 0), 0) / catalogItems.length).toFixed(2)
                : '0.00'
              }
            </p>
          </div>
          <div className="bg-gray-50 border border-gray-300 rounded p-3">
            <p className="text-sm text-gray-600">Last Updated</p>
            <p className="text-sm font-medium text-black">
              {catalogItems.length > 0 && catalogItems[0].lastUpdated
                ? format(new Date(catalogItems[0].lastUpdated), 'MMM d, yyyy')
                : 'N/A'
              }
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

