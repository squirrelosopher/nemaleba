import { describe, expect, it } from 'vitest';
import { todayInBelgrade } from './serbianCalendar';

describe('today', () => {
  // Run under TZ=America/New_York or TZ=UTC as well: the answer must not move.
  it('is the calendar date in Belgrade, not on the device', () => {
    expect(todayInBelgrade(new Date('2026-12-11T23:30:00Z'))).toBe('2026-12-12');
    expect(todayInBelgrade(new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01');
    expect(todayInBelgrade(new Date('2026-12-12T21:00:00Z'))).toBe('2026-12-12');
  });
});
