/**
 * Questions staff write for the public build-a-bid walkthrough.
 * The list uses the same card as a customer bid: the question is the title,
 * the sentence is the description, and each linked part is a line with
 * quantity, cost, and price. Quoted is that unit price.
 * A question is offered only after priced quick picks are attached.
 * Several parts on one question are one priced unit. Customers never see that price.
 * More than 4 cameras asks for a custom bid.
 */
import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { authConfig } from '../services/apiClient';
import API_BASE_URL from '../config/api';
import FormStatus from './FormStatus';
import {
  BUILD_BID_SYSTEMS,
  buildBidCategoryId,
  buildBidUnitPrice,
  moveBuildBidStep,
  normalizeBuildBidCategories,
  normalizeBuildBidStep,
  offeredBuildBidSystems,
  readBuildBidSystem,
} from '../utils/buildBid';
import {
  quickPickCost,
  quickPickCustomerPrice,
  quickPickLabel,
  quickPickLaborCharge,
} from '../utils/quickPicks';

function emptyStep() {
  return {
    question: '',
    explanation: '',
    line: '',
    answer: 'count',
    max: '',
    cameras: false,
    system: 'burglar',
    quickPickId: '',
    quickPickIds: [],
  };
}

function draftFrom(step) {
  return {
    question: step?.question || '',
    explanation: step?.explanation || '',
    line: step?.line || '',
    answer: step?.answer === 'yes-no' ? 'yes-no' : 'count',
    max: step?.max == null || step?.max === '' ? '' : String(step.max),
    cameras: step?.cameras === true,
    system: readBuildBidSystem(step?.system, step?.cameras === true),
    quickPickId: step?.quickPickId || '',
    quickPickIds: linkedIds(step),
  };
}

function linkedIds(step) {
  const listed = Array.isArray(step?.quickPickIds) ? step.quickPickIds.map((id) => String(id || '')).filter(Boolean) : [];
  if (listed.length) return listed;
  return step?.quickPickId ? [String(step.quickPickId)] : [];
}

function dropPlace(event) {
  const rect = event.currentTarget.getBoundingClientRect();
  const y = typeof event.clientY === 'number' ? event.clientY : 0;
  if (!rect.height) return y < 0 ? 'above' : 'below';
  return y < rect.top + rect.height / 2 ? 'above' : 'below';
}

