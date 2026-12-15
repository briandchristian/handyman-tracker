import { useState } from 'react';
import axios from 'axios';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';
import { bidsForInventory, filterJobs } from '../utils/inventoryJobs';
import { lineForInventoryOnBid } from '../../server/lib/inventoryBidLine.js';

function moneyLabel(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '—';
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Quote a shelf part on a bid. The customer price is the cost plus that bid's markup.
 * The part stays on the shelf.
 */
export default function AddToBidModal({ item, customers = [], onClose, onSave }) {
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
      }, authConfig());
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
