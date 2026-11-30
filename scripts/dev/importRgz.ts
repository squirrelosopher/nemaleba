import { execFileSync, spawnSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { toLatin } from '../../src/lib/text/serbianScript';

// The Address Register is the state's own list of municipalities, settlements and streets,
// which is what the seed lists have been standing in for. Importing it separates two
// things that used to be one: what places exist, which nobody has to guess at any more,
// and how a source spells them, which stays a parsing problem.
//
//   npm run rgz                 fetches the register and imports it
//   npm run rgz -- ulica.csv    imports a copy already on disk
//
// GitHub Actions refreshes the committed copy once a month.
const OUTPUT_DIRECTORY = 'data/rgz';

// The streets codebook carries settlement and municipality columns, so one download
// answers all three files.
const DOWNLOAD_URL =
  'https://download.geosrbija.rs/download-api/opendata-proxy/export' +
  '?category=ar&layer=ulica_ar&geometry=true&fileName=ulica_csv&format=csv';
const MAX_MIRROR_AGE_DAYS = 21;

// 205 MB of the download is the WKT geometry of every street, thrown away on the way
// through: the site draws no map, and what is kept is a tenth of the size.
const enum Column {
  StreetId = 0,
  StreetName = 2,
  StreetType = 4,
  Retired = 8,
  SettlementId = 9,
  SettlementName = 10,
  MunicipalityId = 12,
  MunicipalityName = 13
}

const REQUIRED_COLUMNS = {
  [Column.StreetId]: 'streetid',
  [Column.StreetName]: 'ulica_ime',
  [Column.StreetType]: 'tip',
  [Column.Retired]: 'retired',
  [Column.SettlementId]: 'naselje_maticni_broj',
  [Column.SettlementName]: 'naselje_ime',
  [Column.MunicipalityId]: 'opstina_maticni_broj',
  [Column.MunicipalityName]: 'opstina_ime'
};

interface Place {
  id: string;
  nameCyrillic: string;
  nameLatin: string;
}

interface Settlement extends Place {
  municipalityId: string;
}

interface Street extends Place {
  type: string;
  settlementId: string;
}

// The register quotes any field that could contain a comma, and the geometry always does.
// A split on commas would tear every row apart at the first coordinate.
function fields(line: string): string[] {
  const out: string[] = [];
  let value = '';
  let quoted = false;

  for (const character of line) {
    if (character === '"') {
      quoted = !quoted;
      continue;
    }

    if (character === ',' && !quoted) {
      out.push(value);
      value = '';
      continue;
    }

    value += character;
  }

  out.push(value);

  return out;
}

// Register names are upper case throughout. Title case is what a reader expects and what
// every other name in this project is written in.
function titleCase(name: string): string {
  return name
    .toLocaleLowerCase('sr')
    .replace(/(^|[\s\-–(])(\p{Ll})/gu, (_, lead: string, letter: string) =>
      `${lead}${letter.toLocaleUpperCase('sr')}`
    );
}

function place(id: string, upperCaseName: string): Place {
  // A few names arrive padded, which slugs away to nothing visible and then sorts first
  // as an exact match.
  const nameCyrillic = titleCase(upperCaseName).trim();

  return { id, nameCyrillic, nameLatin: toLatin(nameCyrillic) };
}

async function download(into: string): Promise<string> {
  const archive = join(into, 'ulica.zip');
  const csv = join(into, 'ulica.csv');
  const mirror = process.env.RGZ_ARCHIVE_URL;
  const url = new URL(mirror || DOWNLOAD_URL);

  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('The RGZ archive URL must use HTTPS without embedded credentials');
  }

  console.log(`Fetching the RGZ register from ${url.hostname}`);
  const transfer = spawnSync('curl', [
    '--disable', '--fail', '--location', '--silent', '--show-error', '--globoff',
    '--proto', '=https', '--proto-redir', '=https',
    '--connect-timeout', '15', '--max-time', '100', '--retry', '2', '--retry-max-time', '150',
    '--write-out', 'RGZ download: HTTP %{http_code}, TCP %{time_connect}s, TLS %{time_appconnect}s, %{size_download} bytes\n',
    '--output', archive, '--url', url.href
  ], { stdio: 'inherit' });
  if (transfer.status !== 0) {
    const reason = (transfer.error as NodeJS.ErrnoException | undefined)?.code ?? transfer.status ?? transfer.signal;
    throw new Error(`RGZ download from ${url.hostname} failed (curl ${reason})`);
  }

  execFileSync('unzip', ['-q', archive, 'ulica.csv', '-d', into]);

  if (mirror) {
    const { mtime } = await stat(csv);
    console.log(`Mirrored RGZ export timestamp: ${mtime.toISOString()}`);
    if (Date.now() - mtime.getTime() > MAX_MIRROR_AGE_DAYS * 86_400_000) {
      throw new Error(`Mirrored RGZ export is older than ${MAX_MIRROR_AGE_DAYS} days`);
    }
  }

  return csv;
}

async function previousCount(file: string): Promise<number> {
  try {
    return JSON.parse(await readFile(file, 'utf-8')).length;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
}

async function read(source: string): Promise<void> {
  const municipalities = new Map<string, Place>();
  const settlements = new Map<string, Settlement>();
  const streets: Street[] = [];

  const lines = createInterface({
    input: createReadStream(source, 'utf-8'),
    crlfDelay: Infinity
  });

  let lineNumber = 0;
  let columnCount = 0;
  let retired = 0;

  for await (const line of lines) {
    lineNumber += 1;

    if (lineNumber === 1) {
      const header = fields(line.replace(/^\uFEFF/, ''));
      if (Object.entries(REQUIRED_COLUMNS).some(([index, name]) => header[Number(index)] !== name)) {
        throw new Error('Unexpected columns in the RGZ CSV header');
      }
      columnCount = header.length;
      continue;
    }

    if (line.length === 0) {
      continue;
    }

    const row = fields(line);

    if (row.length !== columnCount) {
      throw new Error(`Unexpected number of columns on RGZ CSV line ${lineNumber}`);
    }

    // A retired street is one the register has withdrawn; it belongs to no address any
    // reader could give, so it is counted and dropped.
    if (row[Column.Retired].length > 0) {
      retired += 1;
      continue;
    }

    const municipalityId = row[Column.MunicipalityId];
    const settlementId = row[Column.SettlementId];

    if (!municipalities.has(municipalityId)) {
      municipalities.set(municipalityId, place(municipalityId, row[Column.MunicipalityName]));
    }

    if (!settlements.has(settlementId)) {
      settlements.set(settlementId, {
        ...place(settlementId, row[Column.SettlementName]),
        municipalityId
      });
    }

    streets.push({
      ...place(row[Column.StreetId], row[Column.StreetName]),
      type: titleCase(row[Column.StreetType]),
      settlementId
    });
  }

  const byName = (left: Place, right: Place) =>
    left.nameLatin.localeCompare(right.nameLatin, 'sr');

  // The same shape as the other two, one level deeper: a street belongs to a settlement
  // the way a settlement belongs to a municipality. Written without indentation because
  // it contains tens of thousands of rows.
  const datasets = [
    { name: 'municipalities', rows: [...municipalities.values()], indent: 2 },
    { name: 'settlements', rows: [...settlements.values()], indent: 2 },
    { name: 'streets', rows: streets }
  ];

  // Check all three outputs before writing any. A valid CSV can still be a partial export.
  for (const { name, rows } of datasets) {
    const previous = await previousCount(join(OUTPUT_DIRECTORY, `${name}.json`));
    if (rows.length === 0 || rows.length < previous * 0.9) {
      throw new Error(`Incomplete RGZ export: ${rows.length} ${name}, previously ${previous}`);
    }
  }

  await mkdir(OUTPUT_DIRECTORY, { recursive: true });
  for (const { name, rows, indent } of datasets) {
    await writeFile(
      join(OUTPUT_DIRECTORY, `${name}.json`),
      `${JSON.stringify(rows.sort(byName), null, indent)}\n`
    );
  }

  console.log(`municipalities ${municipalities.size}`);
  console.log(`settlements    ${settlements.size}`);
  console.log(`streets        ${streets.length} (${retired} retired, dropped)`);
}

async function run(): Promise<void> {
  const given = process.argv[2];

  if (given) {
    await read(given);
    return;
  }

  const scratch = await mkdtemp(join(tmpdir(), 'rgz-'));

  try {
    await read(await download(scratch));
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

await run();