function money(value) {
  return Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function answerLabel(answer) {
  return answer === 'yes-no' ? 'Yes or no' : 'Count';
}

function linkedPicks(ids, picks) {
  return (Array.isArray(ids) ? ids : []).map((id) => (
    picks.find((pick) => String(pick._id) === String(id)) || null
  )).filter(Boolean);
}

function partMoney(pick, laborRate) {
  const cost = quickPickCost(pick);
  const price = quickPickCustomerPrice(pick);
  const labor = quickPickLaborCharge(pick, laborRate);
  const hours = Number(pick?.laborHours);
  const laborHours = Number.isFinite(hours) && hours > 0 ? Math.round(hours * 100) / 100 : 0;
  const total = price == null ? null : Math.round((price + labor) * 100) / 100;
  return { cost, price, labor, laborHours, total };
}

function lineLabel(pick, laborRate) {
  const name = pick.description || pick.sku || 'Line';
  const row = partMoney(pick, laborRate);
  const cost = row.cost == null ? '' : ` · Cost ${money(row.cost)}`;
  const price = row.price == null ? '' : ` · Price ${money(row.price)}`;
  const labor = row.laborHours > 0 ? ` · ${row.laborHours} hr · Labor ${money(row.labor)}` : '';
  const total = row.total == null ? '' : ` · ${money(row.total)}`;
  return `${name} · Qty 1${cost}${price}${labor}${total}`;
}

function payloadFrom(draft, step) {
  return {
    question: draft.question,
    explanation: draft.explanation,
    line: draft.line,
    answer: draft.answer,
    max: draft.answer === 'yes-no' || draft.max === '' ? null : Number(draft.max),
    cameras: draft.answer === 'count' && draft.cameras,
    system: draft.system,
    quickPickIds: linkedIds(draft),
    quickPickId: linkedIds(draft)[0] || '',
    sortOrder: step?.sortOrder,
  };
}

function asStep(saved) {
  const id = saved?.id || saved?._id;
  return {
    ...saved,
    id,
    _id: saved?._id || id,
    quickPickId: saved?.quickPickId || '',
    quickPickIds: linkedIds(saved),
    cameras: saved?.cameras === true,
  };
}

export default function BuildBidSection({ picks = [], laborRate = 0 }) {
  const [steps, setSteps] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [blank, setBlank] = useState(emptyStep);
  const [editingId, setEditingId] = useState(null);
  const [categories, setCategories] = useState(() => BUILD_BID_SYSTEMS.map((system) => ({ ...system })));
  const [newCategory, setNewCategory] = useState('');
  const [systems, setSystems] = useState(() => offeredBuildBidSystems(undefined));
  const [over, setOver] = useState(null);
  const draggingId = useRef('');
  const [status, setStatus] = useState({ message: '', tone: 'error' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/api/build-bid-steps`, authConfig());
        if (cancelled) return;
        const list = (Array.isArray(res.data?.steps) ? res.data.steps : []).map(asStep);
        setSteps(list);
        const catalog = normalizeBuildBidCategories(res.data?.categories).value;
        setCategories(catalog);
        setSystems(offeredBuildBidSystems(res.data?.systems, catalog));
        setDrafts(Object.fromEntries(list.map((step) => [step.id, draftFrom(step)])));
      } catch (err) {
        console.error('Error loading build-a-bid questions:', err);
        if (!cancelled) setStatus({ message: 'Failed to load build-a-bid questions.', tone: 'error' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const changeDraft = (id, key, value) => {
    setDrafts((current) => {
      const next = { ...(current[id] || emptyStep()), [key]: value };
      if (key === 'answer' && value === 'yes-no') next.cameras = false;
      if (key === 'cameras' && value && (next.max === '' || Number(next.max) > 4)) next.max = '4';
      return { ...current, [id]: next };
    });
  };

  const remember = (saved) => {
    const step = asStep(saved);
    setSteps((current) => {
      const index = current.findIndex((item) => item.id === step.id);
      if (index < 0) return [...current, step];
      const next = current.slice();
      next[index] = step;
      return next;
    });
    setDrafts((current) => ({ ...current, [step.id]: draftFrom(step) }));
    setStatus({ message: 'Saved', tone: 'success' });
    return step;
  };

  const assignSystem = async (step, system) => {
    const draft = { ...(drafts[step.id] || draftFrom(step)), system };
    changeDraft(step.id, 'system', system);
    const body = payloadFrom(draft, step);
    const checked = normalizeBuildBidStep({ ...body, id: step.id });
    if (!checked.ok) {
      setStatus({ message: checked.error, tone: 'error' });
      return;
    }
    try {
      const res = await axios.put(`${API_BASE_URL}/api/build-bid-steps/${step.id}`, body, authConfig());
      remember(res.data);
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to save question', tone: 'error' });
    }
  };

  const saveStep = async (step) => {
    const draft = drafts[step.id] || draftFrom(step);
    const body = payloadFrom(draft, step);
    const checked = normalizeBuildBidStep({ ...body, id: step.id });
    if (!checked.ok) {
      setStatus({ message: checked.error, tone: 'error' });
      return;
    }
    try {
      const res = await axios.put(`${API_BASE_URL}/api/build-bid-steps/${step.id}`, body, authConfig());
      remember(res.data);
      setEditingId((current) => (current === step.id ? null : current));
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to save question', tone: 'error' });
    }
  };

  const addStep = async () => {
    const body = payloadFrom(blank, { sortOrder: null });
    const checked = normalizeBuildBidStep({ ...body, id: 'draft' });
    if (!checked.ok) {
      setStatus({ message: checked.error, tone: 'error' });
      return;
    }
    try {
      const res = await axios.post(`${API_BASE_URL}/api/build-bid-steps`, body, authConfig());
      remember(res.data);
      setBlank(emptyStep());
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to save question', tone: 'error' });
    }
  };

  const saveSystems = async () => {
    const catalog = normalizeBuildBidCategories(categories);
    if (!catalog.ok) {
      setStatus({ message: catalog.error, tone: 'error' });
      return;
    }
    const offered = offeredBuildBidSystems(systems, catalog.value);
    if (!offered.length) {
      setStatus({ message: 'Choose at least one.', tone: 'error' });
      return;
    }
    try {
      const res = await axios.put(
        `${API_BASE_URL}/api/build-bid-steps/systems`,
        { systems: offered, categories: catalog.value },
        authConfig(),
      );
      const saved = normalizeBuildBidCategories(res.data?.categories).value;
      setCategories(saved);
      setSystems(offeredBuildBidSystems(res.data?.systems, saved));
      setStatus({ message: 'Saved', tone: 'success' });
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to save the system choice', tone: 'error' });
    }
  };

  const renameCategory = (id, label) => {
    setCategories((current) => current.map((category) => (
      category.id === id ? { ...category, label } : category
    )));
  };

  const addCategory = () => {
    const label = newCategory.trim();
    if (!label) {
      setStatus({ message: 'Enter a category name.', tone: 'error' });
      return;
    }
    if (categories.some((category) => category.label.toLowerCase() === label.toLowerCase())) {
      setStatus({ message: 'Category names must be different.', tone: 'error' });
      return;
    }
    const id = buildBidCategoryId(label, categories.map((category) => category.id));
    const next = [...categories, { id, label }];
    setCategories(next);
    setSystems((current) => offeredBuildBidSystems([...current, id], next));
    setNewCategory('');
  };

  const removeCategory = (id) => {
    const category = categories.find((item) => item.id === id);
    const used = steps.some((step) => (drafts[step.id]?.system || step.system) === id);
    if (used) {
      setStatus({ message: `Move the questions off ${category?.label || 'this category'} before removing it.`, tone: 'error' });
      return;
    }
    if (categories.length === 1) {
      setStatus({ message: 'Add at least one category.', tone: 'error' });
      return;
    }
    const next = categories.filter((item) => item.id !== id);
    setCategories(next);
    setSystems((current) => offeredBuildBidSystems(current.filter((item) => item !== id), next));
  };

  const reorder = async (fromId, toId, place) => {
    const previous = steps;
    const next = moveBuildBidStep(previous, fromId, toId, place);
    if (next.every((step, index) => String(step.id) === String(previous[index]?.id))) return;
    setSteps(next);
    try {
      const res = await axios.put(
        `${API_BASE_URL}/api/build-bid-steps/order`,
        { ids: next.map((step) => step.id) },
        authConfig(),
      );
      if (Array.isArray(res.data?.steps)) setSteps(res.data.steps.map(asStep));
    } catch (err) {
      setSteps(previous);
      setStatus({ message: err.response?.data?.msg || 'Failed to save the question order', tone: 'error' });
    }
  };

  const toggleSystem = (id) => {
    setSystems((current) => (
      current.includes(id)
        ? current.filter((item) => item !== id)
        : offeredBuildBidSystems([...current, id], categories)
    ));
  };

  const removeStep = async (step) => {
    const name = String(step.question || 'this question').trim();
    if (!window.confirm(`Remove ${name}?`)) return;
    try {
      await axios.delete(`${API_BASE_URL}/api/build-bid-steps/${step.id}`, authConfig());
      setSteps((current) => current.filter((item) => item.id !== step.id));
      setStatus({ message: 'Removed', tone: 'success' });
    } catch (err) {
      setStatus({ message: err.response?.data?.msg || 'Failed to remove question', tone: 'error' });
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        Each question is listed the way a customer bid is listed. Price is the part
        cost plus 30%. Labor is the company rate times the hours on that part. Quoted
        adds them together. The system choice stays above the questions. Drag a saved
        question to change its order. Rename, add, or remove a category above the questions.
        Customers see a running total. More than 4 cameras
        asks for a custom bid.
      </p>
      <FormStatus message={status.message} tone={status.tone} />
      <section className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-md" aria-label="System choice">
        <h3 className="font-semibold">What are you looking for?</h3>
        <p className="mt-1 text-sm text-slate-600">
          Check a category to offer it. Rename it, add one, or remove one. This stays before the door questions.
        </p>
        <div className="mt-3 space-y-2" role="group" aria-label="System choice">
          {categories.map((system) => (
            <div key={system.id} className="flex items-center gap-2">
              <input
                type="checkbox"
                aria-label={system.label || system.id}
                checked={systems.includes(system.id)}
                onChange={() => toggleSystem(system.id)}
              />
              <input
                aria-label={`Category ${system.id}`}
                className="field h-9 w-48 max-w-full shrink-0 py-1"
                type="text"
                value={system.label}
                onChange={(event) => renameCategory(system.id, event.target.value)}
              />
              <button
                type="button"
                className="btn-row btn-row-danger"
                aria-label={`Remove ${system.label || system.id}`}
                onClick={() => removeCategory(system.id)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            aria-label="New category"
            className="field h-9 w-48 max-w-full shrink-0 py-1"
            type="text"
            value={newCategory}
            onChange={(event) => setNewCategory(event.target.value)}
          />
          <button type="button" className="btn-row btn-row-secondary" onClick={addCategory}>
            Add category
          </button>
        </div>
        <button type="button" className="btn-row btn-row-primary mt-3" onClick={saveSystems}>
          Save systems
        </button>
      </section>
      {steps.length === 0 ? <p className="text-sm text-slate-600">No questions yet.</p> : null}
      <ul className="space-y-3" aria-label="Build a bid questions">
        {steps.map((step) => {
          const draft = drafts[step.id] || draftFrom(step);
          const lines = linkedPicks(draft.quickPickIds, picks);
          const rows = lines.map((pick) => partMoney(pick, laborRate));
          const unit = buildBidUnitPrice({ quickPickIds: draft.quickPickIds }, picks, laborRate);
          const linesTotal = rows.every((row) => row.price == null)
            ? null
            : Math.round(rows.reduce((sum, row) => sum + (row.price || 0), 0) * 100) / 100;
          const laborTotal = Math.round(rows.reduce((sum, row) => sum + row.labor, 0) * 100) / 100;
          const hoursTotal = Math.round(rows.reduce((sum, row) => sum + row.laborHours, 0) * 100) / 100;
          const editing = editingId === step.id;
          const edge = over?.id === step.id
            ? (over.place === 'above' ? 'border-t-4 border-t-emerald-600' : 'border-b-4 border-b-emerald-600')
            : '';
          return (
            <li
              key={step.id}
              draggable={!editing}
              onDragStart={(event) => {
                if (editing || (event.target.closest && event.target.closest('button, input, label, a, select, textarea'))) {
                  event.preventDefault();
                  return;
                }
                draggingId.current = step.id;
                if (event.dataTransfer) {
                  event.dataTransfer.setData('text/plain', step.id);
                  event.dataTransfer.effectAllowed = 'move';
                }
              }}
              onDragOver={(event) => {
                event.preventDefault();
                if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
                const place = dropPlace(event);
                setOver((current) => (current?.id === step.id && current.place === place ? current : { id: step.id, place }));
              }}
              onDragLeave={() => setOver((current) => (current?.id === step.id ? null : current))}
              onDrop={(event) => {
                event.preventDefault();
                const fromId = (event.dataTransfer && event.dataTransfer.getData('text/plain')) || draggingId.current;
                const place = dropPlace(event);
                setOver(null);
                draggingId.current = '';
                if (fromId) reorder(fromId, step.id, place);
              }}
              onDragEnd={() => {
                draggingId.current = '';
                setOver(null);
              }}
              className={editing ? '' : `cursor-grab ${edge}`}
            >
              <article
                aria-label={draft.question || 'Question'}
                className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-md"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{draft.question || 'Question'}</h3>
                    <p className="text-sm text-slate-600">{answerLabel(draft.answer)}</p>
                    {editing ? (
                      <p className="text-sm text-slate-600">
                        {categories.find((system) => system.id === draft.system)?.label || draft.system}
                      </p>
                    ) : (
                      <label className="mt-2 block max-w-xs text-sm text-slate-700">
                        <span className="field-label">Belongs to</span>
                        <select
                          aria-label={`System ${step.id}`}
                          className="field"
                          value={draft.system}
                          onChange={(event) => assignSystem(step, event.target.value)}
                        >
                          {categoryChoices(categories, draft.system).map((system) => (
                            <option key={system.id} value={system.id}>{system.label}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {draft.line ? <p className="text-sm text-slate-600">{draft.line}</p> : null}
                    {draft.explanation ? <p className="text-sm text-slate-600">{draft.explanation}</p> : null}
                    {draft.max !== '' && draft.max != null ? (
                      <p className="text-sm text-slate-600">Maximum {draft.max}</p>
                    ) : null}
                    {draft.cameras ? (
                      <p className="text-sm text-slate-600">More than 4 cameras needs a custom bid.</p>
                    ) : null}
                    {lines.length > 0 ? (
                      <ul className="mt-2 space-y-1 text-sm text-slate-700">
                        {lines.map((pick) => (
                          <li
                            key={String(pick._id)}
                            className="rounded-2xl border border-emerald-200 bg-white px-3 py-2 shadow-md"
                          >
                            {lineLabel(pick, laborRate)}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  <div className="sm:text-right">
                    <p className="text-sm text-slate-600">Quoted</p>
                    <p className="text-lg font-semibold">{unit == null ? '—' : money(unit)}</p>
                    {linesTotal == null ? null : (
                      <p className="text-sm text-slate-600">Lines {money(linesTotal)}</p>
                    )}
                    {hoursTotal > 0 ? (
                      <p className="text-sm text-slate-600">
                        Est. hours {hoursTotal} · Labor {money(laborTotal)}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2 sm:justify-end mt-2">
                      <button
                        type="button"
                        className="btn-row btn-row-secondary"
                        onClick={() => setEditingId(editing ? null : step.id)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn-row btn-row-danger"
                        onClick={() => removeStep(step)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
                {editing ? (
                  <div className="mt-4 border-t border-emerald-100 pt-4">
                    <StepFields
                      id={step.id}
                      draft={draft}
                      categories={categories}
                      picks={picks}
                      laborRate={laborRate}
                      onChange={(key, value) => changeDraft(step.id, key, value)}
                    />
                    <div className="mt-3">
                      <button type="button" className="btn-row btn-row-primary" onClick={() => saveStep(step)}>
                        Save
                      </button>
                    </div>
                  </div>
                ) : null}
              </article>
            </li>
          );
        })}
      </ul>
      <form
        className="space-y-3 border-t border-slate-200 pt-4"
        onSubmit={(event) => {
          event.preventDefault();
          addStep();
        }}
      >
        <StepFields
          id="new"
          labels={{
            question: 'New build-a-bid question',
            explanation: 'New build-a-bid explanation',
            line: 'New build-a-bid sentence',
            answer: 'New build-a-bid answer',
            system: 'New build-a-bid system',
            max: 'New build-a-bid maximum',
            cameras: 'New build-a-bid cameras',
            quickPick: 'New build-a-bid quick pick',
          }}
          draft={blank}
          categories={categories}
          picks={picks}
          laborRate={laborRate}
          onChange={(key, value) => {
            setBlank((current) => {
              const next = { ...current, [key]: value };
              if (key === 'answer' && value === 'yes-no') next.cameras = false;
              if (key === 'cameras' && value && (next.max === '' || Number(next.max) > 4)) next.max = '4';
              return next;
            });
          }}
        />
        <button type="submit" className="btn-primary text-sm">
          Add question
        </button>
      </form>
    </div>
  );
}

function categoryChoices(categories, current) {
  if (!current || categories.some((system) => system.id === current)) return categories;
  return [...categories, { id: current, label: current }];
}

function StepFields({ id, draft, picks, categories = BUILD_BID_SYSTEMS, onChange, labels, laborRate = 0 }) {
  const name = labels || {
    question: `Question ${id}`,
    explanation: `Explanation ${id}`,
    line: `Sentence ${id}`,
    answer: `Answer ${id}`,
    system: `System ${id}`,
    max: `Maximum ${id}`,
    cameras: `Cameras ${id}`,
    quickPick: `Quick pick ${id}`,
  };
  const linked = Array.isArray(draft.quickPickIds) ? draft.quickPickIds.map(String) : [];
  const unit = buildBidUnitPrice({ quickPickIds: linked }, picks, laborRate);
  const togglePart = (pickId, checked) => {
    const next = checked ? [...linked, pickId] : linked.filter((item) => item !== pickId);
    onChange('quickPickIds', next);
  };
  return (
    <div className="grid gap-3">
      <label>
        <span className="field-label">Question</span>
        <input
          aria-label={name.question}
          className="field"
          type="text"
          value={draft.question}
          onChange={(event) => onChange('question', event.target.value)}
        />
      </label>
      <label>
        <span className="field-label">Explanation</span>
        <textarea
          aria-label={name.explanation}
          className="field min-h-20"
          value={draft.explanation}
          onChange={(event) => onChange('explanation', event.target.value)}
        />
      </label>
      <label>
        <span className="field-label">Sentence on the bid</span>
        <input
          aria-label={name.line}
          className="field"
          type="text"
          value={draft.line}
          onChange={(event) => onChange('line', event.target.value)}
        />
      </label>
      <label>
        <span className="field-label">System</span>
        <select
          aria-label={name.system}
          className="field"
          value={draft.system}
          onChange={(event) => onChange('system', event.target.value)}
        >
          {categoryChoices(categories, draft.system).map((system) => (
            <option key={system.id} value={system.id}>{system.label}</option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="field-label">Answer</span>
          <select
            aria-label={name.answer}
            className="field"
            value={draft.answer}
            onChange={(event) => onChange('answer', event.target.value)}
          >
            <option value="count">Count</option>
            <option value="yes-no">Yes or no</option>
          </select>
        </label>
        {draft.answer === 'count' ? (
          <label>
            <span className="field-label">Maximum</span>
            <input
              aria-label={name.max}
              className="field"
              type="number"
              min="0"
              step="1"
              value={draft.max}
              onChange={(event) => onChange('max', event.target.value)}
            />
          </label>
        ) : null}
      </div>
      {draft.answer === 'count' ? (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            aria-label={name.cameras}
            type="checkbox"
            checked={draft.cameras}
            onChange={(event) => onChange('cameras', event.target.checked)}
          />
          Cameras, up to 4
        </label>
      ) : null}
      {draft.cameras ? (
        <p className="text-sm text-slate-600">More than 4 cameras needs a custom bid.</p>
      ) : null}
      <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3">
        <legend className="px-1 text-sm font-semibold">Link parts</legend>
        <p className="text-sm text-slate-600">Check the parts that are sold together. They price as one unit.</p>
        {picks.length === 0 ? (
          <p className="text-sm text-slate-600">Add quick picks first, then check them here.</p>
        ) : null}
        <ul className="space-y-2">
          {picks.map((pick) => {
            const pickId = String(pick._id);
            const partName = pick.description || pick.sku || 'part';
            return (
              <li key={pickId}>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    aria-label={`Link ${partName} ${id}`}
                    checked={linked.includes(pickId)}
                    onChange={(event) => togglePart(pickId, event.target.checked)}
                  />
                  <span>{quickPickLabel(pick)}</span>
                </label>
              </li>
            );
          })}
        </ul>
        {unit == null ? null : <p className="text-sm font-semibold">Unit {money(unit)}</p>}
      </fieldset>
    </div>
  );
}
