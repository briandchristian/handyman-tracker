/**
 * One job ticket. The customer page stays the list.
 * Unsaved lines stay in this browser tab until Save, Discard, or sign-out.
 */
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import axios from 'axios';
import API_BASE_URL from '../config/api';
import CustomerWork from './CustomerWork';

export default function CustomerJobPage() {
  const { customerId, jobId } = useParams();
  const location = useLocation();
  const seeded = location.state?.customer && String(location.state.customer._id) === String(customerId)
    ? location.state.customer
    : null;
  const [customer, setCustomer] = useState(seeded);
  const [loading, setLoading] = useState(!seeded);
  const [error, setError] = useState('');

  const loadCustomer = useCallback(async () => {
    try {
      const res = await axios.get(`${API_BASE_URL}/api/customers/${customerId}`, {
        headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
      });
      setCustomer(res.data);
      setError('');
      return res.data;
    } catch (err) {
      const message = err.response?.status === 404
        ? 'Customer not found'
        : (err.response?.data?.msg || 'Failed to load customer');
      setError(message);
      return null;
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    loadCustomer();
  }, [loadCustomer]);

  if (loading && !customer) {
    return <div className="p-4 text-slate-700">Loading customer...</div>;
  }
  if (!customer) {
    return <div className="p-4 text-slate-700">{error || 'Customer not found'}</div>;
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-8 pt-20 lg:px-6 lg:pt-6">
      <CustomerWork
        key={jobId}
        customer={customer}
        onSaved={loadCustomer}
        jobPage={{ jobId }}
        initialSaveNotice={location.state?.saveNotice || ''}
      />
    </div>
  );
}
