/**
 * One person who opens the package offer is one finished look.
 * The browser stores a first-party cookie so that person is counted once.
 * Someone who opted out of analytics is not given that cookie and is not counted.
 * The dashboard scrolls a list of each date and how many people finished that day.
 */

export const BUILD_BID_FINISH_COOKIE = 'css_bid_finish';

const VISITOR_ID = /^[A-Za-z0-9-]{8,80}$/;

export function readFinishVisitor(cookieString) {
  const parts = String(cookieString || '').split(';');
  for (const part of parts) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== BUILD_BID_FINISH_COOKIE) continue;
    const value = decodeURIComponent(rest.join('='));
    return VISITOR_ID.test(value) ? value : '';
  }
  return '';
}

export function finishCookie(visitor) {
  const id = String(visitor || '').trim();
  if (!VISITOR_ID.test(id)) return '';
  return `${BUILD_BID_FINISH_COOKIE}=${encodeURIComponent(id)}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/** A visitor id to record, or an empty string when this browser should not be counted. */
export function finishVisitorToRecord({ cookie = '', optedOut = false, visitor } = {}) {
  if (optedOut) return '';
  if (readFinishVisitor(cookie)) return '';
  const id = String(visitor || '').trim();
  return VISITOR_ID.test(id) ? id : '';
}

/** Calendar day in Tennessee, so a late evening finish stays on that local date. */
export function finishDay(date = new Date(), timeZone = 'America/Chicago') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** Newest date first. A blank date is left out. */
export function finishDays(records) {
  const counts = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    const day = String(record?.finishedOn || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    counts.set(day, (counts.get(day) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, count]) => ({ date, count }));
}
