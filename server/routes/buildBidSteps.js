/** Saved questions for the public build-a-bid walkthrough. */
import mongoose from 'mongoose';

import {
  attachQuickPick,
  customerBuildBidSteps,
  customerBuildBidTotal,
  normalizeBuildBidStep,
  publicBuildBidOffer,
  normalizeBuildBidCategories,
  offeredBuildBidSystems,
  orderBuildBidSteps,
  starterBuildBidSteps,
} from '../../src/utils/buildBid.js';
import { finishDay, finishDays } from '../../src/utils/buildBidFinish.js';
import { normalizeBidTemplate } from '../../src/utils/bidTemplate.js';
import { BID_TEMPLATE_KEY, BUILD_BID_SETTINGS_KEY, BidTemplateSettings, BuildBidFinish, BuildBidSettings, BuildBidStep, QuickPick } from '../models/index.js';
import { authMiddleware } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { loadCompanyLaborRate } from '../lib/jobPricingSync.js';

export function registerBuildBidStepsRoutes(app) {
  app.get('/api/build-bid', asyncHandler(async (req, res) => {
    const { steps, picks, laborRate } = await loadBuildBidContext();
    res.json({
      steps: customerBuildBidSteps(steps, picks, laborRate),
      ...(await loadCatalog()),
    });
  }, { log: 'Error listing public build-a-bid questions:' }));

  app.post('/api/build-bid/total', asyncHandler(async (req, res) => {
    const { steps, picks, laborRate } = await loadBuildBidContext();
    const answers = req.body?.answers;
    const safe = answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : {};
    res.json(customerBuildBidTotal(steps, safe, picks, laborRate));
  }, { log: 'Error totaling a build-a-bid:' }));

  app.post('/api/build-bid/offer', asyncHandler(async (req, res) => {
    const { steps, picks, laborRate } = await loadBuildBidContext();
    const answers = req.body?.answers;
    const safe = answers && typeof answers === 'object' && !Array.isArray(answers) ? answers : {};
    const template = await loadBidTemplate();
    res.json(publicBuildBidOffer({ steps, answers: safe, picks, template, laborRate }));
  }, { log: 'Error opening a build-a-bid offer:' }));

  app.post('/api/build-bid/finish', asyncHandler(async (req, res) => {
    const visitor = String(req.body?.visitor || '').trim();
    if (!/^[A-Za-z0-9-]{8,80}$/.test(visitor)) {
      return res.status(400).json({ msg: 'A visitor cookie is required.' });
    }
    try {
      await BuildBidFinish.create({ visitor, finishedOn: finishDay(new Date()) });
      return res.json({ counted: true });
    } catch (err) {
      if (err?.code === 11000) return res.json({ counted: false });
      throw err;
    }
  }, { log: 'Error recording a finished build-a-bid:' }));

  app.get('/api/build-bid/finishes', authMiddleware, asyncHandler(async (req, res) => {
    const docs = await BuildBidFinish.find({}).select('finishedOn').lean();
    res.json({ total: docs.length, days: finishDays(docs) });
  }, { log: 'Error listing finished build-a-bids:' }));

  app.get('/api/build-bid-steps', authMiddleware, asyncHandler(async (req, res) => {
    if (await BuildBidStep.countDocuments() === 0) {
      try {
        await BuildBidStep.insertMany(starterBuildBidSteps().map((step) => ({
          key: step.id,
          question: step.question,
          explanation: step.explanation,
          line: step.line,
          answer: step.answer,
          max: step.max,
          cameras: step.cameras,
          system: step.system,
          sortOrder: step.sortOrder,
        })));
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
    await ensureKeypadQuestion();
    const docs = await BuildBidStep.find({}).lean();
    res.json({
      steps: orderBuildBidSteps(docs.map(present).filter(Boolean)),
      ...(await loadCatalog()),
    });
  }, { log: 'Error listing build-a-bid steps:' }));

  app.put('/api/build-bid-steps/systems', authMiddleware, asyncHandler(async (req, res) => {
    if (!Array.isArray(req.body?.systems)) {
      return res.status(400).json({ msg: 'Choose at least one.' });
    }
    const stored = await BuildBidSettings.findOne({ key: BUILD_BID_SETTINGS_KEY }).lean();
    const incoming = Array.isArray(req.body?.categories)
      ? req.body.categories
      : (stored?.categories?.length ? stored.categories : undefined);
    const catalog = normalizeBuildBidCategories(incoming);
    if (!catalog.ok) return res.status(400).json({ msg: catalog.error });
    const systems = offeredBuildBidSystems(req.body.systems, catalog.value);
    if (!systems.length) return res.status(400).json({ msg: 'Choose at least one.' });
    const previous = normalizeBuildBidCategories(stored?.categories?.length ? stored.categories : undefined).value;
    const nextIds = new Set(catalog.value.map((category) => category.id));
    const removed = previous.filter((category) => !nextIds.has(category.id));
    if (removed.length) {
      const used = new Set(await BuildBidStep.distinct('system'));
      const blocked = removed.filter((category) => used.has(category.id));
      if (blocked.length) {
        const names = blocked.map((category) => category.label).join(', ');
        return res.status(400).json({ msg: `Move the questions off ${names} before removing it.` });
      }
    }
    await BuildBidSettings.findOneAndUpdate(
      { key: BUILD_BID_SETTINGS_KEY },
      { key: BUILD_BID_SETTINGS_KEY, systems, categories: catalog.value },
      { upsert: true, new: true },
    );
    res.json({ systems, categories: catalog.value });
  }, { log: 'Error saving build-a-bid systems:' }));

  app.put('/api/build-bid-steps/order', authMiddleware, asyncHandler(async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((id) => String(id)) : [];
    const docs = await BuildBidStep.find({}).lean();
    const known = new Set(docs.map((doc) => String(doc._id)));
    const unique = new Set(ids);
    const valid = ids.length === docs.length
      && unique.size === ids.length
      && ids.every((id) => known.has(id) && mongoose.Types.ObjectId.isValid(id));
    if (!valid) return res.status(400).json({ msg: 'Build a bid order must include every question' });
    await Promise.all(ids.map((id, index) => BuildBidStep.updateOne({ _id: id }, { sortOrder: index })));
    const next = await BuildBidStep.find({}).lean();
    res.json({ steps: orderBuildBidSteps(next.map(present).filter(Boolean)) });
  }, { log: 'Error ordering build-a-bid steps:' }));

  app.post('/api/build-bid-steps', authMiddleware, asyncHandler(async (req, res) => {
    const checked = normalizeBuildBidStep({ ...req.body, id: req.body?.id || 'draft' });
    if (!checked.ok) return res.status(400).json({ msg: checked.error });
    const priced = await resolveQuickPicks(checked.value.quickPickIds);
    if (!priced.ok) return res.status(400).json({ msg: priced.error });
    const count = await BuildBidStep.countDocuments();
    const created = await BuildBidStep.create({
      ...storedFields(checked.value, priced),
      sortOrder: checked.value.sortOrder == null ? count : checked.value.sortOrder,
    });
    res.status(201).json(present(created.toObject()));
  }, { log: 'Error saving build-a-bid step:' }));

  app.put('/api/build-bid-steps/:id', authMiddleware, asyncHandler(async (req, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ msg: 'Question not found' });
    }
    const current = await BuildBidStep.findById(req.params.id).lean();
    if (!current) return res.status(404).json({ msg: 'Question not found' });
    const checked = normalizeBuildBidStep({ ...req.body, id: String(current._id) });
    if (!checked.ok) return res.status(400).json({ msg: checked.error });
    const priced = await resolveQuickPicks(checked.value.quickPickIds);
    if (!priced.ok) return res.status(400).json({ msg: priced.error });
    const saved = await BuildBidStep.findByIdAndUpdate(current._id, {
      ...storedFields(checked.value, priced),
      sortOrder: checked.value.sortOrder == null ? current.sortOrder : checked.value.sortOrder,
    }, { new: true }).lean();
    res.json(present(saved));
  }, { log: 'Error updating build-a-bid step:' }));

  app.delete('/api/build-bid-steps/:id', authMiddleware, asyncHandler(async (req, res) => {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ msg: 'Question not found' });
    }
    const removed = await BuildBidStep.findByIdAndDelete(req.params.id);
    if (!removed) return res.status(404).json({ msg: 'Question not found' });
    res.json({ msg: 'Question removed' });
  }, { log: 'Error removing build-a-bid step:' }));
}

