/**
 * A build-a-bid step is one question on the public walkthrough.
 * The question and the explanation are what the customer reads.
 * The line is the only sentence that prints on the finished bid.
 * One or more quick picks supply the hidden price. Linked picks are one unit.
 * That price is the part cost plus 30%, plus labor hours times the company rate.
 * A step with no priced unit is not offered. The browser receives the questions
 * and one running total.
 * Up to 4 cameras are priced. More than 4 asks for a custom bid.
 * The first public question lists the categories staff saved. A missing catalog is
 * Burglar alarm, Cameras, and Access Control. Staff can rename, add, and remove them.
 * A chosen system with no priced quick picks continues to Custom Request.
 * Staff start from the starter questions, keypad first, and attach a quick pick to each.
 * Search engines read those questions on the start screen, in the first HTML
 * response. That copy has the question and the explanation only.
 * A yes or no question is one device or none.
 * A count of 0 is a finished answer. It opens the package page.
 * That page shows the company header, the kept sentences, what is included, and one total.
 * Submitting that package uses the same bid request and keeps a copy on the customer bid.
 * The price on that bid is an estimate and can change.
 * The result keeps the company header and logo. Line prices stay off it.
 */

import { normalizeBidTemplate } from './bidTemplate.js';
import { quickPickCharge } from './quickPicks.js';

export const CAMERA_LIMIT = 4;

/** Shown with the package price. The amount is not a final quote. */
export const BUILD_BID_PRICE_DISCLAIMER = 'This price is only an estimate and is subject to change.';

export const BUILD_BID_SYSTEMS = [
  { id: 'burglar', label: 'Burglar alarm' },
  { id: 'cameras', label: 'Cameras' },
  { id: 'access', label: 'Access Control' },
];

/** A stable id for a new category. A repeated name gets a number on the end. */
export function buildBidCategoryId(label, taken = []) {
  const base = String(label || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!base) return '';
  const used = new Set(taken.map((id) => String(id)));
  if (!used.has(base)) return base;
  let count = 2;
  while (used.has(`${base}-${count}`)) count += 1;
  return `${base}-${count}`;
}

/**
 * The category list staff edit. A missing list is the original three.
 * Names must be filled in and different from each other.
 */
export function normalizeBuildBidCategories(input) {
  if (!Array.isArray(input)) {
    return { ok: true, value: BUILD_BID_SYSTEMS.map((system) => ({ ...system })) };
  }
  const value = [];
  const ids = new Set();
  const labels = new Set();
  for (const item of input) {
    const label = String(item?.label || '').trim();
    if (!label) return { ok: false, error: 'Enter a category name.' };
    const labelKey = label.toLowerCase();
    if (labels.has(labelKey)) return { ok: false, error: 'Category names must be different.' };
    let id = String(item?.id || '').trim().toLowerCase();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) id = buildBidCategoryId(label, [...ids]);
    if (!id || ids.has(id)) return { ok: false, error: 'Category names must be different.' };
    labels.add(labelKey);
    ids.add(id);
    value.push({ id, label });
  }
  if (!value.length) return { ok: false, error: 'Add at least one category.' };
  return { ok: true, value };
}

/** Systems the customer can check. A missing list means every saved category. An empty list means none. */
export function offeredBuildBidSystems(systems, categories) {
  const catalog = normalizeBuildBidCategories(categories).value;
  if (!Array.isArray(systems)) return catalog.map((system) => system.id);
  const chosen = new Set(systems.map((id) => String(id)));
  return catalog.map((system) => system.id).filter((id) => chosen.has(id));
}

/** A question belongs to one category. A camera question with no category is Cameras. */
export function readBuildBidSystem(value, cameras = false) {
  const raw = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (raw === 'burglar' || raw === 'burglar alarm') return 'burglar';
  if (raw === 'cameras' || raw === 'camera') return 'cameras';
  if (raw === 'access' || raw === 'access control') return 'access';
  const slug = raw.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return slug;
  return cameras === true ? 'cameras' : 'burglar';
}

