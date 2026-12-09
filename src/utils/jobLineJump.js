/**
 * Parts added from inventory stay on the inventory page until the jump.
 * Several parts on one job share one jump. A second job gets its own.
 * The address lists every line so the job opens on all of them.
 */

const STORAGE_KEY = 'inventory-job-jumps';

export function readJobLineJumps() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearJobLineJumps() {
  sessionStorage.removeItem(STORAGE_KEY);
}

export function rememberJobLineJump(entry = {}) {
  const customerId = String(entry.customerId || '');
  const jobId = String(entry.jobId || '');
  if (!customerId || !jobId) return readJobLineJumps();
  const lineId = String(entry.lineId || '');
  const next = readJobLineJumps().filter((jump) => {
    if (jump.customerId !== customerId || jump.jobId !== jobId) return true;
    if (!lineId) return Boolean(jump.lineId);
    return jump.lineId !== lineId;
  });
  next.push({
    customerId,
    jobId,
    lineId,
    jobName: String(entry.jobName || 'this job'),
    itemName: String(entry.itemName || 'this part'),
  });
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function jobLineJumpGroups(jumps = []) {
  const groups = [];
  for (const jump of jumps) {
    const key = `${jump.customerId}:${jump.jobId}`;
    let group = groups.find((item) => `${item.customerId}:${item.jobId}` === key);
    if (!group) {
      group = {
        customerId: jump.customerId,
        jobId: jump.jobId,
        jobName: jump.jobName || 'this job',
        itemNames: [],
        lineIds: [],
      };
      groups.push(group);
    }
    if (jump.jobName) group.jobName = jump.jobName;
    if (jump.lineId && !group.lineIds.includes(jump.lineId)) {
      group.lineIds.push(jump.lineId);
      group.itemNames.push(jump.itemName || 'this part');
    }
  }
  return groups;
}

export function jobLineJumpLabel(group = {}) {
  const job = group.jobName || 'this job';
  if ((group.lineIds || []).length > 1) return `Jump to these job lines on ${job}`;
  return `Jump to this job line on ${job}`;
}

export function jobLineJumpPath(customerId, jobId, lineIds = []) {
  const params = new URLSearchParams();
  const ids = (Array.isArray(lineIds) ? lineIds : []).map((id) => String(id || '').trim()).filter(Boolean);
  if (ids.length) params.set('line', ids.join(','));
  const query = params.toString();
  return `/customers/${customerId}/jobs/${jobId}${query ? `?${query}` : ''}`;
}
