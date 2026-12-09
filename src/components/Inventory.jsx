import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { format } from 'date-fns';
import API_BASE_URL from '../config/api';
import { INVENTORY_CATEGORIES } from '../constants/inventoryCategories';
import { findItemBySku, normalizeSkuCode } from '../utils/inventorySkuMatch';
import { duplicateIdentityGroups, mergedInventoryFields } from '../utils/inventoryIdentity';
import { bidsForInventory, filterJobs, jobsFromCustomers, serviceJobsForInventory } from '../utils/inventoryJobs';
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
import { lineForInventoryOnJob } from '../../server/lib/inventoryJobLine.js';
import { lineForInventoryOnBid } from '../../server/lib/inventoryBidLine.js';
import { inventoryActivity } from '../utils/inventoryActivity';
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
import AdiPartPriceCheck from './AdiPartPriceCheck';
import FormStatus from './FormStatus';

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
      const token = localStorage.getItem('token');
      const res = await axios.get(`${API_BASE_URL}/api/suppliers`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setSuppliers(res.data.suppliers || []);
    } catch (err) {
      console.error('Error fetching suppliers:', err);
    }
  };

  const fetchCustomers = async () => {
    try {
      const token = localStorage.getItem('token');
      const res = await axios.get(`${API_BASE_URL}/api/customers`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setCustomers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Error fetching jobs for inventory adjust:', err);
    }
  };

  const fetchInventory = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('token');
      const res = await axios.get(`${API_BASE_URL}/api/inventory`, {
        headers: { Authorization: `Bearer ${token}` }
      });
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
      await axios.delete(`${API_BASE_URL}/api/inventory/${item._id}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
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
      const res = await axios.get(`${API_BASE_URL}/api/inventory/${item._id}/movements`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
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
function ItemModal({ item, items = [], suppliers, categories, onClose, onSave }) {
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
      const token = localStorage.getItem('token');
      await axios.post(
        `${API_BASE_URL}/api/inventory/merge`,
        { keeperId: item._id, removeId: other._id },
        { headers: { Authorization: `Bearer ${token}` } }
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
      const token = localStorage.getItem('token');
      const lastPrice = Math.max(0, parseFloat(String(unitPriceText).replace(/,/g, '')) || 0);
      const payload = {
        ...formData,
        lastPrice,
        ...(priceInfo?.adiQuote ? { adiQuote: priceInfo.adiQuote } : {}),
      };
      if (item.isNew) {
        await axios.post(`${API_BASE_URL}/api/inventory`, payload, {
          headers: { Authorization: `Bearer ${token}` }
        });
        onSave('Inventory item saved');
      } else {
        await axios.put(`${API_BASE_URL}/api/inventory/${item._id}`, payload, {
          headers: { Authorization: `Bearer ${token}` }
        });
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

      const token = localStorage.getItem('token');
      await axios.put(
        `${API_BASE_URL}/api/inventory/${item._id}`,
        {
          ...formData,
          lastPrice: info.lastPrice,
          adiQuote: info.adiQuote,
          ...(priceChange ? { priceChange } : {}),
        },
        { headers: { Authorization: `Bearer ${token}` } }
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
      const token = localStorage.getItem('token');
      const lastPrice = Math.max(0, parseFloat(String(unitPriceText).replace(/,/g, '')) || trackedPrice || 0);
      await axios.put(
        `${API_BASE_URL}/api/inventory/${item._id}`,
        {
          ...formData,
          lastPrice,
          replacePriceHistory: true,
          priceHistory: nextHistory,
        },
        { headers: { Authorization: `Bearer ${token}` } }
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

function AddToJobModal({ item, customers = [], onClose, onSave }) {
  const [jobKey, setJobKey] = useState('');
  const [jobQuery, setJobQuery] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const jobs = filterJobs(serviceJobsForInventory(customers), jobQuery);
  const onHand = Number(item.currentStock) || 0;
  const cue = onHand > 0 ? `In stock, ${onHand} on hand` : 'Out of stock';
  const cost = Number(item.lastPrice);
  const costText = Number.isFinite(cost)
    ? `$${cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : '—';

  const handleSave = async () => {
    const built = lineForInventoryOnJob(item, { quantity, price });
    if (built.error) {
      setError(built.error);
      return;
    }
    if (!jobKey.includes(':')) {
      setError('Choose a job');
      return;
    }
    const [customerId, jobId] = jobKey.split(':');
    const chosen = serviceJobsForInventory(customers).find((job) => job.value === jobKey);
    setSaving(true);
    setError('');
    try {
      const saved = await axios.post(`${API_BASE_URL}/api/inventory/${item._id}/add-to-job`, {
        customerId,
        jobId,
        quantity: Number(quantity),
        price: price === '' ? 0 : Number(price),
      }, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      const savedLines = Array.isArray(saved.data?.job?.chargeLines) ? saved.data.job.chargeLines : [];
      const addedLine = savedLines[savedLines.length - 1];
      await onSave({
        message: 'Part added to the job',
        jump: {
          customerId,
          jobId,
          lineId: addedLine?._id ? String(addedLine._id) : '',
          jobName: chosen?.name || saved.data?.job?.name || 'this job',
          itemName: item.name || addedLine?.description || 'this part',
        },
      });
    } catch (err) {
      setError(err.response?.data?.msg || 'Failed to add this part to the job');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto overscroll-contain bg-black/50 p-2 sm:p-4 py-4"
      role="dialog"
      aria-label={`Add ${item.name} to a job`}
    >
      <div className="bg-white rounded-lg shadow-xl max-w-md w-full max-h-[min(100dvh,100svh)] sm:max-h-[90vh] flex flex-col overflow-hidden my-auto">
        <div className="bg-white border-b border-gray-300 p-4 md:p-6 flex justify-between items-center shrink-0">
          <h2 className="text-xl font-bold text-black">Add to job</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-600 hover:text-gray-900 text-3xl md:text-2xl font-bold w-11 h-11 md:w-8 md:h-8 flex items-center justify-center"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className="p-4 md:p-6 space-y-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
          <div>
            <p className="font-semibold text-black text-lg">{item.name}</p>
            <p className={`mt-1 text-sm font-medium ${onHand > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>{cue}</p>
            <p className="mt-1 text-sm text-gray-600">Cost {costText}</p>
          </div>
          <div>
            <label htmlFor="find-service-job" className="block text-base md:text-sm font-medium text-black mb-2">
              Find a job
            </label>
            <input
              id="find-service-job"
              type="search"
              value={jobQuery}
              onChange={(event) => setJobQuery(event.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
              placeholder="Search by customer, job, or number"
            />
          </div>
          <div>
            <label htmlFor="add-to-job" className="block text-base md:text-sm font-medium text-black mb-2">
              Job
            </label>
            <select
              id="add-to-job"
              value={jobKey}
              onChange={(event) => setJobKey(event.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
            >
              <option value="">Choose a job</option>
              {jobs.map((job) => (
                <option key={job.value} value={job.value}>{job.label}</option>
              ))}
            </select>
            {jobs.length === 0 ? <p className="text-sm text-gray-600 mt-1">No jobs yet</p> : null}
          </div>
          <div>
            <label htmlFor="add-to-job-quantity" className="block text-base md:text-sm font-medium text-black mb-2">
              Quantity
            </label>
            <input
              id="add-to-job-quantity"
              type="number"
              min="0"
              step="1"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
            />
          </div>
          <div>
            <label htmlFor="add-to-job-price" className="block text-base md:text-sm font-medium text-black mb-2">
              Price
            </label>
            <input
              id="add-to-job-price"
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
              placeholder="Price charged on the job"
            />
          </div>
          {error ? <p className="text-sm text-red-700" role="alert">{error}</p> : null}
        </div>
        <div className="sticky bottom-0 bg-gray-50 border-t border-gray-300 p-4 md:p-6 flex flex-col sm:flex-row justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-3 md:px-4 md:py-2 border border-gray-300 rounded text-black bg-white hover:bg-gray-100 font-medium text-base md:text-sm"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-6 py-3 md:px-4 md:py-2 bg-blue-500 text-white rounded hover:bg-blue-600 font-medium text-base md:text-sm"
          >
            Add to this job
          </button>
        </div>
      </div>
    </div>
  );
}

function moneyLabel(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Quote a shelf part on a bid. The customer price is the cost plus that bid's markup.
 * The part stays on the shelf.
 */
function AddToBidModal({ item, customers = [], onClose, onSave }) {
  const [bidKey, setBidKey] = useState('');
  const [bidQuery, setBidQuery] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const bids = filterJobs(bidsForInventory(customers), bidQuery);
  const selected = bids.find((bid) => bid.value === bidKey);
  const onHand = Number(item.currentStock) || 0;
  const cue = onHand > 0 ? `In stock, ${onHand} on hand` : 'Out of stock';
  const built = lineForInventoryOnBid(item, {
    quantity,
    markupPercent: selected ? selected.markupPercent : 30,
  });
  const customerPrice = selected && built.line ? moneyLabel(built.line.estimate) : '';

  const handleSave = async () => {
    if (built.error) {
      setError(built.error);
      return;
    }
    if (!bidKey.includes(':')) {
      setError('Choose a bid');
      return;
    }
    const [customerId, bidId] = bidKey.split(':');
    const chosen = bidsForInventory(customers).find((bid) => bid.value === bidKey);
    setSaving(true);
    setError('');
    try {
      const saved = await axios.post(`${API_BASE_URL}/api/inventory/${item._id}/add-to-bid`, {
        customerId,
        bidId,
        quantity: Number(quantity),
      }, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      const savedLines = Array.isArray(saved.data?.bid?.lines) ? saved.data.bid.lines : [];
      const addedLine = savedLines[savedLines.length - 1];
      await onSave({
        message: 'Part added to the bid',
        jump: {
          customerId,
          bidId,
          lineId: addedLine?._id ? String(addedLine._id) : '',
          bidName: chosen?.bidName || saved.data?.bid?.name || 'this bid',
          itemName: item.name || addedLine?.description || 'this part',
        },
      });
    } catch (err) {
      setError(err.response?.data?.msg || 'Failed to add this part to the bid');
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto overscroll-contain bg-black/50 p-2 sm:p-4 py-4"
      role="dialog"
      aria-label={`Add ${item.name} to a bid`}
    >
      <div className="bg-white rounded-lg shadow-xl max-w-md w-full max-h-[min(100dvh,100svh)] sm:max-h-[90vh] flex flex-col overflow-hidden my-auto">
        <div className="bg-white border-b border-gray-300 p-4 md:p-6 flex justify-between items-center shrink-0">
          <h2 className="text-xl font-bold text-black">Add to bid</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-600 hover:text-gray-900 text-3xl md:text-2xl font-bold w-11 h-11 md:w-8 md:h-8 flex items-center justify-center"
            aria-label="Close"
          >
            ×
          </button>
        </div>
        <div className="p-4 md:p-6 space-y-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
          <div>
            <p className="font-semibold text-black text-lg">{item.name}</p>
            <p className={`mt-1 text-sm font-medium ${onHand > 0 ? 'text-emerald-700' : 'text-amber-700'}`}>{cue}</p>
            <p className="mt-1 text-sm text-gray-600">Stays on the shelf. The quote uses the cost plus this bid&apos;s markup.</p>
            <p className="mt-1 text-sm text-gray-600">Cost {moneyLabel(item.lastPrice)}</p>
            {customerPrice ? <p className="mt-1 text-sm text-gray-600">Customer price {customerPrice}</p> : null}
          </div>
          <div>
            <label htmlFor="find-bid" className="block text-base md:text-sm font-medium text-black mb-2">
              Find a bid
            </label>
            <input
              id="find-bid"
              type="search"
              value={bidQuery}
              onChange={(event) => setBidQuery(event.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
              placeholder="Search by customer, bid, or number"
            />
          </div>
          <div>
            <label htmlFor="add-to-bid" className="block text-base md:text-sm font-medium text-black mb-2">
              Bid
            </label>
            <select
              id="add-to-bid"
              value={bidKey}
              onChange={(event) => setBidKey(event.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
            >
              <option value="">Choose a bid</option>
              {bids.map((bid) => (
                <option key={bid.value} value={bid.value}>{bid.label}</option>
              ))}
            </select>
            {bids.length === 0 ? <p className="text-sm text-gray-600 mt-1">No bids yet</p> : null}
          </div>
          <div>
            <label htmlFor="add-to-bid-quantity" className="block text-base md:text-sm font-medium text-black mb-2">
              Quantity
            </label>
            <input
              id="add-to-bid-quantity"
              type="number"
              min="0"
              step="1"
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
            />
          </div>
          {error ? <p className="text-sm text-red-700" role="alert">{error}</p> : null}
        </div>
        <div className="sticky bottom-0 bg-gray-50 border-t border-gray-300 p-4 md:p-6 flex flex-col sm:flex-row justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-3 md:px-4 md:py-2 border border-gray-300 rounded text-black bg-white hover:bg-gray-100 font-medium text-base md:text-sm"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-6 py-3 md:px-4 md:py-2 bg-blue-500 text-white rounded hover:bg-blue-600 font-medium text-base md:text-sm"
          >
            Add to this bid
          </button>
        </div>
      </div>
    </div>
  );
}

// Stock Adjustment Modal — add/remove units, or reconcile a physical count.
// A shortage (or a remove) can optionally be charged to a job so inventory
// and job cost stay in sync; restocks cannot be assigned to a job.
function StockAdjustModal({ item, customers = [], onClose, onSave }) {
  const [adjustment, setAdjustment] = useState(0);
  const [countedQty, setCountedQty] = useState(Number(item.currentStock) || 0);
  const [reason, setReason] = useState('');
  const [adjustmentType, setAdjustmentType] = useState('add'); // 'add' | 'remove' | 'count' | 'untracked'
  const [jobKey, setJobKey] = useState('');
  const [jobQuery, setJobQuery] = useState('');

  const book = Number(item.currentStock) || 0;
  const counted = Number(countedQty);
  const countedValue = Number.isFinite(counted) ? counted : 0;
  const missing = Math.max(0, book - countedValue);
  const found = Math.max(0, countedValue - book);
  const jobs = filterJobs(jobsFromCustomers(customers, item), jobQuery);
  const usedJobs = jobs.filter((job) => job.usedThisItem);
  const otherJobs = jobs.filter((job) => !job.usedThisItem);
  const showJobPicker = adjustmentType === 'remove' || adjustmentType === 'count' || adjustmentType === 'untracked';

  const newStock = adjustmentType === 'add'
    ? book + adjustment
    : adjustmentType === 'remove'
      ? Math.max(0, book - adjustment)
      : adjustmentType === 'untracked'
        ? book
        : countedValue;

  const reducesStock = adjustmentType === 'remove'
    ? adjustment > 0
    : adjustmentType === 'count'
      ? countedValue < book
      : false;

  const handleSave = async () => {
    if (adjustmentType !== 'count' && (!adjustment || adjustment <= 0)) {
      alert('Please enter an adjustment amount');
      return;
    }
    if (adjustmentType === 'count' && (!Number.isFinite(counted) || counted < 0)) {
      alert('Enter the quantity on the shelf');
      return;
    }

    if (adjustmentType === 'untracked' && !jobKey.includes(':')) {
      alert('Select the job this item was used on');
      return;
    }

    const payload = {
      type: adjustmentType === 'count' ? 'set' : adjustmentType,
      quantity: adjustmentType === 'count' ? countedValue : adjustment,
      reason,
    };
    if ((reducesStock || adjustmentType === 'untracked') && jobKey.includes(':')) {
      const [customerId, projectId] = jobKey.split(':');
      payload.customerId = customerId;
      payload.projectId = projectId;
    }

    try {
      const token = localStorage.getItem('token');
      await axios.post(`${API_BASE_URL}/api/inventory/${item._id}/stock`, payload, {
        headers: { Authorization: `Bearer ${token}` }
      });

      const actionLabel = adjustmentType === 'add'
        ? 'added'
        : adjustmentType === 'remove'
          ? 'removed'
          : adjustmentType === 'untracked'
            ? 'charged to the job'
            : 'counted';
      onSave(`Stock ${actionLabel}`);
    } catch (err) {
      console.error('Error adjusting stock:', err);
      alert(`❌ ${err.response?.data?.msg || 'Failed to adjust stock'}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto overscroll-contain bg-black/50 p-2 sm:p-4 py-4">
      <div className="bg-white rounded-lg shadow-xl max-w-md w-full max-h-[min(100dvh,100svh)] sm:max-h-[90vh] flex flex-col overflow-hidden my-auto">
        <div className="bg-white border-b border-gray-300 p-4 md:p-6 flex justify-between items-center shrink-0">
          <h2 className="text-xl md:text-xl font-bold text-black">Adjust Stock</h2>
          <button
            onClick={onClose}
            className="text-gray-600 hover:text-gray-900 text-3xl md:text-2xl font-bold w-11 h-11 md:w-8 md:h-8 flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="p-4 md:p-6 space-y-4 overflow-y-auto overscroll-y-contain flex-1 min-h-0">
          <div>
            <p className="font-semibold text-black text-lg md:text-lg">{item.name}</p>
            <p className="text-base md:text-sm text-gray-600 mt-1">Current Stock: {item.currentStock} {item.unit}</p>
          </div>

          <div>
            <label className="block text-base md:text-sm font-medium text-black mb-3">Adjustment Type</label>
            <div className="flex flex-col gap-3">
              <label className="flex items-center cursor-pointer">
                <input
                  type="radio"
                  name="adjustment-type"
                  checked={adjustmentType === 'add'}
                  onChange={() => setAdjustmentType('add')}
                  className="mr-3 w-5 h-5 md:w-4 md:h-4"
                />
                <span className="text-black text-base md:text-sm">➕ Add Stock (Restock)</span>
              </label>
              <label className="flex items-center cursor-pointer">
                <input
                  type="radio"
                  name="adjustment-type"
                  checked={adjustmentType === 'remove'}
                  onChange={() => setAdjustmentType('remove')}
                  className="mr-3 w-5 h-5 md:w-4 md:h-4"
                />
                <span className="text-black text-base md:text-sm">➖ Remove Stock (Used)</span>
              </label>
              <label className="flex items-center cursor-pointer">
                <input
                  type="radio"
                  name="adjustment-type"
                  checked={adjustmentType === 'count'}
                  onChange={() => setAdjustmentType('count')}
                  className="mr-3 w-5 h-5 md:w-4 md:h-4"
                />
                <span className="text-black text-base md:text-sm">Count on hand</span>
              </label>
              <label className="flex items-center cursor-pointer">
                <input
                  type="radio"
                  name="adjustment-type"
                  checked={adjustmentType === 'untracked'}
                  onChange={() => setAdjustmentType('untracked')}
                  className="mr-3 w-5 h-5 md:w-4 md:h-4"
                />
                <span className="text-black text-base md:text-sm">Used on job, never in stock</span>
              </label>
            </div>
          </div>

          {adjustmentType === 'count' ? (
            <div>
              <label htmlFor="quantity-on-hand" className="block text-base md:text-sm font-medium text-black mb-2">
                Quantity on hand
              </label>
              <input
                id="quantity-on-hand"
                name="quantity-on-hand"
                type="number"
                value={countedQty}
                onChange={(e) => setCountedQty(e.target.value === '' ? '' : parseInt(e.target.value, 10))}
                className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                min="0"
                placeholder="Quantity on the shelf"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="adjustment-amount" className="block text-base md:text-sm font-medium text-black mb-2">
                {adjustmentType === 'untracked'
                  ? 'Quantity used'
                  : `Amount to ${adjustmentType === 'add' ? 'Add' : 'Remove'}`}
              </label>
              <input
                id="adjustment-amount"
                name="adjustment-amount"
                type="number"
                value={adjustment}
                onChange={(e) => setAdjustment(parseInt(e.target.value, 10) || 0)}
                className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                min="0"
                placeholder="Enter quantity"
              />
            </div>
          )}

          {showJobPicker && (
            <div className="space-y-3">
              <div>
                <label htmlFor="find-project" className="block text-base md:text-sm font-medium text-black mb-2">
                  Find project
                </label>
                <input
                  id="find-project"
                  name="find-project"
                  type="search"
                  value={jobQuery}
                  onChange={(e) => setJobQuery(e.target.value)}
                  className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                    placeholder="Search by customer, job, or number"
                />
              </div>
              <div>
                <label htmlFor="used-on-job" className="block text-base md:text-sm font-medium text-black mb-2">
                  Used on job
                </label>
                <select
                  id="used-on-job"
                  name="used-on-job"
                  value={jobKey}
                  onChange={(e) => setJobKey(e.target.value)}
                  className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
                >
                  <option value="">Not assigned to a job</option>
                  {usedJobs.length > 0 && (
                              <optgroup label="Jobs that used this item">
                      {usedJobs.map((job) => (
                        <option key={job.value} value={job.value}>{job.label}</option>
                      ))}
                    </optgroup>
                  )}
                  {otherJobs.length > 0 && (
                              <optgroup label="Other jobs">
                      {otherJobs.map((job) => (
                        <option key={job.value} value={job.value}>{job.label}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
                <p className="text-xs text-gray-500 mt-1">
                  {adjustmentType === 'untracked'
                    ? 'Required. On-hand stock does not change. Use this when the item went to a job without ever being received into inventory.'
                    : 'Optional. Jobs that already used this item are listed first. Extra use is added to that job’s existing material line.'}
                </p>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="adjustment-reason" className="block text-base md:text-sm font-medium text-black mb-2">
              Reason (Optional)
            </label>
            <input
              id="adjustment-reason"
              name="adjustment-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full p-4 md:p-2 border border-gray-300 rounded text-black bg-white text-base md:text-sm"
              placeholder="e.g., Shelf count, Used on job"
            />
          </div>

          <div className={`p-4 rounded-lg border-2 ${
            adjustmentType === 'add' || (adjustmentType === 'count' && found > 0)
              ? 'bg-green-50 border-green-300'
              : 'bg-orange-50 border-orange-300'
          }`}>
            <p className="text-sm font-medium text-black mb-2">Preview:</p>
            <div className="flex justify-between items-center">
              <span className="text-black">
                {item.currentStock} {item.unit}
                <span className="mx-2 text-gray-600">→</span>
                <strong className={
                  adjustmentType === 'add' || (adjustmentType === 'count' && found > 0)
                    ? 'text-green-600'
                    : 'text-orange-600'
                }>
                  {newStock} {item.unit}
                </strong>
              </span>
              {adjustmentType === 'count' ? (
                <span className={`text-sm font-bold ${missing > 0 ? 'text-orange-600' : 'text-green-600'}`}>
                  {missing > 0 ? `Missing ${missing}` : found > 0 ? `Found ${found}` : 'No change'}
                </span>
              ) : adjustmentType === 'untracked' ? (
                <span className="text-sm font-bold text-orange-600">
                  On-hand unchanged · Charge job {adjustment || 0}
                </span>
              ) : (
                <span className={`text-sm font-bold ${
                  adjustmentType === 'add' ? 'text-green-600' : 'text-orange-600'
                }`}>
                  {adjustmentType === 'add' ? '+' : '-'}{adjustment}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="sticky bottom-0 bg-gray-50 border-t border-gray-300 p-4 md:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col sm:flex-row justify-end gap-3 shrink-0">
          <button
            onClick={onClose}
            className="px-6 py-3 md:px-4 md:py-2 border border-gray-300 rounded text-black bg-white hover:bg-gray-100 font-medium text-base md:text-sm w-full sm:w-auto"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className={`px-6 py-3 md:px-4 md:py-2 text-white rounded font-medium text-base md:text-sm w-full sm:w-auto ${
              adjustmentType === 'add'
                ? 'bg-green-500 hover:bg-green-600'
                : 'bg-orange-500 hover:bg-orange-600'
            }`}
          >
            {adjustmentType === 'add' ? '➕ Add Stock' : adjustmentType === 'remove' ? '➖ Remove Stock' : adjustmentType === 'untracked' ? 'Charge job' : 'Save count'}
          </button>
        </div>
      </div>
    </div>
  );
}