async function loadBuildBidContext() {
  const docs = await BuildBidStep.find({}).lean();
  const steps = orderBuildBidSteps(docs.map(present).filter(Boolean));
  const ids = [...new Set(steps.flatMap((step) => step.quickPickIds || []))]
    .filter((id) => mongoose.Types.ObjectId.isValid(id));
  const picks = ids.length ? await QuickPick.find({ _id: { $in: ids } }).lean() : [];
  const laborRate = await loadCompanyLaborRate();
  return { steps, picks, laborRate };
}

async function loadBidTemplate() {
  const settings = await BidTemplateSettings.findOne({ key: BID_TEMPLATE_KEY }).lean();
  return normalizeBidTemplate(settings?.template);
}

async function loadCatalog() {
  const settings = await BuildBidSettings.findOne({ key: BUILD_BID_SETTINGS_KEY }).lean();
  const categories = normalizeBuildBidCategories(settings?.categories?.length ? settings.categories : undefined).value;
  return {
    categories,
    systems: offeredBuildBidSystems(settings ? settings.systems : undefined, categories),
  };
}

/** A catalog saved before the keypad question existed still opens with that question first. */
async function ensureKeypadQuestion() {
  const docs = await BuildBidStep.find({}).select('question key sortOrder').lean();
  const presentAlready = docs.some((doc) => doc.key === 'keypads' || /keypad/i.test(String(doc.question || '')));
  if (presentAlready) return;
  const keypad = starterBuildBidSteps().find((step) => step.id === 'keypads');
  const orders = docs
    .map((doc) => doc.sortOrder)
    .filter((order) => typeof order === 'number' && Number.isFinite(order));
  const sortOrder = orders.length ? Math.min(...orders) - 1 : 0;
  try {
    await BuildBidStep.create({
      key: keypad.id,
      question: keypad.question,
      explanation: keypad.explanation,
      line: keypad.line,
      answer: keypad.answer,
      max: keypad.max,
      cameras: keypad.cameras,
      system: keypad.system,
      sortOrder,
    });
  } catch (err) {
    if (err?.code !== 11000) throw err;
  }
}

