import { describe, expect, it } from 'vitest';
import { findRegressions, record, type SourceHealth } from './sourceHealth';

const NOBODY_EXEMPT = new Set<string>();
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
    const previous: SourceHealth = { 'novi-sad': blocked };
    const current: SourceHealth = { 'novi-sad': record(previous, 'novi-sad', 0) };

    expect(findRegressions(previous, current, NOBODY_EXEMPT)).toEqual([
      'novi-sad returned 0 entries, previously 41'
    ]);
  });
});
