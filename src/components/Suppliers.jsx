import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import axios from 'axios';
import { authConfig } from '../services/apiClient';
import { format } from 'date-fns';
import API_BASE_URL from '../config/api';
import QuickReorder from './QuickReorder';
import FormStatus from './FormStatus';
import SupplierModal from './SupplierModal';
import { POCreationModal, ManualPOCreationModal } from './SupplierPurchaseModals';

export default function Suppliers() {
  const location = useLocation();
  const [suppliers, setSuppliers] = useState([]);
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [showPOModal, setShowPOModal] = useState(false);
  const [showManualPOModal, setShowManualPOModal] = useState(false);
  const [poData, setPOData] = useState(null);
  const [saveNotice, setSaveNotice] = useState('');

  const categories = ['Electrical', 'Plumbing', 'Lumber', 'Hardware', 'HVAC', 'Roofing', 'Flooring', 'Paint'];

  // Debounced search - only fetch after user stops typing
  useEffect(() => {
    const timer = setTimeout(() => {
      fetchSuppliers();
    }, 500); // Wait 500ms after user stops typing

    return () => clearTimeout(timer); // Cancel previous timer
  }, [searchTerm, categoryFilter, favoritesOnly]);

  const fetchSuppliers = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (searchTerm) params.append('search', searchTerm);
      if (categoryFilter) params.append('category', categoryFilter);
      if (favoritesOnly) params.append('favorites', 'true');

      const res = await axios.get(
        `${API_BASE_URL}/api/suppliers?${params.toString()}`,
        authConfig()
      );

      setSuppliers(res.data.suppliers);
      setStats(res.data.stats);
    } catch (err) {
      console.error('Error fetching suppliers:', err);
      alert('Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  };

  const toggleFavorite = async (supplierId) => {
    try {
      await axios.put(
        `${API_BASE_URL}/api/suppliers/${supplierId}/favorite`,
        {},
        authConfig()
      );
      setSaveNotice('Supplier saved');
      fetchSuppliers();
    } catch (err) {
      console.error('Error toggling favorite:', err);
      alert('Failed to update favorite');
    }
  };

  const openSupplierDetail = async (supplierId) => {
    try {
      const res = await axios.get(
        `${API_BASE_URL}/api/suppliers/${supplierId}`,
        authConfig()
      );
      setSelectedSupplier(res.data);
      setShowModal(true);
    } catch (err) {
      console.error('Error fetching supplier details:', err);
      alert('Failed to load supplier details');
    }
  };

  const handleCreatePO = (itemsBySupplier) => {
    setPOData(itemsBySupplier);
    setShowPOModal(true);
  };

  if (loading) {
    return (
      <div className="p-8 text-black max-w-6xl mx-auto">
        <h1 className="text-2xl mb-4 text-black">Suppliers & Materials</h1>
        <p className="text-black">Loading suppliers...</p>
      </div>
    );
  }

  const openQuickReorder = new URLSearchParams(location.search).get('openQuickReorder') === '1';

  return (
    <div className="p-4 md:p-6 text-black max-w-6xl mx-auto">
      <FormStatus message={saveNotice} tone="success" />
      {/* Header */}
      <div className="mb-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
          <div className="flex gap-2 flex-wrap">
            <Link to="/purchase-orders" className="bg-orange-500 text-white px-3 py-2 rounded hover:bg-orange-600 text-sm md:text-base">
              📋 POs ({stats.openPOs || 0})
            </Link>
            <button
              type="button"
              onClick={() => setShowManualPOModal(true)}
              className="bg-indigo-500 text-white px-3 py-2 rounded hover:bg-indigo-600 text-sm md:text-base"
            >
              Create Manual PO
            </button>
          </div>
          <button
            onClick={() => {
              setSelectedSupplier({ name: '', contactName: '', phone: '', email: '', categories: [], isNew: true });
              setShowModal(true);
            }}
            className="bg-green-500 text-white px-4 py-2 rounded hover:bg-green-600 text-sm md:text-base w-full sm:w-auto"
          >
            + Add Supplier
          </button>
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-black">Suppliers & Materials</h1>
      </div>

      {/* Quick Stats Bar */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-white border border-gray-300 rounded-lg p-4">
          <p className="text-gray-600 text-sm">Active Suppliers</p>
          <p className="text-3xl font-bold text-black">{stats.totalSuppliers || 0}</p>
        </div>
        <div className="bg-white border border-gray-300 rounded-lg p-4">
          <p className="text-gray-600 text-sm">Open POs / Quotes</p>
          <p className="text-3xl font-bold text-blue-600">{stats.openPOs || 0}</p>
        </div>
        <div className="bg-white border border-gray-300 rounded-lg p-4">
          <p className="text-gray-600 text-sm">Spend This Month</p>
          <p className="text-3xl font-bold text-green-600">
            ${(stats.monthlySpend || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white border border-gray-300 rounded-lg p-4">
          <p className="text-gray-600 text-sm">Low Stock Items</p>
          <p className="text-3xl font-bold text-orange-600">
            {stats.lowStockItems || 0}
            {stats.lowStockItems > 0 && <span className="text-sm ml-2">⚠️</span>}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-gray-300 rounded-lg p-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-sm font-medium text-black mb-1">Search</label>
            <input
              type="text"
              placeholder="Search by name..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full p-2 border border-gray-300 rounded text-black bg-white"
            />
          </div>
          <div>
            <label htmlFor="category-filter" className="block text-sm font-medium text-black mb-1">Category</label>
            <select
              id="category-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full p-2 border border-gray-300 rounded text-black bg-white"
            >
              <option value="">All Categories</option>
              {categories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <label className="flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={favoritesOnly}
                onChange={(e) => setFavoritesOnly(e.target.checked)}
                className="mr-2 h-4 w-4"
              />
              <span className="text-sm font-medium text-black">⭐ Favorites Only</span>
            </label>
          </div>
          <div className="flex items-end">
            <button
              onClick={() => {
                setSearchTerm('');
                setCategoryFilter('');
                setFavoritesOnly(false);
              }}
              className="text-blue-600 hover:text-blue-800 text-sm font-medium"
            >
              Clear Filters
            </button>
          </div>
        </div>
      </div>

      {/* Supplier Table */}
      <div className="bg-white border border-gray-300 rounded-lg shadow-sm overflow-hidden">
        {suppliers.length === 0 ? (
          <div className="p-8 text-center text-gray-600 text-base md:text-sm">
            No suppliers found. {favoritesOnly ? 'Try removing filters.' : 'Add your first supplier to get started!'}
          </div>
        ) : (
          <>
            {/* Mobile Card Layout */}
            <div className="md:hidden space-y-4 p-4">
              {suppliers.map(supplier => (
                <div key={supplier._id} className="border border-gray-200 rounded-lg p-4 bg-white">
                  <div className="flex justify-between items-start mb-3">
                    <button
                      onClick={() => openSupplierDetail(supplier._id)}
                      className="text-blue-600 hover:text-blue-800 font-semibold text-left text-lg flex-1"
                    >
                      {supplier.name}
                    </button>
                    <button
                      onClick={() => toggleFavorite(supplier._id)}
                      className="text-2xl hover:scale-110 transition-transform ml-2"
                    >
                      {supplier.isFavorite ? '⭐' : '☆'}
                    </button>
                  </div>
                  
                  <div className="space-y-2 text-base">
                    {supplier.contactName && (
                      <div>
                        <span className="text-gray-600">Contact: </span>
                        <span className="text-black">{supplier.contactName}</span>
                      </div>
                    )}
                    {supplier.phone && (
                      <div>
                        <a href={`tel:${supplier.phone}`} className="text-blue-600 hover:underline">
                          📞 {supplier.phone}
                        </a>
                      </div>
                    )}
                    {supplier.email && (
                      <div>
                        <a href={`mailto:${supplier.email}`} className="text-blue-600 hover:underline">
                          ✉️ {supplier.email}
                        </a>
                      </div>
                    )}
                    {supplier.categories && supplier.categories.length > 0 && (
                      <div>
                        <span className="text-gray-600">Categories: </span>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {supplier.categories.map((cat, idx) => (
                            <span key={idx} className="bg-blue-100 text-blue-800 text-sm px-2 py-1 rounded">
                              {cat}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-gray-600">Lead Time:</span>
                      <span className="text-black">{supplier.leadTimeDays} days</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-600">Min Order:</span>
                      <span className="text-black">{supplier.minimumOrder > 0 ? `$${supplier.minimumOrder}` : '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-600">Last Order:</span>
                      <span className="text-gray-600">{supplier.lastOrderDate ? format(new Date(supplier.lastOrderDate), 'MMM d, yyyy') : 'Never'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-600">Total Spent:</span>
                      <span className="text-black font-semibold">${supplier.totalSpent?.toLocaleString('en-US', { minimumFractionDigits: 2 }) || '0.00'}</span>
                    </div>
                  </div>
                  
                  <div className="mt-4 pt-4 border-t border-gray-200">
                    <button
                      onClick={() => openSupplierDetail(supplier._id)}
                      className="w-full bg-blue-500 text-white text-center py-3 rounded hover:bg-blue-600 font-medium"
                    >
                      View Details →
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table Layout */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full border-collapse min-w-[800px]">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-left p-4 text-black font-semibold text-sm">⭐</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Name</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Contact</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Categories</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Lead Time</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Min Order</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Last Order</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Total Spent</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.map(supplier => (
                    <tr key={supplier._id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="p-4">
                        <button
                          onClick={() => toggleFavorite(supplier._id)}
                          className="text-2xl hover:scale-110 transition-transform"
                        >
                          {supplier.isFavorite ? '⭐' : '☆'}
                        </button>
                      </td>
                      <td className="p-4">
                        <button
                          onClick={() => openSupplierDetail(supplier._id)}
                          className="text-blue-600 hover:text-blue-800 font-semibold text-sm"
                        >
                          {supplier.name}
                        </button>
                      </td>
                      <td className="p-4 text-black text-sm">
                        <div>{supplier.contactName || '-'}</div>
                        {supplier.phone && (
                          <a href={`tel:${supplier.phone}`} className="text-blue-600 hover:underline block">
                            📞 {supplier.phone}
                          </a>
                        )}
                        {supplier.email && (
                          <a href={`mailto:${supplier.email}`} className="text-blue-600 hover:underline block">
                            ✉️ {supplier.email}
                          </a>
                        )}
                      </td>
                      <td className="p-4">
                        <div className="flex flex-wrap gap-1">
                          {supplier.categories?.slice(0, 3).map((cat, idx) => (
                            <span key={idx} className="bg-blue-100 text-blue-800 text-xs px-2 py-1 rounded">
                              {cat}
                            </span>
                          ))}
                          {supplier.categories?.length > 3 && (
                            <span className="text-gray-500 text-xs">+{supplier.categories.length - 3}</span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 text-black text-sm">{supplier.leadTimeDays} days</td>
                      <td className="p-4 text-black text-sm">
                        {supplier.minimumOrder > 0 ? `$${supplier.minimumOrder}` : '-'}
                      </td>
                      <td className="p-4 text-gray-600 text-sm">
                        {supplier.lastOrderDate ? format(new Date(supplier.lastOrderDate), 'MMM d, yyyy') : 'Never'}
                      </td>
                      <td className="p-4 text-black font-semibold text-sm">
                        ${supplier.totalSpent?.toLocaleString('en-US', { minimumFractionDigits: 2 }) || '0.00'}
                      </td>
                      <td className="p-4">
                        <button
                          onClick={() => openSupplierDetail(supplier._id)}
                          className="text-blue-600 hover:text-blue-800 text-sm"
                        >
                          View Details →
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Supplier Detail Modal */}
      {showModal && selectedSupplier && (
        <SupplierModal
          supplier={selectedSupplier}
          onSaved={setSaveNotice}
          onClose={() => {
            setShowModal(false);
            setSelectedSupplier(null);
            fetchSuppliers();
          }}
        />
      )}

      {/* PO Creation Modal */}
      {showPOModal && poData && (
        <POCreationModal
          poData={poData}
          suppliers={suppliers}
          onClose={() => {
            setShowPOModal(false);
            setPOData(null);
          }}
          onSuccess={(message) => {
            setShowPOModal(false);
            setPOData(null);
            if (message) setSaveNotice(message);
            fetchSuppliers(); // Refresh to update stats
          }}
        />
      )}

      {showManualPOModal && (
        <ManualPOCreationModal
          suppliers={suppliers}
          onClose={() => setShowManualPOModal(false)}
          onSuccess={(message) => {
            setShowManualPOModal(false);
            if (message) setSaveNotice(message);
            fetchSuppliers();
          }}
        />
      )}

      {/* Quick Reorder Panel */}
      <QuickReorder
        onCreatePO={handleCreatePO}
        onCreateManualPO={() => setShowManualPOModal(true)}
        initialExpanded={openQuickReorder}
      />

    </div>
  );
}