function present(doc) {
  const checked = normalizeBuildBidStep({
    id: String(doc._id),
    question: doc.question,
    explanation: doc.explanation,
    line: doc.line,
    answer: doc.answer,
    max: doc.max,
    cameras: doc.cameras === true,
    system: doc.system,
    quickPickId: doc.quickPickId ? String(doc.quickPickId) : '',
    quickPickIds: Array.isArray(doc.quickPickIds) ? doc.quickPickIds.map((id) => String(id)) : [],
    sortOrder: doc.sortOrder,
  });
  if (!checked.ok) return null;
  return { ...checked.value, _id: String(doc._id), key: doc.key || '' };
}

async function resolveQuickPicks(ids) {
  const list = [];
  for (const raw of Array.isArray(ids) ? ids : []) {
    const id = String(raw || '').trim();
    if (!id || list.some((saved) => String(saved) === id)) continue;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return { ok: false, error: 'Choose a quick pick with a price' };
    }
    const pick = await QuickPick.findById(id).lean();
    const attached = attachQuickPick({}, pick);
    if (!attached.ok) return attached;
    list.push(pick._id);
  }
  return { ok: true, quickPickId: list[0] || null, quickPickIds: list };
}

function storedFields(value, priced) {
  return {
    question: value.question,
    explanation: value.explanation,
    line: value.line,
    answer: value.answer,
    max: value.max,
    cameras: value.cameras,
    system: value.system,
    quickPickId: priced.quickPickId,
    quickPickIds: priced.quickPickIds,
    updatedAt: new Date(),
  };
}
