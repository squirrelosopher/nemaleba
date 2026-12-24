import { readFile } from 'node:fs/promises';

const REGISTRY_PATH = 'static/data/registry.json';

/** When outages were last collected, read off the dataset the last run committed. */
export async function lastCollection(path = REGISTRY_PATH): Promise<Date | null> {
  try {
    const { generatedAt } = JSON.parse(await readFile(path, 'utf-8')) as { generatedAt: string };
    const moment = new Date(generatedAt);

    return Number.isNaN(moment.getTime()) ? null : moment;
  } catch {
    return null;
  }
}
