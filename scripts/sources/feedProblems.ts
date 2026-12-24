import { Fault } from '../registry/sourceHealth';

// Worst first: what a person has to look at comes before what mends itself.
const SEVERITY: Fault[] = [Fault.Parser, Fault.Frozen, Fault.Silent, Fault.Unreachable];

/**
 * What went wrong with the separate feeds of one source during a run. A source that reads
 * several pages keeps the good ones and says here which of the others failed, and how: a
 * page that changed shape is not a host that will be back within the hour, and reported as
 * one it would wait a day before anybody heard of it.
 */
export class FeedProblems {
  private found: Array<{ fault: Fault; reason: string }> = [];

  start(): void {
    this.found = [];
  }

  note(fault: Fault, reason: string): void {
    this.found.push({ fault, reason });
  }

  reasons(): string[] {
    return this.found.map(({ reason }) => reason);
  }

  worst(): Fault | null {
    return SEVERITY.find((fault) => this.found.some((problem) => problem.fault === fault)) ?? null;
  }
}
