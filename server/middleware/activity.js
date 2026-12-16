/**
 * One activity row for a staff action. The summary line is what the log shows.
 */
import { activityLine } from '../lib/laborPricing.js';
import { Activity } from '../models/index.js';

export async function recordActivity(req, { action, entityType, entityId, detail, customerId, projectId }) {
  const summary = activityLine({ username: req.user?.username, action, detail });
  await Activity.create({
    userId: req.user?.id,
    username: req.user?.username || '',
    action: action || '',
    entityType: entityType || '',
    entityId: entityId ? String(entityId) : '',
    summary,
    customerId: customerId || undefined,
    projectId: projectId || undefined,
  });
  return summary;
}
