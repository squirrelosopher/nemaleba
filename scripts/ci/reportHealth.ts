import { readSourceHealth } from '../registry/sourceHealth';
import { readUnknownPlaces } from '../registry/unknownPlaces';
import { SOURCES } from '../sources/outageSources';
import { isoDate } from '../time/serbianDate';
import {
  deliveryProblems,
  describeProblems,
  placeProblems,
  problemsIn,
  scheduleProblems,
  sourceProblems,
  track,
  type TrackedProblem
} from './health';

// One issue that says what is wrong, instead of a red run for every hour it stays wrong.
// A red run mails the maintainer every time; twenty-two in ten days, all for the same
// expired token, taught them to stop reading. GitHub mails once when the issue opens and
// once for each comment, and a comment is written only for something new.
//
// A run that failed is not reported here. GitHub mails about it by itself, and on 24 December
// one failed build arrived twice, a minute apart.
const LABEL = 'data-health';
const API = 'https://api.github.com';

interface Issue {
  number: number;
  body: string | null;
}

const { GITHUB_TOKEN, GITHUB_REPOSITORY, MISSED_SLOTS, DELIVERY } = process.env;

async function github<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}/repos/${GITHUB_REPOSITORY}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  }

  return (await response.json()) as T;
}

// Asked for by name when the issue is looked up, so it has to exist before the first one.
async function ensureLabel(): Promise<void> {
  try {
    await github('POST', '/labels', {
      name: LABEL,
      color: 'd97706',
      description: 'Kept by scripts/ci/reportHealth.ts'
    });
  } catch (failure) {
    if (!String(failure).includes('already_exists')) {
      throw failure;
    }
  }
}

function titleFor(open: TrackedProblem[]): string {
  return open.length === 1 ? open[0].title : `${open.length} problems with the outage data`;
}

async function run(): Promise<void> {
  const now = new Date();
  const labels = new Map(SOURCES.map(({ id, label }) => [id, label]));
  const found = [
    ...scheduleProblems(Number(MISSED_SLOTS ?? 0)),
    ...deliveryProblems(DELIVERY ?? ''),
    ...sourceProblems(await readSourceHealth(), labels, now),
    ...placeProblems(await readUnknownPlaces(), isoDate(0))
  ];

  found.forEach(({ title, detail }) => console.log(`${title}: ${detail}`));

  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY) {
    console.log(`${found.length} problem(s); no repository to report them to`);
    return;
  }

  const [existing] = await github<Issue[]>('GET', `/issues?state=open&labels=${LABEL}&per_page=1`);
  const { open, fresh } = track(problemsIn(existing?.body ?? ''), found, now);
  const [owner] = GITHUB_REPOSITORY.split('/');
  const content = { title: titleFor(open), body: describeProblems(open, owner) };

  if (!existing) {
    if (open.length > 0) {
      await ensureLabel();
      const { number } = await github<Issue>('POST', '/issues', { ...content, labels: [LABEL] });
      console.log(`opened issue ${number}`);
    }

    return;
  }

  if (open.length === 0) {
    await github('PATCH', `/issues/${existing.number}`, { state: 'closed', state_reason: 'completed' });
    console.log(`closed issue ${existing.number}: nothing left to look at`);
    return;
  }

  await github('PATCH', `/issues/${existing.number}`, content);

  if (fresh.length > 0) {
    const list = fresh.map(({ title, detail, advice }) => `- **${title}** — ${detail}. ${advice}`);
    await github('POST', `/issues/${existing.number}/comments`, { body: list.join('\n') });
  }

  console.log(`issue ${existing.number}: ${open.length} open, ${fresh.length} new`);
}

await run();
