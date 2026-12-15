import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { format } from 'date-fns';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';
import FormStatus from './FormStatus';
import { PODetailModal } from './PODetailModal';
import { getStatusBadge, getStatusIcon } from '../utils/poStatus';
import {
  DEFAULT_PO_FILTER,
  PO_FILTERS,
  countPurchaseOrdersByStatus,
  filterPurchaseOrders,
  nextPoStatusFilter,
} from '../utils/purchaseOrders';

export { PODetailModal };

const FILTER_LABELS = {
  [PO_FILTERS.all]: 'All purchase orders',
  [PO_FILTERS.draft]: 'Draft',
  [PO_FILTERS.sent]: 'Sent',
  [PO_FILTERS.received]: 'Received',
};

export default function PurchaseOrders() {
  const [pos, setPOs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState(DEFAULT_PO_FILTER);
  const [selectedPO, setSelectedPO] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');

  const statuses = ['Draft', 'Sent', 'Confirmed', 'Received', 'Paid', 'Cancelled'];

  useEffect(() => {
    fetchPOs();
  }, []);

  const fetchPOs = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`${API_BASE_URL}/api/purchase-orders`, authConfig());

      setPOs(res.data);
    } catch (err) {
      console.error('Error fetching purchase orders:', err);
      alert('Failed to load purchase orders');
    } finally {
      setLoading(false);
    }
  };

  const openPODetail = (po) => {
    console.log('Opening PO detail:', po);
    setSelectedPO(po);
    setShowModal(true);
  };

  const stats = useMemo(() => countPurchaseOrdersByStatus(pos), [pos]);
  const visiblePOs = useMemo(
    () => filterPurchaseOrders(pos, statusFilter),
    [pos, statusFilter]
  );

  const cardClass = (filter) =>
    `text-left w-full bg-white border rounded-lg p-4 min-h-[44px] ${
      statusFilter === filter
        ? 'border-gray-900 ring-2 ring-gray-900'
        : 'border-gray-300 hover:border-gray-500'
    }`;

  if (loading) {
    return (
      <div className="p-8 text-black max-w-6xl mx-auto">
        <h1 className="text-2xl mb-4 text-black">Purchase Orders</h1>
        <p className="text-black">Loading purchase orders...</p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 text-black max-w-6xl mx-auto">
      <FormStatus message={saveNotice} tone="success" />
      {/* Header */}
      <div className="mb-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 mb-4">
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <Link to="/suppliers" className="btn-staff text-sm">
              Back to Suppliers
            </Link>
            <Link to="/suppliers?openQuickReorder=1" className="btn-primary w-auto text-sm">
              + Create New PO
            </Link>
            <Link to="/inventory" className="btn-staff text-sm">
              Order from Inventory
            </Link>
          </div>
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-black">Purchase Orders</h1>
        <p className="text-gray-600 mt-2">Manage purchase orders</p>
        <div className="mt-3 bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-black">
          Create new purchase orders from `Suppliers` using the Quick Reorder panel, or start from `Inventory` to add stock-managed items.
        </div>
      </div>

      {/* Quick Stats — Total / Draft / Sent / Received filter the list like the dashboard */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4 mb-6">
        <button
          type="button"
          aria-pressed={statusFilter === PO_FILTERS.all}
          onClick={() => setStatusFilter(nextPoStatusFilter(statusFilter, PO_FILTERS.all))}
          className={cardClass(PO_FILTERS.all)}
        >
          <p className="text-gray-600 text-sm">Total POs</p>
          <p className="text-3xl font-bold text-black">{stats.total}</p>
        </button>
        <button
          type="button"
          aria-pressed={statusFilter === PO_FILTERS.draft}
          onClick={() => setStatusFilter(nextPoStatusFilter(statusFilter, PO_FILTERS.draft))}
          className={cardClass(PO_FILTERS.draft)}
        >
          <p className="text-gray-600 text-sm">Draft</p>
          <p className="text-3xl font-bold text-gray-600">{stats.draft}</p>
        </button>
        <button
          type="button"
          aria-pressed={statusFilter === PO_FILTERS.sent}
          onClick={() => setStatusFilter(nextPoStatusFilter(statusFilter, PO_FILTERS.sent))}
          className={cardClass(PO_FILTERS.sent)}
        >
          <p className="text-gray-600 text-sm">Sent</p>
          <p className="text-3xl font-bold text-blue-600">{stats.sent}</p>
        </button>
        <button
          type="button"
          aria-pressed={statusFilter === PO_FILTERS.received}
          onClick={() => setStatusFilter(nextPoStatusFilter(statusFilter, PO_FILTERS.received))}
          className={cardClass(PO_FILTERS.received)}
        >
          <p className="text-gray-600 text-sm">Received</p>
          <p className="text-3xl font-bold text-green-600">{stats.received}</p>
        </button>
        <div className="bg-white border border-gray-300 rounded-lg p-4">
          <p className="text-gray-600 text-sm">Paid</p>
          <p className="text-3xl font-bold text-green-700">{stats.paid}</p>
        </div>
        <div className="bg-white border border-gray-300 rounded-lg p-4">
          <p className="text-gray-600 text-sm">Total Value</p>
          <p className="text-2xl font-bold text-black">
            ${stats.totalValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-gray-300 rounded-lg p-4 mb-6">
        <div className="flex gap-4 items-center">
          <label htmlFor="status-filter" className="text-sm font-medium text-black">Status:</label>
          <select
            id="status-filter"
            name="status-filter"
            value={statusFilter === PO_FILTERS.all ? '' : statusFilter}
            onChange={(e) => setStatusFilter(e.target.value || PO_FILTERS.all)}
            className="p-2 border border-gray-300 rounded text-black bg-white"
          >
            <option value="">All Status</option>
            {statuses.map(status => (
              <option key={status} value={status}>{status}</option>
            ))}
          </select>
          {statusFilter !== PO_FILTERS.all && (
            <button
              onClick={() => setStatusFilter(PO_FILTERS.all)}
              className="text-blue-600 hover:text-blue-800 text-sm font-medium"
            >
              Clear Filter
            </button>
          )}
        </div>
      </div>

      {/* PO Table */}
      <div className="bg-white border border-gray-300 rounded-lg shadow-sm overflow-hidden">
        <h2 className="text-lg md:text-xl font-semibold p-4 pb-0 text-black">
          {FILTER_LABELS[statusFilter] || statusFilter}
          {visiblePOs.length !== pos.length
            ? ` — ${visiblePOs.length} of ${pos.length}`
            : ''}
        </h2>
        {pos.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-gray-600 mb-4">No purchase orders found.</p>
            <Link 
              to="/suppliers" 
              className="text-blue-600 hover:text-blue-800 font-medium"
            >
              Go to Suppliers → Quick Reorder to create your first PO
            </Link>
          </div>
        ) : visiblePOs.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-gray-600">
              No purchase orders match this filter. Try another card or clear the status filter.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card Layout */}
            <div className="md:hidden space-y-4 p-4">
              {visiblePOs.map(po => (
                <div key={po._id} className="border border-gray-200 rounded-lg p-4 bg-white">
                  <div className="flex justify-between items-start mb-3">
                    <button
                      onClick={() => openPODetail(po)}
                      className="text-blue-600 hover:text-blue-800 font-semibold text-left text-lg flex-1"
                    >
                      {po.poNumber}
                    </button>
                    <span className={`px-3 py-1 rounded text-sm ml-2 ${getStatusBadge(po.status)}`}>
                      {getStatusIcon(po.status)} {po.status}
                    </span>
                  </div>
                  
                  <div className="space-y-2 text-base">
                    <div className="flex justify-between">
                      <span className="text-gray-600">Supplier:</span>
                      <span className="text-black font-medium">{po.supplier?.name || 'Unknown'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-600">Order Date:</span>
                      <span className="text-gray-600">{format(new Date(po.orderDate), 'MMM d, yyyy')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-600">Expected Delivery:</span>
                      <span className="text-gray-600">{po.expectedDelivery ? format(new Date(po.expectedDelivery), 'MMM d, yyyy') : '-'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-600">Total:</span>
                      <span className="text-black font-semibold text-lg">${po.total?.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                  
                  <div className="mt-4 pt-4 border-t border-gray-200">
                    <button
                      onClick={() => openPODetail(po)}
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
                    <th className="text-left p-4 text-black font-semibold text-sm">PO Number</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Supplier</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Status</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Order Date</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Expected Delivery</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Total</th>
                    <th className="text-left p-4 text-black font-semibold text-sm">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visiblePOs.map(po => (
                    <tr key={po._id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="p-4">
                        <button
                          onClick={() => openPODetail(po)}
                          className="text-blue-600 hover:text-blue-800 font-semibold text-sm"
                        >
                          {po.poNumber}
                        </button>
                      </td>
                      <td className="p-4 text-black text-sm">{po.supplier?.name || 'Unknown'}</td>
                      <td className="p-4">
                        <span className={`px-2 py-1 rounded text-xs font-medium ${getStatusBadge(po.status)}`}>
                          {getStatusIcon(po.status)} {po.status}
                        </span>
                      </td>
                      <td className="p-4 text-gray-600 text-sm">
                        {format(new Date(po.orderDate), 'MMM d, yyyy')}
                      </td>
                      <td className="p-4 text-gray-600 text-sm">
                        {po.expectedDelivery ? format(new Date(po.expectedDelivery), 'MMM d, yyyy') : '-'}
                      </td>
                      <td className="p-4 text-black font-semibold text-sm">
                        ${po.total?.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="p-4">
                        <button
                          onClick={() => openPODetail(po)}
                          className="text-blue-600 hover:text-blue-800 text-sm font-medium"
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

      {/* PO Detail Modal */}
      {showModal && selectedPO && (
        <PODetailModal
          po={selectedPO}
          onClose={() => {
            setShowModal(false);
            setSelectedPO(null);
          }}
          onUpdate={(message) => {
            setShowModal(false);
            setSelectedPO(null);
            if (typeof message === 'string' && message) setSaveNotice(message);
            fetchPOs();
          }}
          onSync={(id, patch) => {
            setSelectedPO((current) => (current && current._id === id ? { ...current, ...patch } : current));
            setPOs((list) => list.map((entry) => (entry._id === id ? { ...entry, ...patch } : entry)));
          }}
        />
      )}

    </div>
  );
}
