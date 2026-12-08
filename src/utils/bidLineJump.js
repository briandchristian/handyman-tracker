/**
 * Parts added from inventory stay on the inventory page until the jump.
 * Several parts on one bid share one jump. A second bid gets its own.
 * The address lists every line so the bid opens on all of them.
 */

const STORAGE_KEY = 'inventory-bid-jumps';

export function readBidLineJumps() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearBidLineJumps() {
  sessionStorage.removeItem(STORAGE_KEY);
}

export function rememberBidLineJump(entry = {}) {
  const customerId = String(entry.customerId || '');
  const bidId = String(entry.bidId || '');
  if (!customerId || !bidId) return readBidLineJumps();
  const lineId = String(entry.lineId || '');
  const next = readBidLineJumps().filter((jump) => {
    if (jump.customerId !== customerId || jump.bidId !== bidId) return true;
    if (!lineId) return Boolean(jump.lineId);
    return jump.lineId !== lineId;
  });
  next.push({
    customerId,
    bidId,
    lineId,
    bidName: String(entry.bidName || 'this bid'),
    itemName: String(entry.itemName || 'this part'),
  });
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function bidLineJumpGroups(jumps = []) {
  const groups = [];
  for (const jump of jumps) {
    const key = `${jump.customerId}:${jump.bidId}`;
    let group = groups.find((item) => `${item.customerId}:${item.bidId}` === key);
    if (!group) {
      group = {
        customerId: jump.customerId,
        bidId: jump.bidId,
        bidName: jump.bidName || 'this bid',
        itemNames: [],
        lineIds: [],
      };
      groups.push(group);
    }
    if (jump.bidName) group.bidName = jump.bidName;
    if (jump.lineId && !group.lineIds.includes(jump.lineId)) {
      group.lineIds.push(jump.lineId);
      group.itemNames.push(jump.itemName || 'this part');
    }
  }
  return groups;
}

export function bidLineJumpLabel(group = {}) {
  const bid = group.bidName || 'this bid';
  if ((group.lineIds || []).length > 1) return `Jump to these bid lines on ${bid}`;
  return `Jump to this bid line on ${bid}`;
}

export function bidLineJumpPath(customerId, bidId, lineIds = []) {
  const params = new URLSearchParams();
  if (bidId) params.set('bid', String(bidId));
  const ids = (Array.isArray(lineIds) ? lineIds : []).map((id) => String(id || '').trim()).filter(Boolean);
  if (ids.length) params.set('line', ids.join(','));
  const query = params.toString();
  return `/customers/${customerId}${query ? `?${query}` : ''}`;
}

export function lineIdsFromSearch(value) {
  return String(value || '').split(',').map((id) => id.trim()).filter(Boolean);
}
