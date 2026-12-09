/**
 * Edit the wording printed on every generated bid.
 * Customer name, project, address, phone, description, materials, quote number,
 * and bid amount still come from the bid. A long description wraps on the page.
 * List fields are one printed line each. {phone} and {email} fill the contact line.
 */
import { useEffect, useState } from 'react';
import axios from 'axios';
import API_BASE_URL from '../config/api';
import FormStatus from './FormStatus';
import SectionToggle from './SectionToggle';
import { BID_TEMPLATE_GROUPS, bidTemplateForm, normalizeBidTemplate } from '../utils/bidTemplate';

const authHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
});

export default function BidTemplate() {
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [status, setStatus] = useState({ message: '', tone: 'error' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/api/settings/bid-template`, authHeaders());
        if (cancelled) return;
        setForm(bidTemplateForm(res.data?.template));
      } catch (err) {
        console.error('Error loading bid template:', err);
        if (!cancelled) setLoadError('Failed to load the bid template.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const updateField = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const template = normalizeBidTemplate(form);
      const res = await axios.put(
        `${API_BASE_URL}/api/settings/bid-template`,
        { template },
        authHeaders(),
      );
      setForm(bidTemplateForm(res.data?.template || template));
      setStatus({ message: res.data?.msg || 'Bid template saved.', tone: 'success' });
    } catch (err) {
      setStatus({
        message: err.response?.data?.msg || 'Failed to save the bid template.',
        tone: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-4 md:p-8 text-slate-900 max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold">Bid template</h1>
        <p className="mt-4">Loading the bid template...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="p-4 md:p-8 text-slate-900 max-w-3xl mx-auto">
        <h1 className="text-2xl font-bold mb-4">Bid template</h1>
        <FormStatus message={loadError} tone="error" />
      </div>
    );
  }

  return (
    <div data-testid="bid-template" className="p-4 md:p-8 text-slate-900 max-w-3xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold">Bid template</h1>
      </div>
      <p className="text-slate-600 mb-4">
        Generate bid prints this wording. The customer&apos;s name, project, address, phone,
        description, materials, quote number, and bid amount still come from that bid.
        A long description wraps inside the page margins.
      </p>
      <FormStatus message={status.message} tone={status.tone} />
      {BID_TEMPLATE_GROUPS.map((group) => (
        <SectionToggle key={group.title} title={group.title} className="mb-4">
          {group.fields.map((field) => (
            <div key={field.key} className="mb-3">
              <label className="field-label" htmlFor={`bid-template-${field.key}`}>
                {field.label}
              </label>
              {field.multiline || field.lines ? (
                <textarea
                  id={`bid-template-${field.key}`}
                  value={form[field.key] ?? ''}
                  onChange={(event) => updateField(field.key, event.target.value)}
                  rows={field.lines ? 6 : 3}
                  className="field"
                />
              ) : (
                <input
                  id={`bid-template-${field.key}`}
                  value={form[field.key] ?? ''}
                  onChange={(event) => updateField(field.key, event.target.value)}
                  className="field"
                />
              )}
              {field.hint ? <p className="mt-1 text-sm text-slate-600">{field.hint}</p> : null}
              {field.lines ? (
                <p className="mt-1 text-sm text-slate-600">One printed line per row.</p>
              ) : null}
            </div>
          ))}
        </SectionToggle>
      ))}
      <button type="button" onClick={handleSave} disabled={saving} className="btn-primary">
        {saving ? 'Saving...' : 'Save template'}
      </button>
    </div>
  );
}
