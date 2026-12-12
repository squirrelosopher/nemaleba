import { readFileSync } from 'node:fs';
import {
  DeliveryLedger,
  LEDGER_PATH,
  RETAINED_DAYS_AFTER_OUTAGE
} from '../notify/deliveryLedger';
import { isoDate } from '../time/serbianDate';

function read(path: string): DeliveryLedger {
  try {
    return DeliveryLedger.parse(JSON.parse(readFileSync(path, 'utf-8')));
  } catch {
    return DeliveryLedger.empty();
  }
}

const [committed] = process.argv.slice(2);

if (!committed) {
  throw new Error('usage: mergeLedger <committed-ledger.json>');
}

// A union per outage and reader, so neither side forgets someone the other told. Entries
// carried over from the old ledger keep no date and survive here; only `notify`, which
// reads every dataset, knows when they are past.
const merged = read(committed)
  .merge(read(LEDGER_PATH))
  .prune(isoDate(-RETAINED_DAYS_AFTER_OUTAGE));

await merged.write();

console.log(`ledger holds ${merged.size} announced outages`);