/**
 * Questions for the systems the customer chose.
 * A choice with no priced question continues to Custom Request.
 */
export function stepsForBuildBidSelection(selected, steps, categories) {
  const known = new Set(normalizeBuildBidCategories(categories).value.map((system) => system.id));
  const choices = [...new Set((Array.isArray(selected) ? selected : []).map((id) => String(id)).filter((id) => known.has(id)))];
  if (!choices.length) return { ok: false, error: 'Choose at least one.' };
  const ready = new Set((Array.isArray(steps) ? steps : []).map((step) => step?.system));
  if (choices.some((id) => !ready.has(id))) return { ok: false, redirect: '/bid' };
  return {
    ok: true,
    steps: (Array.isArray(steps) ? steps : []).filter((step) => choices.includes(step?.system)),
  };
}

export function normalizeBuildBidStep(input = {}) {
  const id = String(input.id || '').trim();
  if (!id) return { ok: false, error: 'Enter a step id' };
  const question = String(input.question || '').trim();
  if (!question) return { ok: false, error: 'Enter a question' };
  const line = String(input.line || '').trim();
  if (!line) return { ok: false, error: 'Enter the sentence that prints on the bid' };

  const answer = readAnswerKind(input.answer);
  if (!answer) return { ok: false, error: 'Choose a count or a yes or no question' };

  const cameras = input.cameras === true;
  const max = readMax(input.max, { answer, cameras });
  if (!max.ok) return max;

  const sortOrder = readSort(input.sortOrder);
  return {
    ok: true,
    value: {
      id,
      question,
      explanation: String(input.explanation || '').trim(),
      line,
      answer,
      max: max.value,
      cameras,
      system: readBuildBidSystem(input.system, cameras),
      quickPickId: readQuickPickIds(input)[0] || '',
      quickPickIds: readQuickPickIds(input),
      sortOrder,
    },
  };
}

export function orderBuildBidSteps(list) {
  return [...(Array.isArray(list) ? list : [])].sort((a, b) => {
    const order = savedOrder(a) - savedOrder(b);
    if (order) return order;
    return String(a?.question || '').localeCompare(String(b?.question || ''), undefined, { sensitivity: 'base' });
  });
}

/** Place one saved question above or below another and number the list from the top. */
export function moveBuildBidStep(list, fromId, toId, place) {
  const items = orderBuildBidSteps(list);
  const key = (step) => String(step?.id || step?._id || '');
  const fromIndex = items.findIndex((step) => key(step) === String(fromId));
  const toIndex = items.findIndex((step) => key(step) === String(toId));
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return items;
  const next = items.slice();
  const [moved] = next.splice(fromIndex, 1);
  let insertAt = next.findIndex((step) => key(step) === String(toId));
  if (place === 'below') insertAt += 1;
  next.splice(insertAt, 0, moved);
  return next.map((step, index) => ({ ...step, sortOrder: index }));
}

/** First questions. None are offered until a priced quick pick is attached. */
export function starterBuildBidSteps() {
  return STARTER_STEPS.map((step) => {
    const checked = normalizeBuildBidStep(step);
    if (!checked.ok) throw new Error(checked.error);
    return checked.value;
  });
}

/**
 * Questions a search engine can read on the start screen.
 * A missing list uses the starter wording. An empty list stays empty.
 * The printed bid line, part numbers, and prices stay off.
 */
export function crawlableBuildBidQuestions(steps) {
  const source = Array.isArray(steps) ? steps : starterBuildBidSteps();
  return source
    .map((step) => ({
      question: String(step?.question || '').trim(),
      explanation: String(step?.explanation || '').trim(),
    }))
    .filter((step) => step.question);
}

export function attachQuickPick(step, pick) {
  if (!pick || !String(pick._id || '').trim()) {
    return { ok: false, error: 'Choose a quick pick with a price' };
  }
  if (quickPickCharge(pick, 0) == null) {
    return { ok: false, error: 'That quick pick has no price' };
  }
  const id = String(pick._id).trim();
  return {
    ok: true,
    value: { ...step, quickPickId: id, quickPickIds: [id] },
  };
}

