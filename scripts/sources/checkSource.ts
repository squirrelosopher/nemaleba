import { findRegressions, record, type SourceHealth } from '../registry/sourceHealth';
import { collectFrom } from './collectSource';
import type { OutageSource } from './OutageSource';

type Status = 'readable' | 'readable, no rows' | 'unreadable feed' | 'unexpected zero' | 'collection error';

interface SourceCheck {
  status: Status;
  entries: number | null;
  details: string[];
}

export async function checkSource(source: OutageSource, previous: SourceHealth): Promise<SourceCheck> {
  let result;
  try {
    result = await collectFrom(source);
  } catch (error) {
    return { status: 'collection error', entries: null, details: [String(error)] };
  }

  const { outages, unreadable, lines } = result;
  const entries = outages.length;

  if (unreadable.length > 0) {
    return { status: 'unreadable feed', entries, details: unreadable };
  }

  const current = { [source.id]: record(previous, source.id, entries) };
  const expectedSilence = new Set(source.silenceIsExpected ? [source.id] : []);
  const regressions = findRegressions(previous, current, expectedSilence);
  if (regressions.length > 0) {
    return { status: 'unexpected zero', entries, details: [...regressions, ...lines] };
  }

  return { status: entries === 0 ? 'readable, no rows' : 'readable', entries, details: lines };
}
