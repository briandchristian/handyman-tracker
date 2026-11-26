/**
 * Unsaved job lines stay in this browser tab until Save, Discard, or sign-out.
 * They are not posted until Save, because a line can draw stock.
 */

const STORAGE_KEY = 'job-drafts';

export function jobDraftKey(customerId, jobId) {
  return `${customerId}:${jobId || 'new'}`;
}

export function jobPagePath(customerId, jobId) {
  return `/customers/${customerId}/jobs/${jobId || 'new'}`;
}

export function readJobDrafts() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item) => item && item.dirty) : [];
  } catch {
    return [];
  }
}

function writeJobDrafts(drafts) {
  if (!drafts.length) {
    sessionStorage.removeItem(STORAGE_KEY);
    return;
  }
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
}

export function saveJobDraft(draft) {
  const key = jobDraftKey(draft.customerId, draft.jobId);
  const rest = readJobDrafts().filter((item) => jobDraftKey(item.customerId, item.jobId) !== key);
  if (!draft.dirty) {
    writeJobDrafts(rest);
    return;
  }
  rest.push({
    customerId: String(draft.customerId),
    jobId: String(draft.jobId || 'new'),
    label: String(draft.label || 'Job'),
    form: draft.form,
    openLines: Array.isArray(draft.openLines) ? draft.openLines : [],
    dirty: true,
    updatedAt: draft.updatedAt || Date.now(),
  });
  writeJobDrafts(rest);
}

export function loadJobDraft(customerId, jobId) {
  const key = jobDraftKey(customerId, jobId);
  return readJobDrafts().find((item) => jobDraftKey(item.customerId, item.jobId) === key) || null;
}

export function clearJobDraft(customerId, jobId) {
  const key = jobDraftKey(customerId, jobId);
  writeJobDrafts(readJobDrafts().filter((item) => jobDraftKey(item.customerId, item.jobId) !== key));
}

export function clearJobDrafts() {
  sessionStorage.removeItem(STORAGE_KEY);
}

export function latestDirtyJobDraft() {
  return readJobDrafts()
    .slice()
    .sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))[0] || null;
}
