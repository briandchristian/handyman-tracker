import { useState } from 'react';
import axios from 'axios';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';
import { filterJobs, serviceJobsForInventory } from '../utils/inventoryJobs';
import { lineForInventoryOnJob } from '../../server/lib/inventoryJobLine.js';

export default function AddToJobModal({ item, customers = [], onClose, onSave }) {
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
      }, authConfig());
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
