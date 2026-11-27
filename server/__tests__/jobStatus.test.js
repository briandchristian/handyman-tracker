/**
 * Job status only moves forward.
 * Pending, then bid, schedule, complete, and bill.
 * A service ticket goes scheduled, completed, invoiced, paid.
 * A Brinks ticket goes assigned, scheduled, completed, invoiced, paid.
 * Job profit is green only after that last step, with a bill and known costs.
 */

import { SERVICE_JOB_STATUS_VALUES } from '../lib/customerWork.js';
import { SUBCONTRACTOR_STATUS_VALUES } from '../lib/subcontractorWorkOrders.js';
import {
  PROJECT_STATUS_FLOW,
  SERVICE_STATUS_FLOW,
  SUBCONTRACTOR_STATUS_FLOW,
  advanceStatus,
  completedJobProfit,
  forwardChoices,
  jobProfitIsComplete,
  jobProfitTone,
} from '../lib/jobStatus.js';

describe('job status flow', () => {
  test('matches the status lists the rest of the app already uses', () => {
    expect(PROJECT_STATUS_FLOW).toEqual(['Pending', 'Bidded', 'Scheduled', 'Completed', 'Billed']);
    expect(SERVICE_STATUS_FLOW).toEqual(SERVICE_JOB_STATUS_VALUES);
    expect(SUBCONTRACTOR_STATUS_FLOW).toEqual(SUBCONTRACTOR_STATUS_VALUES);
  });

  test('moves a project forward and keeps a later status', () => {
    expect(advanceStatus('Pending', 'Bidded', PROJECT_STATUS_FLOW)).toBe('Bidded');
    expect(advanceStatus('Bidded', 'Scheduled', PROJECT_STATUS_FLOW)).toBe('Scheduled');
    expect(advanceStatus('Scheduled', 'Completed', PROJECT_STATUS_FLOW)).toBe('Completed');
    expect(advanceStatus('Completed', 'Billed', PROJECT_STATUS_FLOW)).toBe('Billed');
    expect(advanceStatus('Billed', 'Bidded', PROJECT_STATUS_FLOW)).toBe('Billed');
    expect(advanceStatus('Billed', 'Scheduled', PROJECT_STATUS_FLOW)).toBe('Billed');
    expect(advanceStatus('Billed', 'Completed', PROJECT_STATUS_FLOW)).toBe('Billed');
    expect(advanceStatus('Completed', 'Scheduled', PROJECT_STATUS_FLOW)).toBe('Completed');
  });

  test('moves a service ticket forward and keeps paid', () => {
    expect(advanceStatus('scheduled', 'completed', SERVICE_STATUS_FLOW)).toBe('completed');
    expect(advanceStatus('completed', 'invoiced', SERVICE_STATUS_FLOW)).toBe('invoiced');
    expect(advanceStatus('invoiced', 'paid', SERVICE_STATUS_FLOW)).toBe('paid');
    expect(advanceStatus('paid', 'scheduled', SERVICE_STATUS_FLOW)).toBe('paid');
    expect(advanceStatus('invoiced', 'completed', SERVICE_STATUS_FLOW)).toBe('invoiced');
  });

  test('offers only the current service step and the ones after it', () => {
    const choices = [
      { value: 'scheduled', label: 'Scheduled' },
      { value: 'completed', label: 'Completed' },
      { value: 'invoiced', label: 'Invoiced' },
      { value: 'paid', label: 'Paid' },
    ];
    expect(forwardChoices(choices, 'invoiced').map((item) => item.value)).toEqual(['invoiced', 'paid']);
    expect(forwardChoices(choices, '').map((item) => item.value)).toEqual(choices.map((item) => item.value));
  });
});

describe('job profit color', () => {
  test('is green only when the last status has a bill and known costs', () => {
    expect(jobProfitIsComplete({
      recordKind: 'project',
      workflowStatus: 'Billed',
      billed: 200,
      materialsMissingCost: false,
      laborKnown: true,
    })).toBe(true);
    expect(jobProfitIsComplete({
      recordKind: 'project',
      workflowStatus: 'Completed',
      billed: 200,
      materialsMissingCost: false,
      laborKnown: true,
    })).toBe(false);
    expect(jobProfitIsComplete({
      recordKind: 'project',
      workflowStatus: 'Billed',
      billed: 200,
      materialsMissingCost: true,
      laborKnown: true,
    })).toBe(false);
    expect(jobProfitIsComplete({
      recordKind: 'service',
      workflowStatus: 'paid',
      billed: 120,
      materialsMissingCost: false,
      laborRequired: true,
      laborKnown: false,
    })).toBe(false);
    expect(jobProfitIsComplete({
      recordKind: 'service',
      workflowStatus: 'paid',
      billed: 120,
      materialsMissingCost: false,
      laborRequired: true,
      laborKnown: true,
    })).toBe(true);
    expect(jobProfitIsComplete({
      recordKind: 'service',
      workflowStatus: 'invoiced',
      billed: 120,
      materialsMissingCost: false,
      laborKnown: true,
    })).toBe(false);
    expect(jobProfitTone({ status: 'Scheduled' })).toBe('scheduled');
    expect(jobProfitTone({ status: 'Bidded' })).toBe('bid');
    expect(jobProfitTone({ status: 'Pending' })).toBe('pending');
    expect(jobProfitTone({ status: 'Completed' })).toBe('done');
    expect(jobProfitTone({ displayStatus: 'Invoiced' })).toBe('invoiced');
    expect(jobProfitTone({ status: 'Billed', profitComplete: true })).toBe('complete');
    expect(jobProfitTone({ displayStatus: 'Paid', profitComplete: false })).toBe('paid');
  });

  test('totals only the green jobs', () => {
    expect(completedJobProfit([
      { profitComplete: true, contribution: 80 },
      { status: 'Scheduled', contribution: 40 },
      { profitComplete: true, contribution: 15.5 },
    ])).toBe(95.5);
  });
});
