import { useState } from 'react';
import axios from 'axios';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';
import { filterJobs, jobsFromCustomers } from '../utils/inventoryJobs';

// Stock Adjustment Modal — add/remove units, or reconcile a physical count.
// A shortage (or a remove) can optionally be charged to a job so inventory
// and job cost stay in sync; restocks cannot be assigned to a job.
export default function StockAdjustModal({ item, customers = [], onClose, onSave }) {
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
      await axios.post(`${API_BASE_URL}/api/inventory/${item._id}/stock`, payload, authConfig());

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