/** The parts on one question. Their prices add up to one unit. */
export function linkQuickPicks(step, picks) {
  const list = Array.isArray(picks) ? picks : [];
  if (!list.length) {
    return { ok: true, value: { ...step, quickPickId: '', quickPickIds: [] } };
  }
  const ids = [];
  for (const pick of list) {
    const attached = attachQuickPick(step, pick);
    if (!attached.ok) return attached;
    if (!ids.includes(attached.value.quickPickId)) ids.push(attached.value.quickPickId);
  }
  return { ok: true, value: { ...step, quickPickId: ids[0], quickPickIds: ids } };
}

/** Staff see this sum. Customers never receive it. */
export function buildBidUnitPrice(step, picks, laborRate = 0) {
  const cents = unitCents(step, picksById(picks), laborRate);
  return cents == null ? null : cents / 100;
}

/** Questions the customer can answer. Prices, part numbers, and print lines stay off. */
export function publicBuildBidSteps(steps) {
  return offeredSteps(steps).map((step) => ({
    id: step.id,
    question: step.question,
    explanation: step.explanation,
    answer: step.answer,
    max: step.max,
    cameras: step.cameras,
    system: step.system,
  }));
}

/** Questions whose quick pick still has a price. The price itself stays off. */
export function customerBuildBidSteps(steps, picks, laborRate = 0) {
  return publicBuildBidSteps(pricedSteps(steps, picks, laborRate));
}

/** One total for the answers so far. An invalid answer is named and left out of the total. */
export function customerBuildBidTotal(steps, answers, picks, laborRate = 0) {
  const offered = pricedSteps(steps, picks, laborRate);
  let error = '';
  for (const step of offered) {
    const raw = answers?.[step.id];
    if (raw === '' || raw == null) continue;
    const read = readBuildBidAnswer(step, raw);
    if (!read.ok) {
      error = read.error || 'Enter a whole number';
      break;
    }
  }
  const quote = { total: runningTotal(offered, answers, picks, laborRate).total };
  if (error) quote.error = error;
  return quote;
}

export function readBuildBidAnswer(step, raw) {
  if (step?.answer === 'yes-no') return readYesNo(raw);
  const count = readWholeNumber(raw);
  if (!count.ok) return { ok: false, error: 'Enter a whole number' };
  if (step?.cameras && count.quantity > CAMERA_LIMIT) {
    return { ok: false, error: 'A custom bid needs to be performed.' };
  }
  if (step?.max != null && count.quantity > step.max) {
    return { ok: false, error: `Enter ${step.max} or fewer` };
  }
  return count;
}

/** One number. Line prices are not included. */
export function runningTotal(steps, answers, picks, laborRate = 0) {
  return { total: totalCents(steps, answers, picks, laborRate) / 100 };
}

/**
 * Bid-shaped result. The body is the sentences written for the steps
 * the customer kept. The company header comes from the bid template.
 */
export function buildBidResult({ steps, answers, picks, template, laborRate = 0 } = {}) {
  const company = normalizeBidTemplate(template);
  const byId = picksById(picks);
  const lines = [];
  let cents = 0;
  for (const step of offeredSteps(steps)) {
    const answer = readBuildBidAnswer(step, answers?.[step.id]);
    const quantity = answer.ok ? answer.quantity : 0;
    if (!quantity) continue;
    const priceCents = unitCents(step, byId, laborRate);
    if (priceCents == null) continue;
    cents += priceCents * quantity;
    lines.push({ text: step.line, quantity });
  }
  return {
    logo: '/logo.png',
    companyNameLine1: company.companyNameLine1,
    companyNameLine2: company.companyNameLine2,
    companyNameLine3: company.companyNameLine3,
    subtitle: company.subtitle,
    license: company.license,
    phone: company.phone,
    email: company.email,
    bidAmountLabel: company.bidAmountLabel,
    quantityColumn: company.quantityColumn,
    lines,
    total: cents / 100,
  };
}

