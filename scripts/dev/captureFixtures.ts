import { mkdir, writeFile } from 'node:fs/promises';
import { fetchText } from '../sources/httpClient';
import { CAPTURES, type Capture } from './sourceFixtures';

const DIRECTORY = 'data/fixtures';

async function capture({ name, url }: Capture): Promise<boolean> {
  try {
    const body = await fetchText(url);
    await writeFile(`${DIRECTORY}/${name}`, body, 'utf-8');
    console.log(`  ${name} (${body.length} bytes)`);

    return true;
  } catch (error) {
    console.error(`  ${name} FAILED: ${(error as Error).message}`);

    return false;
  }
}

async function run(): Promise<void> {
  await mkdir(DIRECTORY, { recursive: true });
  console.log(`capturing ${CAPTURES.length} fixtures into ${DIRECTORY}`);

  const results = await Promise.all(CAPTURES.map(capture));
  const failed = results.filter((ok) => !ok).length;

  if (failed > 0) {
    console.error(`\n${failed} could not be captured; the rest are written`);
    process.exit(1);
  }
}

await run();
