/**
 * One quick pick list for bids, jobs, and work orders.
 * A change here is the part those pages offer next.
 * Saving a line from a job or work order still writes this same list.
 * Drag a row to set the order those pages show.
 * Add a part, In inventory, and Quick pick list each open on their own.
 * Each row shows the same shelf cue as a job: in stock, out of stock, or not in inventory.
 * A part that is not on the shelf can be added, or every such part can be imported at once.
 * Once it is on the shelf, more can still be added, and On hand can be set to the right count.
 * A part already in inventory can be added to this list. Paid is the shelf cost.
 * Price is that cost plus 30%.
 */
import { useEffect, useState } from 'react';
import axios from 'axios';
import API_BASE_URL from '../config/api';
import FormStatus from './FormStatus';
import QuickPickList from './QuickPickList';
import SectionToggle from './SectionToggle';
import {
  inventoryAddForPick,
  inventoryOnQuickPickList,
  inventoryQuantityChange,
  inventoryRecordFromQuickPick,
  moveQuickPick,
  normalizeQuickPick,
  orderQuickPicks,
  picksMissingFromInventory,
  quickPickAvailability,
  quickPickFromInventory,
  quickPickStock,
} from '../utils/quickPicks';

const authHeaders = () => ({
  headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
});

function emptyFields() {
  return { description: '', sku: '', price: '', paid: '' };
}

function fieldsFrom(pick) {
  return {
    description: pick?.description || '',
    sku: pick?.sku || '',
    price: pick?.price == null || pick?.price === '' ? '' : String(pick.price),
    paid: pick?.paid == null || pick?.paid === '' ? '' : String(pick.paid),
  };
}

function pickName(pick) {
  return String(pick?.description || pick?.sku || 'this part').trim();
}

function PickFields({ name, values, onChange, idPrefix, accessibleName }) {
  const fields = [
    ['description', 'Description', 'text'],
    ['sku', 'SKU', 'text'],
    ['price', 'Price', 'number'],
    ['paid', 'Paid', 'number'],
  ];
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      {fields.map(([key, label, type]) => (
        <div key={key}>
          <span className="field-label">{label}</span>
          <input
            id={`${idPrefix}-${key}`}
            aria-label={accessibleName ? accessibleName(key, label) : `${label} for ${name}`}
            type={type}
            min={type === 'number' ? '0' : undefined}
            step={type === 'number' ? '0.01' : undefined}
            value={values[key]}
            onChange={(event) => onChange(key, event.target.value)}
            className="field"
          />
        </div>
      ))}
    </div>
  );
}

