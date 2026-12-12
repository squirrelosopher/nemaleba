import { describe, expect, it } from 'vitest';
import {
  Delivery,
  DeliveryLedger,
  endpointKey,
  failureOf,
  settles
} from './deliveryLedger';

const ALICE = endpointKey('https://fcm.googleapis.com/fcm/send/alice');
const BOB = endpointKey('https://updates.push.services.mozilla.com/wpush/v2/bob');
const TODAY = '2026-12-12';
const YESTERDAY = '2026-12-11';
const TWO_DAYS_AGO = '2026-12-10';

describe('endpointKey', () => {
  it('is short, stable and does not contain the endpoint', () => {
    const endpoint = 'https://fcm.googleapis.com/fcm/send/alice';

    expect(endpointKey(endpoint)).toBe(endpointKey(endpoint));
    expect(endpointKey(endpoint)).toMatch(/^[0-9a-f]{16}$/);
    expect(ALICE).not.toBe(BOB);
  });
});

describe('DeliveryLedger', () => {
  it('owes an outage to a reader whose push failed while another reader got it', () => {
    const ledger = DeliveryLedger.empty();

    ledger.record('o1', TODAY, ALICE);

    expect(ledger.wasDelivered('o1', ALICE)).toBe(true);
    expect(ledger.wasDelivered('o1', BOB)).toBe(false);
    expect(ledger.wasDelivered('o2', ALICE)).toBe(false);
  });

  it('reads the old list of ids as delivered to everyone, so nothing repeats', () => {
    const ledger = DeliveryLedger.parse(['o1', 'o2']);

    expect(ledger.wasDelivered('o1', ALICE)).toBe(true);
    expect(ledger.wasDelivered('o2', BOB)).toBe(true);
    expect(ledger.wasDelivered('o3', BOB)).toBe(false);
  });

  it('reads anything it cannot make sense of as empty', () => {
    expect(DeliveryLedger.parse(null).size).toBe(0);
    expect(DeliveryLedger.parse({ outages: 'nope' }).size).toBe(0);
    expect(DeliveryLedger.parse({ outages: { o1: 'nope' } }).size).toBe(0);
  });

  it('survives its own serialisation', () => {
    const ledger = DeliveryLedger.empty();

    ledger.record('o1', TODAY, ALICE);
    ledger.record('o1', TODAY, BOB);

    const read = DeliveryLedger.parse(JSON.parse(JSON.stringify(ledger)));

    expect(read.wasDelivered('o1', ALICE)).toBe(true);
    expect(read.wasDelivered('o1', BOB)).toBe(true);
    expect(read.toJSON()).toEqual(ledger.toJSON());
  });

  it('merges as a union per outage and reader', () => {
    const committed = DeliveryLedger.empty();
    const local = DeliveryLedger.empty();

    committed.record('o1', TODAY, ALICE);
    local.record('o1', TODAY, BOB);
    local.record('o2', TODAY, ALICE);

    const merged = committed.merge(local);

    expect(merged.wasDelivered('o1', ALICE)).toBe(true);
    expect(merged.wasDelivered('o1', BOB)).toBe(true);
    expect(merged.wasDelivered('o2', ALICE)).toBe(true);
    expect(merged.wasDelivered('o2', BOB)).toBe(false);
    expect(merged.toJSON()).toEqual(local.merge(committed).toJSON());
  });

  it('merges an old list with a new ledger without losing either', () => {
    const local = DeliveryLedger.empty();

    local.record('o2', TODAY, ALICE);

    const merged = DeliveryLedger.parse(['o1']).merge(local);

    expect(merged.wasDelivered('o1', BOB)).toBe(true);
    expect(merged.wasDelivered('o2', ALICE)).toBe(true);
    expect(merged.wasDelivered('o2', BOB)).toBe(false);
  });

  it('prunes outages before the cutoff and keeps the rest', () => {
    const ledger = DeliveryLedger.empty();

    ledger.record('old', TWO_DAYS_AGO, ALICE);
    ledger.record('recent', YESTERDAY, ALICE);
    ledger.record('today', TODAY, ALICE);

    const pruned = ledger.prune(YESTERDAY);

    expect(pruned.wasDelivered('old', ALICE)).toBe(false);
    expect(pruned.wasDelivered('recent', ALICE)).toBe(true);
    expect(pruned.wasDelivered('today', ALICE)).toBe(true);
  });

  it('keeps carried-over entries through a merge, and drops them only when told', () => {
    const ledger = DeliveryLedger.parse(['seen', 'unseen']);

    ledger.date('seen', TODAY);

    expect(ledger.prune(YESTERDAY).size).toBe(2);

    const settled = ledger.prune(YESTERDAY, { undated: true });

    expect(settled.wasDelivered('seen', ALICE)).toBe(true);
    expect(settled.wasDelivered('unseen', ALICE)).toBe(false);
  });

  it('does not let a later date overwrite the one recorded', () => {
    const ledger = DeliveryLedger.empty();

    ledger.record('o1', TODAY, ALICE);
    ledger.date('o1', TWO_DAYS_AGO);

    expect(ledger.prune(YESTERDAY).wasDelivered('o1', ALICE)).toBe(true);
  });
});

describe('failureOf', () => {
  it('drops subscriptions the push service no longer knows', () => {
    expect(failureOf(404)).toBe(Delivery.Gone);
    expect(failureOf(410)).toBe(Delivery.Gone);
  });

  it('retries what a later run can get through', () => {
    expect(failureOf(undefined)).toBe(Delivery.Retry);
    expect(failureOf(408)).toBe(Delivery.Retry);
    expect(failureOf(429)).toBe(Delivery.Retry);
    expect(failureOf(500)).toBe(Delivery.Retry);
    expect(failureOf(503)).toBe(Delivery.Retry);
  });

  it('gives up on what would be refused again', () => {
    expect(failureOf(400)).toBe(Delivery.Rejected);
    expect(failureOf(403)).toBe(Delivery.Rejected);
    expect(failureOf(413)).toBe(Delivery.Rejected);
  });
});

describe('settles', () => {
  it('closes an outage for a reader only when sending it again would not help', () => {
    expect(settles(Delivery.Sent)).toBe(true);
    expect(settles(Delivery.Rejected)).toBe(true);
    expect(settles(Delivery.Retry)).toBe(false);
    expect(settles(Delivery.Gone)).toBe(false);
  });
});
