import { describe, expect, it } from 'vitest';
import { Fault, type SourceHealth } from '../registry/sourceHealth';
import {
  describeProblems,
  placeProblems,
  problemsIn,
  runProblems,
  scheduleProblems,
  sourceProblems,
  track,
  type Problem
} from './health';
import { slotsSince } from './schedule';

const LABELS = new Map([['bvk', 'БВК Београд']]);
const NOON = new Date('2026-12-24T12:00:00Z');

function broken(fault: Fault, unreadableSince: string): SourceHealth {
  return { bvk: { entries: 0, lastNonEmpty: null, unreadable: ['why'], fault, unreadableSince } };
}

function problem(key: string): Problem {
  return { key, title: key, detail: 'why', advice: 'what to do' };
}

describe('collection slots', () => {
  it.each([
    ['nothing between two slots', '2026-12-24T10:11:00Z', '2026-12-24T12:09:00Z', 0],
    ['the slot that just struck', '2026-12-24T10:11:00Z', '2026-12-24T12:10:00Z', 1],
    ['nothing overnight', '2026-12-23T20:11:00Z', '2026-12-24T03:09:00Z', 0],
    ['a morning nobody collected', '2026-12-23T20:11:00Z', '2026-12-24T10:14:00Z', 8],
    ['every slot of a day in between', '2026-12-22T20:11:00Z', '2026-12-24T03:11:00Z', 14]
  ])('counts %s', (_, last, now, slots) => {
    expect(slotsSince(new Date(last), new Date(now))).toBe(slots);
  });
});

describe('what is worth telling the maintainer', () => {
  it('is patient with a host that does not answer, for a day', () => {
    const recent = broken(Fault.Unreachable, '2026-12-24T03:10:00Z');
    const lasting = broken(Fault.Unreachable, '2026-12-23T03:10:00Z');

    expect(sourceProblems(recent, LABELS, NOON)).toEqual([]);
    expect(sourceProblems(lasting, LABELS, NOON)).toMatchObject([
      { key: 'source:bvk', title: 'БВК Београд does not answer' }
    ]);
  });

  it.each([Fault.Frozen, Fault.Parser, Fault.Silent])('does not wait with a %s source', (fault) => {
    expect(sourceProblems(broken(fault, NOON.toISOString()), LABELS, NOON)).toHaveLength(1);
  });

  it('forgives a late slot and not a morning of them', () => {
    expect(scheduleProblems(3)).toEqual([]);
    expect(scheduleProblems(4)).toHaveLength(1);
  });

  it('names the jobs of a run that failed', () => {
    expect(runProblems([], 'url')).toEqual([]);
    expect(runProblems(['build'], 'https://run')).toMatchObject([
      { key: 'run', detail: 'build failed in https://run' }
    ]);
  });

  it('reports an unknown place only while it is arriving', () => {
    const place = {
      branch: 'Београд',
      municipality: 'Непознатац',
      firstSeen: '2026-12-23',
      lastSeen: '2026-12-24',
      sourceUrl: 'https://example.rs'
    };
    const places = { x: place } as unknown as Parameters<typeof placeProblems>[0];

    expect(placeProblems(places, '2026-12-24')).toHaveLength(1);
    expect(placeProblems(places, '2026-12-25')).toEqual([]);
  });
});

describe('one mail per problem', () => {
  it('announces a problem once, however many runs meet it', () => {
    const first = track([], [problem('a')], NOON);
    const second = track(first.open, [problem('a')], new Date('2026-12-24T14:00:00Z'));

    expect(first.fresh.map(({ key }) => key)).toEqual(['a']);
    expect(second.fresh).toEqual([]);
    expect(second.open).toMatchObject([{ key: 'a', since: NOON.toISOString() }]);
  });

  it('does not announce again a problem that went away for an hour', () => {
    const { open } = track([], [problem('a')], NOON);
    const away = track(open, [], new Date('2026-12-24T14:00:00Z'));
    const back = track(away.open, [problem('a')], new Date('2026-12-24T16:00:00Z'));

    expect(away.open).toHaveLength(1);
    expect(back.fresh).toEqual([]);
  });

  it('lets go of it a day after it was last seen', () => {
    const { open } = track([], [problem('a')], NOON);

    expect(track(open, [], new Date('2026-12-25T12:00:01Z')).open).toEqual([]);
  });

  it('reads its own list back out of the issue, whatever the text holds', () => {
    const { open } = track([], [{ ...problem('a'), detail: 'x | y --> z\nnew line' }], NOON);
    const body = describeProblems(open, 'owner');

    expect(problemsIn(body)).toEqual(open);
    expect(problemsIn('an issue somebody rewrote by hand')).toEqual([]);
  });
});
