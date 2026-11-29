import type { RawOutage } from '../../src/lib/domain/outage';
import type { OutageSource } from './OutageSource';
import { SourceUnreachable } from './httpClient';
import { captured } from './sourceLog';

interface SourceRunResult {
  source: OutageSource;
  outages: RawOutage[];
  lines: string[];
  unreadable: string[];
  branches: string[] | null;
}

// Only transport failures become missing feeds. A parser error must still stop the publish.
export async function collectFrom(source: OutageSource): Promise<SourceRunResult> {
  try {
    const { result, lines } = await captured(() => source.collect());

    return {
      source,
      outages: result,
      lines,
      unreadable: source.unreadableFeeds?.() ?? [],
      branches: source.unreadableBranches?.() ?? null
    };
  } catch (error) {
    if (!(error instanceof SourceUnreachable)) {
      throw new Error(`${source.id}: ${(error as Error).message}`, { cause: error });
    }

    const reason = error.message;

    return {
      source,
      outages: [],
      lines: [`  unreadable: ${reason}`],
      unreadable: [reason],
      branches: null
    };
  }
}
