import { describe, expect, it } from 'vitest';
import { normaliseWindow } from './clock';

describe('a time window', () => {
  it('is padded so that it sorts', () => {
    expect(normaliseWindow({ start: '8:00', end: '14:30' })).toEqual({ start: '08:00', end: '14:30' });
  });

  it('keeps an open end and an open start', () => {
    expect(normaliseWindow({ start: '09:00', end: null })).toEqual({ start: '09:00', end: null });
    expect(normaliseWindow({ start: null, end: '10:30' })).toEqual({ start: null, end: '10:30' });
  });

  it('is dropped rather than shown when it is not a time of day', () => {
    expect(normaliseWindow({ start: '12:00', end: '30:00' })).toBeNull();
    expect(normaliseWindow({ start: '08:75', end: '10:00' })).toBeNull();
    expect(normaliseWindow({ start: '22:00', end: '24:00' })).toEqual({ start: '22:00', end: '24:00' });
  });
});
