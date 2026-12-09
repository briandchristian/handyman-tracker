/**
 * The inventory page adds a part to a bid the same way it adds one to a job.
 * Older project records stay out of this list. Archived bids stay out of the jump list.
 */

import { bidsForInventory, filterJobs } from '../inventoryJobs';

const customers = [
  {
    _id: 'cust1',
    name: 'Job Co',
    accountNumber: 'A-1001',
    projects: [{ _id: 'proj1', name: 'Old project' }],
    serviceJobs: [{ _id: 'job1', name: 'Cameras' }],
    bids: [
      { _id: 'bid1', name: 'Cameras', quoteNumber: 'A-1001-B0001', markupPercent: 30, status: 'draft' },
      { _id: 'bid2', name: 'Gate', quoteNumber: 'A-1001-B0002', status: 'sent' },
      { _id: 'bid3', name: 'Old cameras', quoteNumber: 'A-1001-B0003', archivedAt: '2026-11-01' },
    ],
  },
];

describe('bidsForInventory', () => {
  test('lists bids and leaves jobs and older projects out', () => {
    const bids = bidsForInventory(customers);
    expect(bids).toHaveLength(2);
    expect(bids.map((bid) => bid.bidId).sort()).toEqual(['bid1', 'bid2']);
    expect(bids.find((bid) => bid.bidId === 'bid1')).toMatchObject({
      customerId: 'cust1',
      value: 'cust1:bid1',
      quoteNumber: 'A-1001-B0001',
      markupPercent: 30,
      label: 'A-1001-B0001 · Cameras (Job Co · A-1001)',
    });
    expect(bids.some((bid) => String(bid.label).includes('Old project'))).toBe(false);
    expect(bids.some((bid) => bid.jobId)).toBe(false);
  });

  test('uses the starting markup when the bid has none', () => {
    const bids = bidsForInventory(customers);
    expect(bids.find((bid) => bid.bidId === 'bid2').markupPercent).toBe(30);
  });

  test('filters by the quote number', () => {
    const bids = bidsForInventory(customers);
    expect(filterJobs(bids, 'b0002')).toHaveLength(1);
    expect(filterJobs(bids, 'b0002')[0].bidName).toBe('Gate');
  });
});
