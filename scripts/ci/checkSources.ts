import { appendFile } from 'node:fs/promises';
import { readSourceHealth } from '../registry/sourceHealth';
import { checkSource } from '../sources/checkSource';
import { SOURCES } from '../sources/outageSources';

const previous = await readSourceHealth();
const results = await Promise.all(SOURCES.map(async (source) => ({
  source,
  ...await checkSource(source, previous)
})));

const summary = [
  '## Live source checks',
  '',
  '| Source | Result | Parsed rows | Previous complete read |',
  '| --- | --- | ---: | --- |'
];

let failed = 0;
for (const { source, status, entries, details } of results) {
  const before = previous[source.id];
  const lastRead = before?.lastReadAt ?? before?.lastComplete ?? 'unknown';
  const count = entries ?? '—';
  summary.push(`| ${source.label} (${source.id}) | ${status} | ${count} | ${lastRead} |`);
  console.log(`${source.id}: ${status} (${count} rows; previous complete read: ${lastRead})`);
  for (const detail of details) {
    console.log(`  ${source.id}: ${detail.trim().replace(/\s+/g, ' ')}`);
  }
  if (status !== 'readable' && status !== 'readable, no rows') {
    failed += 1;
  }
}

const totals = `${results.length - failed}/${results.length} sources passed.`;
console.log(totals);

if (process.env.GITHUB_STEP_SUMMARY) {
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `${[...summary, '', totals].join('\n')}\n`);
}

process.exitCode = failed === 0 ? 0 : 1;
