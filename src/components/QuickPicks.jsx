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
 * Brinks price list is a separate catalog under this page: import CSV, search,
 * and add one SKU at a time to quick picks (paid retained when set; price +30%).
 * On a quick pick, a Price checkbox can load the matching BHS dealer price.
 * Build a bid holds the public walkthrough questions. Attach a quick pick to offer one.
 * Every part has labor hours. The company labor rate from Accounting prices those hours.
 * The customer price on a part is its cost plus 30%, plus that labor.
 */
import { useEffect, useState } from 'react';
import axios from 'axios';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';
import FormStatus from './FormStatus';
import QuickPickList from './QuickPickList';
import SectionToggle from './SectionToggle';
import BuildBidSection from './BuildBidSection';
import {
  decodeBrinksCsvBytes,
  filterBrinksPriceList,
  matchingBrinksPriceItem,
  quickPickFromBrinksItem,
} from '../../server/lib/brinksPriceList.js';
import {
  inventoryAddForPick,
  inventoryOnQuickPickList,
  inventoryQuantityChange,
  inventoryRecordFromQuickPick,
  matchingQuickPick,
  moveQuickPick,
  normalizeQuickPick,
  orderQuickPicks,
  picksMissingFromInventory,
  quickPickAvailability,
  quickPickCustomerPrice,
  quickPickFromInventory,
  quickPickLaborCharge,
  quickPickStock,
} from '../utils/quickPicks';

function money(value) {
  return Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function emptyFields() {
  return { description: '', sku: '', price: '', paid: '', laborHours: '' };
}

function fieldsFrom(pick) {
  return {
    description: pick?.description || '',
    sku: pick?.sku || '',
    price: pick?.price == null || pick?.price === '' ? '' : String(pick.price),
    paid: pick?.paid == null || pick?.paid === '' ? '' : String(pick.paid),
    laborHours: pick?.laborHours == null || pick?.laborHours === '' ? '' : String(pick.laborHours),
  };
}

function pickName(pick) {
  return String(pick?.description || pick?.sku || 'this part').trim();
}

/** Read CSV bytes; File.arrayBuffer is missing or flaky in some DOM/test environments. */
async function readFileBytes(file) {
  try {
    if (file && typeof file.arrayBuffer === 'function') {
      return new Uint8Array(await file.arrayBuffer());
    }
  } catch {
    // Fall through to FileReader.
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result || []));
    reader.onerror = () => reject(reader.error || new Error('Could not read CSV'));
    reader.readAsArrayBuffer(file);
  });
}

function PickFields({
  name,
  values,
  onChange,
  idPrefix,
  accessibleName,
  brinksItems = [],
  useBhsPrice = false,
  onUseBhsPrice,
  laborRate = 0,
}) {
  const fields = [
    ['description', 'Description', 'text'],
    ['sku', 'SKU', 'text'],
    ['price', 'Price', 'number'],
    ['paid', 'Paid', 'number'],
    ['laborHours', 'Labor hours', 'number'],
  ];
  const bhsLabel = accessibleName
    ? accessibleName('useBhsPrice', 'Use BHS price')
    : `Use BHS price for ${name}`;

  const changeField = (key, value) => {
    const next = { ...values, [key]: value };
    onChange(key, value);
    if (useBhsPrice && (key === 'sku' || key === 'description')) {
      const match = matchingBrinksPriceItem(brinksItems, next);
      if (match && match.bhsPrice != null) onChange('price', String(match.bhsPrice));
    }
  };

  const toggleBhsPrice = (checked) => {
    onUseBhsPrice?.(checked);
    if (!checked) return;
    const match = matchingBrinksPriceItem(brinksItems, values);
    if (match && match.bhsPrice != null) onChange('price', String(match.bhsPrice));
  };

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
            onChange={(event) => changeField(key, event.target.value)}
            className="field"
          />
          {key === 'price' && typeof onUseBhsPrice === 'function' ? (
            <label className="mt-2 flex items-center gap-2 text-sm text-slate-700" htmlFor={`${idPrefix}-use-bhs-price`}>
              <input
                id={`${idPrefix}-use-bhs-price`}
                type="checkbox"
                aria-label={bhsLabel}
                checked={useBhsPrice}
                onChange={(event) => toggleBhsPrice(event.target.checked)}
              />
              Use BHS price
            </label>
          ) : null}
        </div>
      ))}
      <p className="text-sm text-slate-600">
        Customer {quickPickCustomerPrice(values) == null ? '—' : money(quickPickCustomerPrice(values))}
        {' · '}
        Labor {money(quickPickLaborCharge(values, laborRate))}
      </p>
    </div>
  );
}

