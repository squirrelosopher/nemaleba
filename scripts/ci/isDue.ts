import { appendFile } from 'node:fs/promises';
import { lastCollection } from './lastCollection';
import { slotsSince } from './schedule';

// GitHub drops most of the runs it is asked to schedule and starts the rest late, so
// clock.yml asks several times an hour and this decides whether there is anything to do:
// only when a slot has passed that nobody has collected for. While the Worker keeps the
// hours the answer is nearly always no.
//
// refresh.yml asks too, for the number of slots that were missed before it ran.
const RETRY_AFTER_MS = 50 * 60 * 1000;

// A run that started and failed left nothing on the branch, so by the dataset alone every
// tick would start another. One attempt an hour is what a broken run deserves.
async function lastAttempt(): Promise<Date | null> {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;

  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY) {
    return null;
  }

  const response = await fetch(
    `https://api.github.com/repos/${GITHUB_REPOSITORY}/actions/workflows/refresh.yml/runs?per_page=1`,
    { headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' } }
  );

  if (!response.ok) {
    throw new Error(`could not list the runs: ${response.status} ${await response.text()}`);
  }

  const { workflow_runs: runs } = (await response.json()) as {
    workflow_runs: Array<{ created_at: string }>;
  };

  return runs.length > 0 ? new Date(runs[0].created_at) : null;
}

const now = new Date();
const collected = await lastCollection();
const attempted = await lastAttempt();
const missed = collected ? slotsSince(collected, now) : 1;
const justTried = attempted !== null && now.getTime() - attempted.getTime() < RETRY_AFTER_MS;
const due = missed > 0 && !justTried;

console.log(
  `last collection ${collected?.toISOString() ?? 'never'}, ` +
    `last attempt ${attempted?.toISOString() ?? 'not asked'}, ` +
    `${missed} slot(s) missed — ${due ? 'due' : 'nothing to do'}`
);

if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, `due=${due}\nmissed=${missed}\n`);
}