/** Package the customer sees after answering, including a count of zero. Line prices stay off. */
export function publicBuildBidOffer({ steps, answers, picks, template, laborRate = 0 } = {}) {
  const result = buildBidResult({ steps, answers, picks, template, laborRate });
  const company = normalizeBidTemplate(template);
  return {
    logo: result.logo,
    companyNameLine1: result.companyNameLine1,
    companyNameLine2: result.companyNameLine2,
    companyNameLine3: result.companyNameLine3,
    subtitle: result.subtitle,
    license: result.license,
    phone: result.phone,
    email: result.email,
    bidAmountLabel: result.bidAmountLabel,
    includedHeading: company.includedHeading,
    includedItems: company.includedItems,
    lines: result.lines,
    total: result.total,
  };
}

/**
 * The package saved on the customer bid. It is the page the customer saw.
 * Part prices, part numbers, and costs are left out.
 */
export function customerPackageCopy(offer) {
  if (!offer || typeof offer !== 'object' || Array.isArray(offer)) return null;
  const lines = (Array.isArray(offer.lines) ? offer.lines : [])
    .map((line) => ({
      text: String(line?.text || '').trim(),
      quantity: Number(line?.quantity),
    }))
    .filter((line) => line.text && Number.isInteger(line.quantity) && line.quantity > 0);
  const total = Number(offer.total);
  const includedItems = (Array.isArray(offer.includedItems) ? offer.includedItems : [])
    .map((item) => String(item || '').trim())
    .filter(Boolean);
  const companyName = [offer.companyNameLine1, offer.companyNameLine2, offer.companyNameLine3, offer.companyName]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(' ');
  return {
    companyName,
    license: String(offer.license || '').trim(),
    phone: String(offer.phone || '').trim(),
    bidAmountLabel: String(offer.bidAmountLabel || 'Bid Amount').trim() || 'Bid Amount',
    includedHeading: String(offer.includedHeading || '').trim(),
    includedItems,
    lines,
    total: Number.isFinite(total) && total >= 0 ? Math.round(total * 100) / 100 : 0,
  };
}

const STARTER_STEPS = [
  {
    id: 'keypads',
    question: 'How many Keypads do you want?',
    explanation: 'You must have 1, but can add remote panels to additional locations such as one in the master bedroom, or in the garage.',
    line: 'Keypad in the kitchen, or living room.',
    answer: 'count',
    system: 'burglar',
    sortOrder: 0,
  },
  {
    id: 'doors',
    question: 'How many doors do you have?',
    explanation: 'Count the egress doors people use to enter or leave the building.',
    line: 'Door contacts on the egress doors.',
    answer: 'count',
    system: 'burglar',
    sortOrder: 1,
  },
  {
    id: 'motions',
    question: 'How many motion detectors do you need?',
    explanation: 'A living room with large windows that reach the ground usually needs a motion detector.',
    line: 'Motion detectors in rooms that can be entered from the ground.',
    answer: 'count',
    system: 'burglar',
    sortOrder: 2,
  },
  {
    id: 'smokes',
    question: 'How many smoke detectors do you need?',
    explanation: 'Put one outside the bedrooms and one on each floor, including the basement.',
    line: 'Smoke detectors outside the bedrooms and on each floor.',
    answer: 'count',
    system: 'burglar',
    sortOrder: 3,
  },
  {
    id: 'glassbreaks',
    question: 'How many glassbreak detectors do you need?',
    explanation: 'A glassbreak detector listens for breaking glass where a motion detector does not already cover the windows.',
    line: 'Glassbreak detectors for windows a motion detector does not cover.',
    answer: 'count',
    system: 'burglar',
    sortOrder: 4,
  },
  {
    id: 'thermostat',
    question: 'Do you need a thermostat?',
    explanation: 'A thermostat can follow the alarm so the heat or air turns back on when the system is disarmed.',
    line: 'Thermostat on the alarm schedule.',
    answer: 'yes-no',
    system: 'burglar',
    sortOrder: 5,
  },
  {
    id: 'cameras',
    question: 'How many cameras do you need?',
    explanation: 'Price up to 4 cameras here. More than 4 needs a custom bid.',
    line: 'Cameras covering the doors and approaches.',
    answer: 'count',
    cameras: true,
    system: 'cameras',
    max: 4,
    sortOrder: 6,
  },
];

