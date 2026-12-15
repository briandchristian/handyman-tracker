import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';
import { INVENTORY_CATEGORIES } from '../constants/inventoryCategories';
import { findItemBySku, normalizeSkuCode } from '../utils/inventorySkuMatch';
import { duplicateIdentityGroups } from '../utils/inventoryIdentity';
import {
  bidLineJumpGroups,
  bidLineJumpLabel,
  bidLineJumpPath,
  readBidLineJumps,
  rememberBidLineJump,
} from '../utils/bidLineJump';
import {
  jobLineJumpGroups,
  jobLineJumpLabel,
  jobLineJumpPath,
  readJobLineJumps,
  rememberJobLineJump,
} from '../utils/jobLineJump';
import { inventoryActivity } from '../utils/inventoryActivity';
import BarcodeScanner from './BarcodeScanner';
import AdiPartPriceCheck from './AdiPartPriceCheck';
import FormStatus from './FormStatus';
import ItemModal from './ItemEditor';
import AddToJobModal from './AddToJobModal';
import AddToBidModal from './AddToBidModal';
import StockAdjustModal from './StockAdjustModal';

export default function Inventory() {
  const [searchParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [stockFilter, setStockFilter] = useState(''); // 'all', 'low', 'out'
  const [selectedItem, setSelectedItem] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [customers, setCustomers] = useState([]);
  const [activityItem, setActivityItem] = useState(null);
  const [activity, setActivity] = useState(null);
  const [jobItem, setJobItem] = useState(null);
  const [bidItem, setBidItem] = useState(null);
  const [bidJumps, setBidJumps] = useState(() => readBidLineJumps());
  const [jobJumps, setJobJumps] = useState(() => readJobLineJumps());
  const [saveNotice, setSaveNotice] = useState('');

  const categories = INVENTORY_CATEGORIES;

  useEffect(() => {
    fetchInventory();
    fetchSuppliers();
    fetchCustomers();
  }, []);

  const fetchSuppliers = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/suppliers`, authConfig());
      setSuppliers(res.data.suppliers || []);
    } catch (err) {
      console.error('Error fetching suppliers:', err);
    }
  };

  const fetchCustomers = async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/customers`, authConfig());
      setCustomers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Error fetching jobs for inventory adjust:', err);
    }
  };

  const fetchInventory = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API_BASE_URL}/api/inventory`, authConfig());
      setItems(res.data);
    } catch (err) {
      console.error('Error fetching inventory:', err);
      alert('Failed to load inventory');
    } finally {
      setLoading(false);
    }
  };

  const getStockStatus = (item) => {
    if (item.currentStock === 0) return 'out';
    if (item.currentStock < item.parLevel && item.parLevel > 0) return 'low';
    return 'good';
  };

  const getStockBadge = (status) => {
    const badges = {
      'good': 'bg-green-100 text-green-800',
      'low': 'bg-orange-100 text-orange-800',
      'out': 'bg-red-100 text-red-800'
    };
    return badges[status] || 'bg-gray-100 text-gray-800';
  };

  const getStockLabel = (status) => {
    const labels = {
      'good': '✓ Good Stock',
      'low': '⚠️ Low Stock',
      'out': '❌ Out of Stock'
    };
    return labels[status] || 'Unknown';
  };

  const duplicateGroups = duplicateIdentityGroups(items);

  const filteredItems = items.filter(item => {
    // Search filter - search by name OR SKU
    if (searchTerm) {
      const search = searchTerm.toLowerCase();
      const matchesName = item.name.toLowerCase().includes(search);
      const matchesSKU = item.sku && item.sku.toLowerCase().includes(search);
      const matchesPart = item.supplierPartNumber && item.supplierPartNumber.toLowerCase().includes(search);
      if (!matchesName && !matchesSKU && !matchesPart) {
        return false;
      }
    }
    // Category filter
    if (categoryFilter && item.category !== categoryFilter) {
      return false;
    }
    // Stock filter
    if (stockFilter === 'low') {
      const status = getStockStatus(item);
      // Show both low and out of stock when filtering by 'low'
      if (status !== 'low' && status !== 'out') {
        return false;
      }
    }
    if (stockFilter === 'out' && getStockStatus(item) !== 'out') {
      return false;
    }
    return true;
  });

  // Calculate stats
  const stats = {
    total: items.length,
    lowStock: items.filter(i => getStockStatus(i) === 'low').length,
    outOfStock: items.filter(i => getStockStatus(i) === 'out').length,
    goodStock: items.filter(i => getStockStatus(i) === 'good').length,
    totalValue: items.reduce(
      (sum, i) => sum + i.currentStock * (Number(i.lastPrice) || 0),
      0
    )
  };

  const openItemDetail = (item) => {
    setSelectedItem(item);
    setShowModal(true);
  };

  const openStockAdjust = (item) => {
    setSelectedItem(item);
    setShowAdjustModal(true);
  };

  /**
   * Delete removes the shelf record and its stock history.
   * Stock still on hand is named in the confirmation. Cancelling leaves the item.
   */
  const deleteItem = async (item) => {
    const stock = Number(item.currentStock) || 0;
    const unit = item.unit || 'each';
    const stockNote = stock > 0 ? ` ${stock} ${unit} will leave the shelf.` : '';
    if (!window.confirm(`Delete ${item.name}?${stockNote}`)) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/inventory/${item._id}`, authConfig());
      if (activityItem?._id === item._id) {
        setActivityItem(null);
        setActivity(null);
      }
      await fetchInventory();
    } catch (err) {
      alert(err.response?.data?.msg || 'Failed to delete this inventory item');
    }
  };

  const openActivity = async (item) => {
    setActivityItem(item);
    setActivity(null);
    try {
      const res = await axios.get(`${API_BASE_URL}/api/inventory/${item._id}/movements`, authConfig());
      setActivity(inventoryActivity(res.data));
    } catch (err) {
      setActivity({ purchased: 0, used: 0, rows: [], error: err.response?.data?.msg || 'Could not load stock activity' });
    }
  };

  const moneyText = (value) => (
    value == null || Number.isNaN(Number(value))
      ? '—'
      : `$${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  );

  const handleBarcodeScan = (code) => {
    const normalized = normalizeSkuCode(code);
    if (!normalized) return;

    setShowScanner(false);

    const found = findItemBySku(items, normalized);
    if (found) {
      openStockAdjust(found);
      return;
    }

    // New product: open Add Item with SKU prefilled from scan
    setSelectedItem({
      name: '',
      sku: normalized,
      supplierPartNumber: '',
      description: '',
      category: '',
      currentStock: 0,
      parLevel: 0,
      unit: 'each',
      lastPrice: 0,
      autoReorder: false,
      preferredSupplier: '',
      isNew: true,
    });
    setShowModal(true);
  };

  if (loading) {
    return (
      <div className="p-8 text-black max-w-6xl mx-auto">
        <h1 className="text-2xl mb-4 text-black">Inventory Management</h1>
        <p className="text-black">Loading inventory...</p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 text-black max-w-6xl mx-auto">
      <FormStatus message={saveNotice} tone="success" />
      {jobLineJumpGroups(jobJumps).length > 0 ? (
        <section aria-label="Jump to job lines" className="sticky top-16 z-30 mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
          <p className="mb-2 text-sm text-slate-700">Add more parts from this list, then jump. Each job keeps every part added to it.</p>
          <div className="flex flex-col gap-3">
            {jobLineJumpGroups(jobJumps).map((group) => (
              <div key={`${group.customerId}:${group.jobId}`} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-medium text-slate-900">{group.itemNames.join(', ')}</p>
                <Link to={jobLineJumpPath(group.customerId, group.jobId, group.lineIds)} className="btn-primary text-sm">
                  {jobLineJumpLabel(group)}
                </Link>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {bidLineJumpGroups(bidJumps).length > 0 ? (
        <section aria-label="Jump to bid lines" className="sticky top-16 z-30 mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-4">
          <p className="mb-2 text-sm text-slate-700">Add more parts from this list, then jump. Each bid keeps every part added to it.</p>
          <div className="flex flex-col gap-3">
            {bidLineJumpGroups(bidJumps).map((group) => (
              <div key={`${group.customerId}:${group.bidId}`} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm font-medium text-slate-900">{group.itemNames.join(', ')}</p>
                <Link to={bidLineJumpPath(group.customerId, group.bidId, group.lineIds)} className="btn-primary text-sm">
                  {bidLineJumpLabel(group)}
                </Link>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {/* Header */}
      <div className="mb-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
          <div className="flex gap-2 flex-wrap w-full sm:w-auto">
            <Link to="/suppliers" className="btn-staff flex-1 sm:flex-none text-sm">
              Suppliers
            </Link>
            <Link to="/suppliers" className="btn-staff flex-1 sm:flex-none text-sm">
              Create PO
            </Link>
            <Link to="/purchase-orders" className="btn-staff flex-1 sm:flex-none text-sm">
              View POs
            </Link>
            <button
              onClick={() => setShowScanner(true)}
              className="btn-staff flex-1 sm:flex-none text-sm"
            >
              Scan Barcode
            </button>
          </div>
          <button
            onClick={() => {
              setSelectedItem({ 
                name: '', 
                sku: '', 
                supplierPartNumber: '',
                category: '', 
                currentStock: 0, 
                parLevel: 0, 
                unit: 'each',
                lastPrice: 0,
                autoReorder: false,
                isNew: true 
              });
              setShowModal(true);
            }}
            className="btn-primary w-full sm:w-auto text-sm"
          >
            + Add Item
          </button>
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-black">Inventory Management</h1>
        <p className="text-gray-600 mt-2 text-base md:text-sm">Track stock levels and unit prices</p>
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
        <div className="bg-white border border-gray-300 rounded-lg p-4 md:p-4">
          <p className="text-gray-600 text-base md:text-sm">Total Items</p>
          <p className="text-3xl font-bold text-black">{stats.total}</p>
        </div>
        <div className="bg-white border border-gray-300 rounded-lg p-4 md:p-4">
          <p className="text-gray-600 text-base md:text-sm">Good Stock</p>
          <p className="text-3xl font-bold text-green-600">{stats.goodStock}</p>
        </div>
        <div className="bg-white border border-gray-300 rounded-lg p-4 md:p-4 cursor-pointer hover:bg-gray-50" onClick={() => setStockFilter('low')}>
          <p className="text-gray-600 text-base md:text-sm">Low Stock</p>
          <p className="text-3xl font-bold text-orange-600">{stats.lowStock}</p>
        </div>
        <div className="bg-white border border-gray-300 rounded-lg p-4 md:p-4 cursor-pointer hover:bg-gray-50" onClick={() => setStockFilter('out')}>
          <p className="text-gray-600 text-base md:text-sm">Out of Stock</p>
          <p className="text-3xl font-bold text-red-600">{stats.outOfStock}</p>
        </div>
        <div
          className="bg-white border border-gray-300 rounded-lg p-4 md:p-4"
          title="Total estimated value: current stock × unit price per item (set unit price when editing an item)."
        >
          <p className="text-gray-600 text-base md:text-sm">Est. Value</p>
          <p className="text-2xl font-bold text-black">
            ${stats.totalValue.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </p>
        </div>
      </div>

      <AdiPartPriceCheck suppliers={suppliers} onAdded={fetchInventory} />

      {/* Filters */}
      <div className="bg-white border border-gray-300 rounded-lg p-4 md:p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label htmlFor="search-inventory" className="block text-base md:text-sm font-medium text-black mb-2">Search</label>
            <input
              id="search-inventory"
              name="search-inventory"
              type="text"
              placeholder="Search by name or part number..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
            />
          </div>
          <div>
            <label htmlFor="category-filter" className="block text-base md:text-sm font-medium text-black mb-2">Category</label>
            <select
              id="category-filter"
              name="category-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
            >
              <option value="">All Categories</option>
              {categories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="stock-filter" className="block text-base md:text-sm font-medium text-black mb-2">Stock Status</label>
            <select
              id="stock-filter"
              name="stock-filter"
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
            >
              <option value="">All Stock Levels</option>
              <option value="low">Low Stock Only</option>
              <option value="out">Out of Stock Only</option>
            </select>
          </div>
          <div className="flex items-end">
            <button
              onClick={() => {
                setSearchTerm('');
                setCategoryFilter('');
                setStockFilter('');
              }}
              className="text-blue-600 hover:text-blue-800 text-base md:text-sm font-medium py-3 md:py-0"
            >
              Clear Filters
            </button>
          </div>
        </div>
      </div>

      {duplicateGroups.length > 0 && (
        <div role="status" aria-label="Possible duplicate items" className="mb-4 bg-amber-50 border border-amber-300 rounded-lg p-4 text-sm text-black">
          <p className="font-medium">These rows may be the same item</p>
          <ul className="mt-2 list-disc pl-5">
            {duplicateGroups.map((group) => (
              <li key={group.map((entry) => entry._id).join('-')}>
                {group.map((entry) => entry.name).join(' and ')}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-slate-700">
            Edit one of them and choose Merge items. The barcode and the supplier part stay on the item you keep, and the quantities are added.
          </p>
        </div>
      )}

      {/* Inventory Table. The name row stays under the nav while the list scrolls. */}
      <div className="bg-white border border-gray-300 rounded-lg shadow-sm">
        {filteredItems.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-gray-600 mb-4 text-base md:text-sm">
              {items.length === 0 ? 'No inventory items yet.' : 'No items match your filters.'}
            </p>
            {items.length === 0 && (
              <button
                onClick={() => {
                  setSelectedItem({ 
                    name: '', 
                    sku: '', 
                    supplierPartNumber: '',
                    category: '', 
                    currentStock: 0, 
                    parLevel: 0, 
                    unit: 'each',
                    lastPrice: 0,
                    autoReorder: false,
                    isNew: true 
                  });
                  setShowModal(true);
                }}
                className="bg-blue-500 text-white px-4 py-3 md:py-2 rounded hover:bg-blue-600 text-base md:text-sm font-medium"
              >
                Add Your First Item
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card Layout. The column names stay on screen while the cards scroll. */}
            <div
              role="row"
              aria-label="Inventory columns"
              className="sticky top-[84px] z-20 flex flex-wrap gap-x-4 gap-y-1 border-b border-gray-200 bg-gray-50 px-4 py-3 text-sm font-semibold text-black shadow-sm md:hidden lg:top-[65px]"
            >
              {['Item Name', 'Part number', 'Category', 'Stock', 'Unit price', 'Status', 'Supplier', 'Actions'].map((label) => (
                <span key={label}>{label}</span>
              ))}
            </div>
            <div className="md:hidden space-y-4 p-4">
              {filteredItems.map(item => {
                const stockStatus = getStockStatus(item);
                return (
                  <div key={item._id} className="border border-gray-200 rounded-lg p-4 bg-white">
                    <div className="flex justify-between items-start mb-3">
                      <button
                        onClick={() => openItemDetail(item)}
                        className="text-blue-600 hover:text-blue-800 font-semibold text-left text-lg flex-1"
                      >
                        {item.name}
                      </button>
                      <span className={`px-3 py-1 rounded text-sm ml-2 ${getStockBadge(stockStatus)}`}>
                        {getStockLabel(stockStatus)}
                      </span>
                    </div>
                    
                    <div className="space-y-2 text-base">
                      <div className="flex justify-between">
                        <span className="text-gray-600">Part number:</span>
                        <span className="text-black">{item.supplierPartNumber || '—'}</span>
                      </div>
                      {item.category && (
                        <div className="flex justify-between items-center">
                          <span className="text-gray-600">Category:</span>
                          <span className="bg-blue-100 text-blue-800 text-sm px-3 py-1 rounded">
                            {item.category}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between items-center">
                        <span className="text-gray-600">Stock:</span>
                        <div className="flex items-center gap-2">
                          <span className="text-black font-semibold">{item.currentStock} {item.unit}</span>
                          <button
                            onClick={() => openStockAdjust(item)}
                            className="text-blue-600 hover:text-blue-800 text-base font-bold px-2 py-1 bg-blue-50 rounded"
                            title="Adjust stock"
                          >
                            ±
                          </button>
                        </div>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-gray-600">Unit price:</span>
                        <span className="text-black">
                          {(Number(item.lastPrice) || 0) > 0
                            ? `$${(Number(item.lastPrice) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : '—'}
                        </span>
                      </div>
                      {item.preferredSupplier?.name && (
                        <div className="flex justify-between">
                          <span className="text-gray-600">Supplier:</span>
                          <span className="text-black">{item.preferredSupplier.name}</span>
                        </div>
                      )}
                    </div>
                    
                    <div className="mt-4 pt-4 border-t border-gray-200">
                      <button
                        onClick={() => openItemDetail(item)}
                        className="w-full bg-blue-500 text-white text-center py-3 rounded hover:bg-blue-600 font-medium"
                      >
                        Edit Item
                      </button>
                      <button
                        type="button"
                        onClick={() => openActivity(item)}
                        className="mt-2 w-full border border-slate-300 bg-white text-slate-800 text-center py-3 rounded font-medium"
                      >
                        {`Activity for ${item.name}`}
                      </button>
                      <button
                        type="button"
                        aria-label={`Add ${item.name} to a job`}
                        onClick={() => setJobItem(item)}
                        className="mt-2 w-full border border-slate-300 bg-white text-slate-800 text-center py-3 rounded font-medium"
                      >
                        Add to job
                      </button>
                      <button
                        type="button"
                        aria-label={`Add ${item.name} to a bid`}
                        onClick={() => setBidItem(item)}
                        className="mt-2 w-full border border-slate-300 bg-white text-slate-800 text-center py-3 rounded font-medium"
                      >
                        Add to bid
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${item.name}`}
                        onClick={() => deleteItem(item)}
                        className="mt-2 w-full border border-red-300 bg-white text-red-800 text-center py-3 rounded font-medium"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table Layout. border-separate lets the header stick to the page. */}
            <div className="hidden md:block">
              <table className="w-full border-separate border-spacing-0 min-w-[1024px]">
                <thead>
                  <tr>
                    {['Item Name', 'Part number', 'Category', 'Stock', 'Unit price', 'Status', 'Supplier', 'Actions'].map((label) => (
                      <th key={label} className="sticky top-[84px] z-20 border-b border-gray-200 bg-gray-50 p-4 text-left text-sm font-semibold text-black lg:top-[65px]">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map(item => {
                    const stockStatus = getStockStatus(item);
                    return (
                      <tr key={item._id} className="border-b border-gray-100 hover:bg-gray-50">
                        <td className="p-4">
                          <button
                            onClick={() => openItemDetail(item)}
                            className="text-blue-600 hover:text-blue-800 font-semibold text-left text-sm"
                          >
                            {item.name}
                          </button>
                        </td>
                        <td className="p-4 text-gray-600 text-sm">{item.supplierPartNumber || '—'}</td>
                        <td className="p-4">
                          {item.category && (
                            <span className="bg-blue-100 text-blue-800 text-xs px-2 py-1 rounded">
                              {item.category}
                            </span>
                          )}
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-2">
                            <span className="text-black font-semibold text-sm">{item.currentStock}</span>
                            <span className="text-gray-600 text-sm">{item.unit}</span>
                            <button
                              onClick={() => openStockAdjust(item)}
                              className="text-blue-600 hover:text-blue-800 text-xs font-bold px-2 py-1"
                              title="Adjust stock"
                            >
                              ±
                            </button>
                          </div>
                        </td>
                        <td className="p-4 text-black text-sm tabular-nums">
                          {(Number(item.lastPrice) || 0) > 0
                            ? `$${(Number(item.lastPrice) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                            : '—'}
                        </td>
                        <td className="p-4">
                          <span className={`px-2 py-1 rounded text-xs font-medium ${getStockBadge(stockStatus)}`}>
                            {getStockLabel(stockStatus)}
                          </span>
                        </td>
                        <td className="p-4 text-gray-600 text-sm">
                          {item.preferredSupplier?.name || '-'}
                        </td>
                        <td className="p-4">
                          <div className="flex gap-2">
                            <button
                              onClick={() => openItemDetail(item)}
                              className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => openActivity(item)}
                              className="text-slate-800 hover:text-slate-950 text-sm font-medium"
                            >
                              {`Activity for ${item.name}`}
                            </button>
                            <button
                              type="button"
                              aria-label={`Add ${item.name} to a job`}
                              onClick={() => setJobItem(item)}
                              className="text-slate-800 hover:text-slate-950 text-sm font-medium"
                            >
                              Add to job
                            </button>
                            <button
                              type="button"
                              aria-label={`Add ${item.name} to a bid`}
                              onClick={() => setBidItem(item)}
                              className="text-slate-800 hover:text-slate-950 text-sm font-medium"
                            >
                              Add to bid
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete ${item.name}`}
                              onClick={() => deleteItem(item)}
                              className="text-red-700 hover:text-red-900 text-sm font-medium"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        {activityItem && activity ? (
          <section aria-label={`Stock activity for ${activityItem.name}`} className="border-t border-slate-200 p-4">
            <h3 className="text-base font-semibold text-slate-900">{activityItem.name}</h3>
            {activity.error ? <p className="mt-2 text-sm text-red-700">{activity.error}</p> : (
              <>
                <p className="mt-2 text-sm text-slate-700">Purchased {activity.purchased} · Used {activity.used}</p>
                {activity.rows.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-600">No stock activity yet.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {activity.rows.map((row, index) => (
                      <li key={`${row.label}-${index}`} className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800">
                        {`${row.label} ${row.quantity} · Cost ${moneyText(row.unitCost)} · Sold ${moneyText(row.unitPrice)}`}
                        {row.job ? ` · ${row.job}` : ''}
                        {row.onHand != null ? ` · On hand ${row.onHand}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        ) : null}
      </div>

      {/* Item Detail/Edit Modal */}
      {showModal && selectedItem && (
        <ItemModal
          item={selectedItem}
          items={items}
          suppliers={suppliers}
          categories={categories}
          onClose={() => {
            setShowModal(false);
            setSelectedItem(null);
          }}
          onSave={(message) => {
            setShowModal(false);
            setSelectedItem(null);
            if (message) setSaveNotice(message);
            fetchInventory();
          }}
        />
      )}

      {jobItem ? (
        <AddToJobModal
          item={jobItem}
          customers={customers}
          onClose={() => setJobItem(null)}
          onSave={async (result) => {
            const message = typeof result === 'string' ? result : result?.message;
            if (result && typeof result === 'object' && result.jump) {
              setJobJumps(rememberJobLineJump(result.jump));
            }
            setJobItem(null);
            if (message) setSaveNotice(message);
            await fetchInventory();
          }}
        />
      ) : null}

      {bidItem ? (
        <AddToBidModal
          item={bidItem}
          customers={customers}
          onClose={() => setBidItem(null)}
          onSave={async (result) => {
            const message = typeof result === 'string' ? result : result?.message;
            if (result && typeof result === 'object' && result.jump) {
              setBidJumps(rememberBidLineJump(result.jump));
            }
            setBidItem(null);
            if (message) setSaveNotice(message);
            await fetchInventory();
          }}
        />
      ) : null}

      {/* Stock Adjustment Modal */}
      {showAdjustModal && selectedItem && (
        <StockAdjustModal
          item={selectedItem}
          customers={customers}
          onClose={() => {
            setShowAdjustModal(false);
            setSelectedItem(null);
          }}
          onSave={(message) => {
            setShowAdjustModal(false);
            setSelectedItem(null);
            if (message) setSaveNotice(message);
            fetchInventory();
          }}
        />
      )}

      {/* Barcode Scanner */}
      {showScanner && (
        <BarcodeScanner
          title="Scan Item Barcode"
          onScan={handleBarcodeScan}
          onClose={() => setShowScanner(false)}
        />
      )}

    </div>
  );
}
