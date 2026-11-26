/**
 * Unsaved job lines stay in this browser tab until Save, Discard, or sign-out.
 * They are not posted until Save, because a line can draw stock.
 */

import { logoutStaff } from '../../constants/staffNav';
import {
  clearJobDraft,
  clearJobDrafts,
  jobPagePath,
  latestDirtyJobDraft,
  loadJobDraft,
  readJobDrafts,
  saveJobDraft,
} from '../jobDraft';

const line = { description: 'Switch', quantity: '2' };

describe('jobDraft', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  test('keeps a dirty ticket and drops it when the form matches the saved job', () => {
    saveJobDraft({
      customerId: 'c1',
      jobId: 'j1',
      label: 'J-2001 · Replace keypad',
      form: { name: 'Replace keypad', chargeLines: [line] },
      openLines: [0],
      dirty: true,
      updatedAt: 10,
    });

    expect(loadJobDraft('c1', 'j1')).toMatchObject({
      label: 'J-2001 · Replace keypad',
      form: { chargeLines: [line] },
      openLines: [0],
      dirty: true,
    });
    expect(jobPagePath('c1', 'j1')).toBe('/customers/c1/jobs/j1');

    saveJobDraft({
      customerId: 'c1',
      jobId: 'j1',
      label: 'J-2001 · Replace keypad',
      form: { name: 'Replace keypad' },
      dirty: false,
    });
    expect(loadJobDraft('c1', 'j1')).toBeNull();
    expect(readJobDrafts()).toEqual([]);
  });

  test('keeps each job separate and returns the latest dirty one', () => {
    saveJobDraft({
      customerId: 'c1',
      jobId: 'j1',
      label: 'Keypad',
      form: { name: 'Keypad' },
      dirty: true,
      updatedAt: 1,
    });
    saveJobDraft({
      customerId: 'c1',
      jobId: 'new',
      label: 'Cameras',
      form: { name: 'Cameras' },
      dirty: true,
      updatedAt: 5,
    });

    expect(loadJobDraft('c1', 'j1').label).toBe('Keypad');
    expect(latestDirtyJobDraft().label).toBe('Cameras');
    expect(jobPagePath('c1', 'new')).toBe('/customers/c1/jobs/new');

    clearJobDraft('c1', 'new');
    expect(loadJobDraft('c1', 'new')).toBeNull();
    expect(loadJobDraft('c1', 'j1').label).toBe('Keypad');
  });

  test('ignores a broken store and sign-out clears every unsaved ticket', () => {
    sessionStorage.setItem('job-drafts', '{');
    expect(readJobDrafts()).toEqual([]);

    saveJobDraft({
      customerId: 'c1',
      jobId: 'j1',
      label: 'Keypad',
      form: { name: 'Keypad' },
      dirty: true,
    });
    clearJobDrafts();
    expect(readJobDrafts()).toEqual([]);

    saveJobDraft({
      customerId: 'c1',
      jobId: 'j1',
      label: 'Keypad',
      form: { name: 'Keypad' },
      dirty: true,
    });
    try {
      logoutStaff();
    } catch {
      // The browser leaves for the sign-in page. This test only checks the draft.
    }
    expect(readJobDrafts()).toEqual([]);
  });
});