export default function QuickPicks() {
  const [picks, setPicks] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [blank, setBlank] = useState(emptyFields);
  const [addQty, setAddQty] = useState({});
  const [onHand, setOnHand] = useState({});
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState({ message: '', tone: 'success' });

  const loadInventory = async () => {
    const res = await axios.get(`${API_BASE_URL}/api/inventory`, authHeaders());
    const shelf = Array.isArray(res.data) ? res.data : [];
    setInventoryItems(shelf);
    return shelf;
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [pickRes, inventoryRes] = await Promise.all([
          axios.get(`${API_BASE_URL}/api/quick-picks`, authHeaders()),
          axios.get(`${API_BASE_URL}/api/inventory`, authHeaders()),
        ]);
        if (cancelled) return;
        const list = orderQuickPicks(Array.isArray(pickRes.data) ? pickRes.data : (pickRes.data?.quickPicks || []));
        setPicks(list);
        setDrafts(Object.fromEntries(list.map((pick) => [pick._id, fieldsFrom(pick)])));
        setInventoryItems(Array.isArray(inventoryRes.data) ? inventoryRes.data : []);
      } catch (err) {
        console.error('Error loading quick picks:', err);
        if (!cancelled) setStatus({ message: 'Failed to load quick picks.', tone: 'error' });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const changeDraft = (id, key, value) => {
    setDrafts((current) => ({
      ...current,
      [id]: { ...(current[id] || emptyFields()), [key]: value },
    }));
  };

  const remember = (saved) => {
    setPicks((previous) => orderQuickPicks([
      ...previous.filter((item) => item._id !== saved._id),
      { ...previous.find((item) => item._id === saved._id), ...saved },
    ]));
    setDrafts((current) => ({ ...current, [saved._id]: fieldsFrom(saved) }));
    setStatus({ message: 'Saved', tone: 'success' });
  };

  const addPick = async () => {
    const checked = normalizeQuickPick(blank);
    if (!checked.ok) {
      setStatus({ message: checked.error, tone: 'error' });
      return;
    }
    try {
      const res = await axios.post(`${API_BASE_URL}/api/quick-picks`, blank, authHeaders());
      remember(res.data);
      setBlank(emptyFields());
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to save quick pick', tone: 'error' });
    }
  };

  const savePick = async (pick) => {
    const draft = drafts[pick._id] || fieldsFrom(pick);
    const checked = normalizeQuickPick(draft);
    if (!checked.ok) {
      setStatus({ message: checked.error, tone: 'error' });
      return;
    }
    try {
      const res = await axios.put(`${API_BASE_URL}/api/quick-picks/${pick._id}`, draft, authHeaders());
      remember(res.data);
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to save quick pick', tone: 'error' });
    }
  };

  const addInventoryItem = async (item) => {
    const body = quickPickFromInventory(item);
    const checked = normalizeQuickPick(body);
    if (!checked.ok) {
      setStatus({ message: checked.error, tone: 'error' });
      return;
    }
    try {
      const res = await axios.post(`${API_BASE_URL}/api/quick-picks`, body, authHeaders());
      remember(res.data);
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to save quick pick', tone: 'error' });
    }
  };

  const postInventoryAction = async (pick, action, message) => {
    if (!action) return false;
    const url = action.kind === 'stock'
      ? `${API_BASE_URL}/api/inventory/${action.itemId}/stock`
      : `${API_BASE_URL}/api/inventory`;
    await axios.post(url, action.body, authHeaders());
    await loadInventory();
    setStatus({ message, tone: 'success' });
    return true;
  };

  const addPickToInventory = async (pick) => {
    const counted = quickPickStock(pick, inventoryItems);
    const action = counted.item
      ? inventoryQuantityChange(pick, inventoryItems, addQty[pick._id], 'add')
      : inventoryAddForPick(pick, inventoryItems);
    try {
      await postInventoryAction(pick, action, `${pickName(pick)} added to inventory`);
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to add to inventory', tone: 'error' });
    }
  };

  const setPickOnHand = async (pick) => {
    const counted = quickPickStock(pick, inventoryItems);
    const typed = onHand[pick._id] ?? String(counted.onHand ?? 0);
    const action = inventoryQuantityChange(pick, inventoryItems, typed, 'set');
    if (!action) {
      setStatus({ message: 'Enter the on-hand quantity.', tone: 'error' });
      return;
    }
    try {
      const saved = await postInventoryAction(pick, action, `${pickName(pick)} on hand updated`);
      if (saved) {
        setOnHand((current) => {
          const next = { ...current };
          delete next[pick._id];
          return next;
        });
      }
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to update on hand', tone: 'error' });
    }
  };

  const importMissing = async () => {
    const missing = picksMissingFromInventory(picks, inventoryItems);
    if (!missing.length) return;
    try {
      for (const pick of missing) {
        await axios.post(`${API_BASE_URL}/api/inventory`, inventoryRecordFromQuickPick(pick), authHeaders());
      }
      await loadInventory();
      setStatus({ message: 'Imported into inventory', tone: 'success' });
    } catch (err) {
      try {
        await loadInventory();
      } catch (reloadErr) {
        console.error('Error reloading inventory:', reloadErr);
      }
      setStatus({ message: err.response?.data?.msg || 'Failed to add to inventory', tone: 'error' });
    }
  };

  const removePick = async (pick) => {
    const name = pickName(pick);
    if (!window.confirm(`Remove ${name} from quick pick?`)) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/quick-picks/${pick._id}`, authHeaders());
      setPicks((current) => current.filter((item) => item._id !== pick._id));
      setStatus({ message: '', tone: 'success' });
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to remove quick pick', tone: 'error' });
    }
  };

  const reorder = async (fromId, toId, place) => {
    const previous = picks;
    const next = moveQuickPick(previous, fromId, toId, place);
    if (next.every((pick, index) => String(pick._id) === String(previous[index]?._id))) return;
    setPicks(next);
    try {
      await axios.put(
        `${API_BASE_URL}/api/quick-picks/order`,
        { ids: next.map((pick) => pick._id) },
        authHeaders()
      );
    } catch (err) {
      setPicks(previous);
      setStatus({ message: err.response?.data?.msg || 'Failed to save quick pick order', tone: 'error' });
    }
  };

  return (
    <div data-testid="quick-picks" className="mx-auto max-w-3xl p-4 text-slate-900 md:p-8">
      <h1 className="mb-2 text-2xl font-bold md:text-3xl">Quick picks</h1>
      <p className="mb-6 text-slate-600">
        These parts are shared. A change here is what bids, jobs, and work orders offer.
        Saving a line on a job or work order still updates this list.
        Parts already on the shelf can be added here. A quick pick that is not on the shelf
        can be imported into inventory.
      </p>

      <FormStatus message={status.message} tone={status.tone} />

      <SectionToggle title="Add a part" className="mb-4">
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            addPick();
          }}
        >
          <PickFields
            name="new part"
            values={blank}
            onChange={(key, value) => setBlank((current) => ({ ...current, [key]: value }))}
            idPrefix="quick-pick-new"
            accessibleName={(key, label) => `New ${key === 'sku' ? 'SKU' : label.toLowerCase()}`}
          />
          <button type="submit" className="btn-primary text-sm">Add quick pick</button>
        </form>
      </SectionToggle>

      <SectionToggle title="In inventory" className="mb-4">
        <p className="mb-3 text-sm text-slate-600">
          Add a part from the shelf to this list, including one that is out of stock.
          Paid is the inventory cost. Price is that cost plus 30%.
        </p>
        {inventoryItems.some((item) => String(item?.name || item?.sku || '').trim()) ? (
          <ul aria-label="Inventory" className="space-y-2">
            {[...inventoryItems]
              .filter((item) => String(item?.name || item?.sku || '').trim())
              .sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || ''), undefined, { sensitivity: 'base' }))
              .map((item) => {
                const name = String(item.name || item.sku || 'Part').trim();
                const sku = String(item.sku || '').trim();
                const onHand = Math.max(0, Number(item.currentStock) || 0);
                const onList = Boolean(inventoryOnQuickPickList(item, picks));
                return (
                  <li
                    key={item._id || `${name}-${sku}`}
                    className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm text-slate-800 shadow-md sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span>
                      <span className="font-semibold">{name}</span>
                      {sku ? <span className="ml-2">{sku}</span> : null}
                      <span className="ml-2">{onHand} on hand</span>
                    </span>
                    {onList ? (
                      <span>On the quick pick list</span>
                    ) : (
                      <button type="button" className="btn-primary text-sm" onClick={() => addInventoryItem(item)}>
                        Add to quick picks
                      </button>
                    )}
                  </li>
                );
              })}
          </ul>
        ) : (
          <p>No inventory items yet.</p>
        )}
      </SectionToggle>

      <SectionToggle title="Quick pick list">
      {loading ? <p>Loading quick picks...</p> : null}
      {!loading && picks.length === 0 ? (
        <p>No quick picks yet. Add one here, add one from inventory, or save a line from a job or work order.</p>
      ) : null}
      {picksMissingFromInventory(picks, inventoryItems).length > 0 ? (
        <button type="button" className="btn-secondary mb-3 text-sm" onClick={importMissing}>
          Import into inventory
        </button>
      ) : null}
      <QuickPickList picks={picks} onMove={reorder}>
        {(pick) => {
          const name = pickName(pick);
          const values = drafts[pick._id] || fieldsFrom(pick);
          const stock = quickPickAvailability(pick, inventoryItems);
          const counted = quickPickStock(pick, inventoryItems);
          const inventoryAdd = counted.item
            ? inventoryQuantityChange(pick, inventoryItems, addQty[pick._id], 'add')
            : inventoryAddForPick(pick, inventoryItems);
          const onHandValue = onHand[pick._id] ?? String(counted.onHand ?? 0);
          const cueClass = stock.cue === 'Out of stock'
            ? 'mt-2 block font-semibold text-amber-700'
            : stock.cue === 'Not in inventory'
              ? 'mt-2 block font-semibold text-slate-500'
              : 'mt-2 block font-semibold text-emerald-700';
          return {
            label: (
              <>
                <PickFields
                  name={name}
                  values={values}
                  onChange={(key, value) => changeDraft(pick._id, key, value)}
                  idPrefix={`quick-pick-${pick._id}`}
                />
                <span className={cueClass}>{stock.cue}</span>
                {counted.item ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div data-stock-action="add">
                      <span className="field-label">Add quantity</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          aria-label={`Quantity for ${name}`}
                          value={addQty[pick._id] ?? '1'}
                          onChange={(event) => setAddQty((current) => ({ ...current, [pick._id]: event.target.value }))}
                          className="field w-24 shrink-0"
                        />
                        <button type="button" className="btn-secondary min-h-11 flex-1 text-sm sm:flex-none" onClick={() => addPickToInventory(pick)}>
                          Add to inventory
                        </button>
                      </div>
                    </div>
                    <div data-stock-action="set">
                      <span className="field-label">On hand</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          aria-label={`On hand for ${name}`}
                          value={onHandValue}
                          onChange={(event) => setOnHand((current) => ({ ...current, [pick._id]: event.target.value }))}
                          className="field w-24 shrink-0"
                        />
                        <button type="button" className="btn-secondary min-h-11 flex-1 text-sm sm:flex-none" onClick={() => setPickOnHand(pick)}>
                          Set on hand
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}
                <div data-part-actions className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn-primary text-sm" onClick={() => savePick(pick)}>
                    Save
                  </button>
                  {!counted.item && inventoryAdd ? (
                    <button type="button" className="btn-secondary text-sm" onClick={() => addPickToInventory(pick)}>
                      Add to inventory
                    </button>
                  ) : null}
                  <button type="button" className="btn-danger text-sm" onClick={() => removePick(pick)}>
                    Remove
                  </button>
                </div>
              </>
            ),
          };
        }}
      </QuickPickList>
      </SectionToggle>
    </div>
  );
}
