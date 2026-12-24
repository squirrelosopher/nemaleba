import { Fault, regressionOf, type SourceHealth } from '../registry/sourceHealth';
import { collectFrom } from './collectSource';
import type { OutageSource } from './OutageSource';

type Status = 'readable' | 'readable, no rows' | 'unreadable feed' | 'unexpected zero' | 'collection error';

interface SourceCheck {
  status: Status;
  entries: number | null;
  details: string[];
}

export async function checkSource(source: OutageSource, previous: SourceHealth): Promise<SourceCheck> {
  const { outages, unreadable, fault, lines } = await collectFrom(source);
  const entries = outages.length;

  if (fault === Fault.Parser && entries === 0) {
    return { status: 'collection error', entries: null, details: unreadable };
  }

  if (unreadable.length > 0) {
    return { status: 'unreadable feed', entries, details: unreadable };
  }

  const regression = regressionOf(previous[source.id], entries, source.silenceIsExpected);

  if (regression) {
    return { status: 'unexpected zero', entries, details: [`${source.id} ${regression}`, ...lines] };
  }

  return { status: entries === 0 ? 'readable, no rows' : 'readable', entries, details: lines };
}
