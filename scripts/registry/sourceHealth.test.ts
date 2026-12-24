import { describe, expect, it } from 'vitest';
import { Fault, record, regressionOf } from './sourceHealth';

const NINE = new Date('2026-11-27T08:00:00Z');
const TEN = new Date('2026-11-27T09:00:00Z');

describe('source health', () => {
  it('keeps the last readable count and time through an unreadable run', () => {
    const readable = record({}, 'novi-sad', 41, [], NINE);
    const blocked = record({ 'novi-sad': readable }, 'novi-sad', 0, ['not JSON'], TEN);

    expect(blocked.readableEntries).toBe(41);
    expect(blocked.lastReadAt).toBe(NINE.toISOString());
  });

  it('flags a parser falling silent right after an unreadable run', () => {
    const readable = record({}, 'novi-sad', 41, [], NINE);
    const blocked = record({ 'novi-sad': readable }, 'novi-sad', 0, ['not JSON'], TEN);

    expect(regressionOf(blocked, 0)).toBe('returned 0 entries, previously 41');
    expect(regressionOf(blocked, 0, true)).toBeNull();
    expect(regressionOf(blocked, 3)).toBeNull();
    expect(regressionOf(undefined, 0)).toBeNull();
  });

  it('remembers when the trouble began, and forgets it once the source is read', () => {
    const readable = record({}, 'bor', 4, [], NINE);
    const failed = record({ bor: readable }, 'bor', 0, ['503'], TEN, Fault.Unreachable);
    const stillFailed = record({ bor: failed }, 'bor', 0, ['503'], new Date('2026-11-27T12:00:00Z'));

    expect(stillFailed.unreadableSince).toBe(TEN.toISOString());
    expect(record({ bor: stillFailed }, 'bor', 4)).not.toHaveProperty('unreadableSince');
  });
});
