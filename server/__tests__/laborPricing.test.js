/**
 * One time log, two rates.
 * Pay rate is what the company owes the person and is copied onto the entry.
 * Customer labor rate is what the customer is charged for billable hours.
 * Warranty and overhead cost the company and are not billed.
 * The customer charge is never a labor cost.
 * A job with no time entries keeps its stored hours.
 * Changing a person's pay rate does not rewrite old entries.
 */

import {
  DEFAULT_COMPANY_LABOR_RATE,
  activityLine,
  billableHours,
  companyLaborCost,
  customerLaborCharge,
  dayCharge,
  materialsSoldTotal,
  projectInvoice,
  rateForNewJob,
  redactLaborEntry,
  serviceJobLabor,
  snapshotPayRate,
} from '../lib/laborPricing.js';

describe('laborPricing', () => {
  test('starts the company customer rate at $120', () => {
    expect(DEFAULT_COMPANY_LABOR_RATE).toBe(120);
  });

  test('copies the person pay rate onto a new entry and leaves a blank rate at zero', () => {
    expect(snapshotPayRate({ laborRate: 35 })).toBe(35);
    expect(snapshotPayRate({ laborRate: 20.5 })).toBe(20.5);
    expect(snapshotPayRate({ laborRate: 0 })).toBe(0);
    expect(snapshotPayRate({})).toBe(0);
    expect(snapshotPayRate({ laborRate: -5 })).toBe(0);
  });

  test('bills install, service, and consult, and keeps warranty and overhead off the invoice', () => {
    const entries = [
      { workType: 'install', projectId: 'job', hours: 2, hourlyCost: 35 },
      { workType: 'service', projectId: 'job', hours: 1, hourlyCost: 20 },
      { workType: 'consult', projectId: 'job', hours: 0.5, hourlyCost: 35 },
      { workType: 'warranty', projectId: 'job', hours: 1, hourlyCost: 35 },
      { workType: 'bidding', hours: 1, hourlyCost: 35 },
      { workType: 'admin', hours: 1, hourlyCost: 35 },
      { workType: 'misc', hours: 1, hourlyCost: 35 },
    ];
    expect(billableHours(entries)).toBe(3.5);
    expect(customerLaborCharge(entries, 120)).toBe(420);
    expect(customerLaborCharge(entries, 60)).toBe(210);
    expect(companyLaborCost(entries)).toBe(247.5);
  });

  test('Tuesday church job: owner pay $35, customer rate $60, plus an hour of bidding', () => {
    const entries = [
      { userId: 'owner', workType: 'install', projectId: 'church', hours: 2, hourlyCost: 35 },
      { userId: 'owner', workType: 'bidding', hours: 1, hourlyCost: 35 },
    ];
    expect(customerLaborCharge(entries, 60)).toBe(120);
    expect(companyLaborCost(entries)).toBe(105);
    expect(dayCharge(entries, 'owner')).toEqual({ hours: 3, amount: 105 });
    expect(dayCharge(entries, 'helper')).toEqual({ hours: 0, amount: 0 });
  });

  test('two people on one job add their own costs and share one customer rate', () => {
    const entries = [
      { userId: 'owner', workType: 'install', projectId: 'job', hours: 2, hourlyCost: 35 },
      { userId: 'helper', workType: 'install', projectId: 'job', hours: 2, hourlyCost: 20 },
    ];
    expect(customerLaborCharge(entries, 120)).toBe(480);
    expect(companyLaborCost(entries)).toBe(110);
  });

  test('a stored ticket keeps its hours until time entries exist', () => {
    const stored = { hoursWorked: 3.5, hourlyRate: 85, laborPay: 297.5 };
    expect(serviceJobLabor(stored, [])).toEqual({
      hoursWorked: 3.5,
      laborPay: 297.5,
      customerLaborRate: 85,
    });
    const fromEntries = serviceJobLabor(
      { hoursWorked: 3.5, hourlyRate: 60, laborPay: 297.5 },
      [
        { workType: 'install', projectId: 'job', hours: 2, hourlyCost: 35 },
        { workType: 'warranty', projectId: 'job', hours: 1, hourlyCost: 35 },
      ],
    );
    expect(fromEntries).toEqual({
      hoursWorked: 2,
      laborPay: 120,
      customerLaborRate: 60,
    });
  });

  test('an older project bill stays put until labor is priced, then materials plus billable labor', () => {
    const materials = [{ quantity: 2, sold: 25 }, { quantity: 1, sold: '' }];
    expect(materialsSoldTotal(materials)).toBe(50);
    expect(projectInvoice({
      billAmount: 500,
      materials,
      entries: [{ workType: 'install', projectId: 'job', hours: 2, hourlyCost: 35 }],
      customerLaborRate: 120,
      laborPriced: false,
    })).toBe(500);
    expect(projectInvoice({
      billAmount: 500,
      materials,
      entries: [
        { workType: 'install', projectId: 'job', hours: 2, hourlyCost: 35 },
        { workType: 'warranty', projectId: 'job', hours: 1, hourlyCost: 35 },
      ],
      customerLaborRate: 120,
      laborPriced: true,
    })).toBe(290);
  });

  test('a new job copies the company rate and keeps an explicit job rate, including zero', () => {
    expect(rateForNewJob(undefined, 120)).toBe(120);
    expect(rateForNewJob('', 90)).toBe(90);
    expect(rateForNewJob(60, 120)).toBe(60);
    expect(rateForNewJob(0, 120)).toBe(0);
  });

  test('activity lines name the person and the action and leave pay rates out', () => {
    expect(activityLine({
      username: 'Alex',
      action: 'logged',
      detail: '2 hours of install on Church cameras',
    })).toBe('Alex logged 2 hours of install on Church cameras');
    const line = activityLine({
      username: 'Alex',
      action: 'changed the customer labor rate',
      detail: 'from $120 to $60 on Church cameras',
    });
    expect(line).toBe('Alex changed the customer labor rate from $120 to $60 on Church cameras');
    expect(line).not.toMatch(/\$35/);
  });

  test('staff can see their own pay rate on an entry and not someone else\'s', () => {
    const entry = { userId: 'helper', hours: 2, hourlyCost: 20, workType: 'install' };
    expect(redactLaborEntry(entry, { id: 'helper', role: 'staff' }).hourlyCost).toBe(20);
    expect(redactLaborEntry(entry, { id: 'owner', role: 'staff' }).hourlyCost).toBeUndefined();
    expect(redactLaborEntry(entry, { id: 'owner', role: 'admin' }).hourlyCost).toBe(20);
  });
});
