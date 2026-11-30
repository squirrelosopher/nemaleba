import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const importer = fileURLToPath(new URL('./importRgz.ts', import.meta.url));
const tsx = createRequire(importer).resolve('tsx');
const header = [
  'streetid', 'ulica_maticni_broj', 'ulica_ime', 'ulica_ime_lat', 'tip', 'tip_lat',
  'created', 'modificationdate', 'retired', 'naselje_maticni_broj', 'naselje_ime',
  'naselje_ime_lat', 'opstina_maticni_broj', 'opstina_ime', 'opstina_ime_lat', 'wkt'
].join(',');
const street = '1,1,ПРВА,PRVA,УЛИЦА,ULICA,,,,12,НИШ,NIS,34,НИШ,NIS,"LINESTRING(0 0, 1 1)"';

it.each([
  ['wrong columns', `other\n${street}`, 'Unexpected columns in the RGZ CSV header'],
  ['missing rows', header, 'Incomplete RGZ export: 0 municipalities'],
  ['partial export', `${header}\n${street}`, 'Incomplete RGZ export: 1 streets, previously 2']
])('preserves all committed files on %s', async (_, csv, message) => {
  const scratch = await mkdtemp(join(tmpdir(), 'rgz-test-'));
  const data = join(scratch, 'data/rgz');
  const previous = {
    'municipalities.json': '[{"id":"34"}]\n',
    'settlements.json': '[{"id":"12"}]\n',
    'streets.json': '[{"id":"1"},{"id":"2"}]\n'
  };

  try {
    await mkdir(data, { recursive: true });
    for (const [file, contents] of Object.entries(previous)) {
      await writeFile(join(data, file), contents);
    }
    await writeFile(join(scratch, 'ulica.csv'), `${csv}\n`);

    const result = spawnSync(process.execPath, ['--import', tsx, importer, 'ulica.csv'], {
      cwd: scratch,
      encoding: 'utf8',
      timeout: 5000
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(message);
    for (const [file, contents] of Object.entries(previous)) {
      expect(await readFile(join(data, file), 'utf8')).toBe(contents);
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});
