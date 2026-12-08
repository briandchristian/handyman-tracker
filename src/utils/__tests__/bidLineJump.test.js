/**
 * Parts added from inventory stay on the inventory page until the jump.
 * Several parts on one bid share one jump. A second bid gets its own.
 */

import {
  bidLineJumpGroups,
  bidLineJumpLabel,
  bidLineJumpPath,
  clearBidLineJumps,
  lineIdsFromSearch,
  rememberBidLineJump,
} from '../bidLineJump';

describe('bid line jumps', () => {
  beforeEach(() => {
    clearBidLineJumps();
  });

  test('one part jumps to that bid line', () => {
    const jumps = rememberBidLineJump({
      customerId: 'cust1',
      bidId: 'bid1',
      lineId: 'line-a',
      bidName: 'Cameras',
      itemName: 'Switch',
    });
    const [group] = bidLineJumpGroups(jumps);
    expect(bidLineJumpLabel(group)).toBe('Jump to this bid line on Cameras');
    expect(bidLineJumpPath(group.customerId, group.bidId, group.lineIds))
      .toBe('/customers/cust1?bid=bid1&line=line-a');
  });

  test('more parts on the same bid share one jump', () => {
    rememberBidLineJump({
      customerId: 'cust1',
      bidId: 'bid1',
      lineId: 'line-a',
      bidName: 'Cameras',
      itemName: 'Switch',
    });
    const jumps = rememberBidLineJump({
      customerId: 'cust1',
      bidId: 'bid1',
      lineId: 'line-b',
      bidName: 'Cameras',
      itemName: 'Relay',
    });
    const groups = bidLineJumpGroups(jumps);
    expect(groups).toHaveLength(1);
    expect(groups[0].lineIds).toEqual(['line-a', 'line-b']);
    expect(groups[0].itemNames).toEqual(['Switch', 'Relay']);
    expect(bidLineJumpLabel(groups[0])).toBe('Jump to these bid lines on Cameras');
    expect(bidLineJumpPath('cust1', 'bid1', groups[0].lineIds))
      .toBe('/customers/cust1?bid=bid1&line=line-a%2Cline-b');
  });

  test('a different bid keeps its own jump', () => {
    rememberBidLineJump({
      customerId: 'cust1',
      bidId: 'bid1',
      lineId: 'line-a',
      bidName: 'Cameras',
      itemName: 'Switch',
    });
    const jumps = rememberBidLineJump({
      customerId: 'cust1',
      bidId: 'bid2',
      lineId: 'line-c',
      bidName: 'Gate',
      itemName: 'Contact',
    });
    expect(bidLineJumpGroups(jumps).map((group) => group.bidName)).toEqual(['Cameras', 'Gate']);
  });

  test('reads every line id from the jump address', () => {
    expect(lineIdsFromSearch('line-a,line-b')).toEqual(['line-a', 'line-b']);
    expect(lineIdsFromSearch('')).toEqual([]);
  });
});
