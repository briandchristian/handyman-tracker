/**
 * Parts added from inventory stay on the inventory page until the jump.
 * Several parts on one job share one jump. A second job gets its own.
 */

import {
  clearJobLineJumps,
  jobLineJumpGroups,
  jobLineJumpLabel,
  jobLineJumpPath,
  rememberJobLineJump,
} from '../jobLineJump';

describe('job line jumps', () => {
  beforeEach(() => {
    clearJobLineJumps();
  });

  test('one part jumps to that job line', () => {
    const jumps = rememberJobLineJump({
      customerId: 'cust1',
      jobId: 'job1',
      lineId: 'line-a',
      jobName: 'Cameras',
      itemName: 'Switch',
    });
    const [group] = jobLineJumpGroups(jumps);
    expect(jobLineJumpLabel(group)).toBe('Jump to this job line on Cameras');
    expect(jobLineJumpPath(group.customerId, group.jobId, group.lineIds))
      .toBe('/customers/cust1/jobs/job1?line=line-a');
  });

  test('more parts on the same job share one jump', () => {
    rememberJobLineJump({
      customerId: 'cust1',
      jobId: 'job1',
      lineId: 'line-a',
      jobName: 'Cameras',
      itemName: 'Switch',
    });
    const jumps = rememberJobLineJump({
      customerId: 'cust1',
      jobId: 'job1',
      lineId: 'line-b',
      jobName: 'Cameras',
      itemName: 'Relay',
    });
    const groups = jobLineJumpGroups(jumps);
    expect(groups).toHaveLength(1);
    expect(groups[0].lineIds).toEqual(['line-a', 'line-b']);
    expect(groups[0].itemNames).toEqual(['Switch', 'Relay']);
    expect(jobLineJumpLabel(groups[0])).toBe('Jump to these job lines on Cameras');
    expect(jobLineJumpPath('cust1', 'job1', groups[0].lineIds))
      .toBe('/customers/cust1/jobs/job1?line=line-a%2Cline-b');
  });

  test('a different job keeps its own jump', () => {
    rememberJobLineJump({
      customerId: 'cust1',
      jobId: 'job1',
      lineId: 'line-a',
      jobName: 'Cameras',
      itemName: 'Switch',
    });
    const jumps = rememberJobLineJump({
      customerId: 'cust1',
      jobId: 'job2',
      lineId: 'line-c',
      jobName: 'Gate',
      itemName: 'Contact',
    });
    expect(jobLineJumpGroups(jumps).map((group) => group.jobName)).toEqual(['Cameras', 'Gate']);
  });
});
