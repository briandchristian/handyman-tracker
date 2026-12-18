/**
 * One person who opens the package is one finish.
 * A first-party cookie keeps that browser from being counted again.
 * The dashboard lists each date and how many people finished that day.
 */

import {
  BUILD_BID_FINISH_COOKIE,
  finishCookie,
  finishDay,
  finishDays,
  finishVisitorToRecord,
  readFinishVisitor,
} from '../buildBidFinish';

describe('build a bid finish counter', () => {
  test('counts a new visitor once and keeps the same cookie from counting again', () => {
    expect(finishVisitorToRecord({
      cookie: '',
      visitor: 'visitor-1234',
    })).toBe('visitor-1234');
    expect(finishVisitorToRecord({
      cookie: '',
      optedOut: true,
      visitor: 'visitor-1234',
    })).toBe('');
    expect(finishVisitorToRecord({ cookie: '', visitor: 'short' })).toBe('');

    const stored = finishCookie('visitor-1234');
    expect(stored).toContain(`${BUILD_BID_FINISH_COOKIE}=visitor-1234`);
    expect(stored).toContain('Path=/');
    expect(stored).toContain('SameSite=Lax');
    expect(readFinishVisitor(stored)).toBe('visitor-1234');
    expect(finishVisitorToRecord({
      cookie: `theme=dark; ${stored}`,
      visitor: 'visitor-9999',
    })).toBe('');
  });

  test('groups finishes onto the date each person looked, newest first', () => {
    const day = finishDay(new Date('2026-12-17T18:30:00Z'));
    expect(day).toBe('2026-12-17');
    expect(finishDays([
      { finishedOn: '2026-12-16' },
      { finishedOn: '2026-12-17' },
      { finishedOn: '2026-12-17' },
      { finishedOn: '' },
    ])).toEqual([
      { date: '2026-12-17', count: 2 },
      { date: '2026-12-16', count: 1 },
    ]);
  });
});