export default function QuickPicks() {
  const [picks, setPicks] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [brinksItems, setBrinksItems] = useState([]);
  const [brinksQuery, setBrinksQuery] = useState('');
  const [drafts, setDrafts] = useState({});
  const [blank, setBlank] = useState(emptyFields);
  const [blankUseBhsPrice, setBlankUseBhsPrice] = useState(false);
  const [useBhsPriceById, setUseBhsPriceById] = useState({});
  const [addQty, setAddQty] = useState({});
  const [onHand, setOnHand] = useState({});
  const [loading, setLoading] = useState(true);
  const [laborRate, setLaborRate] = useState(0);
  const [status, setStatus] = useState({ message: '', tone: 'success' });

  const loadInventory = async () => {
    const res = await axios.get(`${API_BASE_URL}/api/inventory`, authConfig());
    const shelf = Array.isArray(res.data) ? res.data : [];
    setInventoryItems(shelf);
    return shelf;
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [pickRes, inventoryRes, brinksRes] = await Promise.all([
          axios.get(`${API_BASE_URL}/api/quick-picks`, authConfig()),
          axios.get(`${API_BASE_URL}/api/inventory`, authConfig()),
          axios.get(`${API_BASE_URL}/api/brinks-price-list`, authConfig()),
        ]);
        if (cancelled) return;
        try {
          const rateRes = await axios.get(`${API_BASE_URL}/api/settings/company-labor`, authConfig());
          if (!cancelled) setLaborRate(Number(rateRes.data?.customerLaborRate) || 0);
        } catch (rateErr) {
          console.error('Error loading company labor rate:', rateErr);
        }
        const list = orderQuickPicks(Array.isArray(pickRes.data) ? pickRes.data : (pickRes.data?.quickPicks || []));
        setPicks(list);
        setDrafts(Object.fromEntries(list.map((pick) => [pick._id, fieldsFrom(pick)])));
        setInventoryItems(Array.isArray(inventoryRes.data) ? inventoryRes.data : []);
        setBrinksItems(Array.isArray(brinksRes.data?.items) ? brinksRes.data.items : []);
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
      const res = await axios.post(`${API_BASE_URL}/api/quick-picks`, blank, authConfig());
      remember(res.data);
      setBlank(emptyFields());
      setBlankUseBhsPrice(false);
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
      const res = await axios.put(`${API_BASE_URL}/api/quick-picks/${pick._id}`, draft, authConfig());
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
      const res = await axios.post(`${API_BASE_URL}/api/quick-picks`, body, authConfig());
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
    await axios.post(url, action.body, authConfig());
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
        await axios.post(`${API_BASE_URL}/api/inventory`, inventoryRecordFromQuickPick(pick), authConfig());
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
      await axios.delete(`${API_BASE_URL}/api/quick-picks/${pick._id}`, authConfig());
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
        authConfig()
      );
    } catch (err) {
      setPicks(previous);
      setStatus({ message: err.response?.data?.msg || 'Failed to save quick pick order', tone: 'error' });
    }
  };

  const importBrinksCsv = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      event.target.value = '';
    } catch {
      // A file input can only be cleared to an empty string.
    }
    try {
      const bytes = await readFileBytes(file);
      const csv = decodeBrinksCsvBytes(bytes);
      const res = await axios.post(
        `${API_BASE_URL}/api/brinks-price-list/import`,
        { csv },
        authConfig()
      );
      const items = Array.isArray(res.data?.items) ? res.data.items : [];
      setBrinksItems(items);
      const count = Number(res.data?.count) || items.length;
      if (!count) {
        setStatus({
          message: 'No Brinks parts found in that CSV. Use Save As CSV (comma delimited) from the price list.',
          tone: 'error',
        });
        return;
      }
      setStatus({
        message: `Imported ${count} Brinks ${count === 1 ? 'part' : 'parts'}`,
        tone: 'success',
      });
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to import Brinks CSV', tone: 'error' });
    }
  };

  const deleteBrinksList = async () => {
    if (!window.confirm('Delete the entire Brinks price list?')) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/brinks-price-list`, authConfig());
      setBrinksItems([]);
      setStatus({ message: 'Brinks price list deleted', tone: 'success' });
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to delete Brinks list', tone: 'error' });
    }
  };

  const addBrinksToQuickPick = async (item) => {
    const existing = matchingQuickPick(picks, item);
    const body = quickPickFromBrinksItem(item, existing);
    const checked = normalizeQuickPick(body);
    if (!checked.ok) {
      setStatus({ message: checked.error, tone: 'error' });
      return;
    }
    try {
      const res = await axios.post(`${API_BASE_URL}/api/quick-picks`, body, authConfig());
      remember(res.data);
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to save quick pick', tone: 'error' });
    }
  };

  const visibleBrinks = filterBrinksPriceList(brinksItems, brinksQuery);
  const brinksCountLabel = `${brinksItems.length} part${brinksItems.length === 1 ? '' : 's'} loaded`;

  return (
    <div data-testid="quick-picks" className="mx-auto max-w-6xl p-4 text-slate-900 md:p-6">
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
            accessibleName={(key, label) => (
              key === 'useBhsPrice'
                ? 'Use BHS price for new part'
                : `New ${key === 'sku' ? 'SKU' : label.toLowerCase()}`
            )}
            brinksItems={brinksItems}
            useBhsPrice={blankUseBhsPrice}
            onUseBhsPrice={setBlankUseBhsPrice}
            laborRate={laborRate}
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
                  brinksItems={brinksItems}
                  useBhsPrice={Boolean(useBhsPriceById[pick._id])}
                  onUseBhsPrice={(checked) => setUseBhsPriceById((current) => ({
                    ...current,
                    [pick._id]: checked,
                  }))}
                  laborRate={laborRate}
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

      <SectionToggle title="Build a bid" className="mt-4">
        <BuildBidSection picks={picks} laborRate={laborRate} />
      </SectionToggle>

      <SectionToggle title="Brinks price list" className="mt-4">
        <p className="mb-3 text-sm text-slate-600">
          Import the Brinks dealer sheet as CSV. Re-import replaces this list.
          Add one SKU at a time to quick picks. Paid stays when already set;
          Price defaults to paid plus 30%. Use the Price checkbox on a quick pick
          to load the matching BHS dealer price.
        </p>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <label className="btn-secondary cursor-pointer text-sm">
            Import CSV
            <input
              type="file"
              accept=".csv,text/csv"
              aria-label="Import Brinks CSV"
              className="sr-only"
              onChange={importBrinksCsv}
            />
          </label>
          <button type="button" className="btn-danger text-sm" onClick={deleteBrinksList}>
            Delete Brinks list
          </button>
          <span className="text-sm text-slate-600">{brinksCountLabel}</span>
        </div>
        <div className="mb-3">
          <span className="field-label">Search</span>
          <input
            type="search"
            aria-label="Search Brinks price list"
            value={brinksQuery}
            onChange={(event) => setBrinksQuery(event.target.value)}
            className="field"
            placeholder="SKU or description"
          />
        </div>
        {visibleBrinks.length === 0 ? (
          <p>{brinksItems.length === 0 ? 'No Brinks parts loaded yet.' : 'No matching Brinks parts.'}</p>
        ) : (
          <ul aria-label="Brinks price list" className="space-y-2">
            {visibleBrinks.map((item) => {
              const onList = Boolean(matchingQuickPick(picks, item));
              const key = item._id || item.sku;
              return (
                <li
                  key={key}
                  data-on-quick-pick={onList ? 'true' : undefined}
                  className={`grid grid-cols-1 gap-3 rounded-2xl border px-3 py-3 text-sm text-slate-800 shadow-md md:grid-cols-[minmax(0,1fr)_auto] md:items-start ${
                    onList
                      ? 'border-emerald-300 bg-emerald-50'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="font-semibold break-all">{item.sku}</div>
                    {item.description ? (
                      <div className="break-words text-slate-700">{item.description}</div>
                    ) : null}
                    <div className="text-slate-600">
                      BHS $
                      {Number(item.bhsPrice).toFixed(2)}
                    </div>
                    {onList ? (
                      <div className="font-semibold text-emerald-800">On the quick pick list</div>
                    ) : null}
                  </div>
                  <div data-testid="brinks-row-actions" className="md:justify-self-end">
                    <button
                      type="button"
                      className="btn-primary w-full px-3 text-sm md:w-auto"
                      onClick={() => addBrinksToQuickPick(item)}
                    >
                      Add to quick pick
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionToggle>
    </div>
  );
}