function pricedSteps(steps, picks, laborRate = 0) {
  const byId = picksById(picks);
  return offeredSteps(steps).filter((step) => unitCents(step, byId, laborRate) != null);
}

function offeredSteps(steps) {
  return orderBuildBidSteps(
    (Array.isArray(steps) ? steps : [])
      .map((step) => {
        const checked = normalizeBuildBidStep(step);
        return checked.ok ? checked.value : null;
      })
      .filter(Boolean)
  ).filter((step) => linkedIds(step).length && step.question && step.line);
}

function totalCents(steps, answers, picks, laborRate = 0) {
  const byId = picksById(picks);
  return offeredSteps(steps).reduce((sum, step) => {
    const answer = readBuildBidAnswer(step, answers?.[step.id]);
    const quantity = answer.ok ? answer.quantity : 0;
    if (!quantity) return sum;
    const priceCents = unitCents(step, byId, laborRate);
    if (priceCents == null) return sum;
    return sum + priceCents * quantity;
  }, 0);
}

function picksById(picks) {
  return new Map(
    (Array.isArray(picks) ? picks : []).map((pick) => [String(pick?._id || ''), pick])
  );
}

function readQuickPickIds(input) {
  const raw = Array.isArray(input?.quickPickIds) ? input.quickPickIds : [];
  const ids = [...new Set(raw.map((id) => String(id || '').trim()).filter(Boolean))];
  if (ids.length) return ids;
  const single = String(input?.quickPickId || '').trim();
  return single ? [single] : [];
}

function linkedIds(step) {
  return readQuickPickIds(step);
}

function unitCents(step, byId, laborRate = 0) {
  const ids = linkedIds(step);
  if (!ids.length) return null;
  let cents = 0;
  for (const id of ids) {
    const charge = quickPickCharge(byId.get(id), laborRate);
    if (charge == null) return null;
    cents += Math.round(charge * 100);
  }
  return cents;
}

function readAnswerKind(value) {
  const kind = String(value || 'count').trim().toLowerCase();
  if (kind === 'count') return 'count';
  if (kind === 'yes-no' || kind === 'yes/no') return 'yes-no';
  return '';
}

function readMax(value, { answer, cameras }) {
  if (answer === 'yes-no') return { ok: true, value: 1 };
  if (value === '' || value == null) {
    return { ok: true, value: cameras ? CAMERA_LIMIT : null };
  }
  const amount = Number(value);
  if (!Number.isInteger(amount)) return { ok: false, error: 'Maximum must be a whole number' };
  if (amount < 0) return { ok: false, error: 'Maximum must be zero or more' };
  if (cameras) return { ok: true, value: Math.min(amount, CAMERA_LIMIT) };
  return { ok: true, value: amount };
}

function readSort(value) {
  if (value == null || value === '') return null;
  const order = Number(value);
  return Number.isFinite(order) ? order : null;
}

function savedOrder(step) {
  return typeof step?.sortOrder === 'number' && Number.isFinite(step.sortOrder)
    ? step.sortOrder
    : Number.POSITIVE_INFINITY;
}

function readWholeNumber(raw) {
  if (raw === '' || raw == null) return { ok: true, quantity: 0 };
  if (typeof raw === 'boolean' || typeof raw === 'number' && !Number.isInteger(raw)) {
    return { ok: false };
  }
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) return { ok: false };
  return { ok: true, quantity: Number(text) };
}

function readYesNo(raw) {
  if (raw === true) return { ok: true, quantity: 1 };
  if (raw === false || raw === '' || raw == null) return { ok: true, quantity: 0 };
  const token = String(raw).trim().toLowerCase();
  if (token === 'yes' || token === 'y' || token === '1') return { ok: true, quantity: 1 };
  if (token === 'no' || token === 'n' || token === '0') return { ok: true, quantity: 0 };
  return { ok: false, error: 'Answer yes or no' };
}
