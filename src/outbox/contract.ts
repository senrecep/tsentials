import type { ContractTestApi } from '../idempotency/contract.js';
import type { NewOutboxMessage, OutboxMessage, OutboxStore } from './types.js';

export type { ContractTestApi } from '../idempotency/contract.js';

/** Options of {@link describeOutboxStoreContract}. */
export interface OutboxStoreContractOptions {
  /** Parallel `claim` calls of the concurrency scenario. Default: 10. */
  readonly parallelism?: number | undefined;
}

class ContractAssertionError extends Error {
  override readonly name = 'ContractAssertionError';
}

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new ContractAssertionError(message);
}

async function checkRejects(promise: () => Promise<unknown>, step: string): Promise<void> {
  let rejected = false;
  try {
    await promise();
  } catch {
    rejected = true;
  }
  check(rejected, `${step}: expected the call to reject`);
}

const T0 = Date.parse('2026-01-01T00:00:00Z');
const at = (ms: number): Date => new Date(T0 + ms);
const LEASE = 60_000;

function ids(messages: readonly OutboxMessage[]): string {
  return messages.map((m) => m.id).join(',');
}

interface Scenario {
  readonly store: OutboxStore;
  /** A message id unique to this scenario run. */
  readonly id: (suffix: string) => string;
  readonly message: (
    suffix: string,
    occurredAt?: number,
    nextAttemptAt?: number,
  ) => NewOutboxMessage;
  /** Claims at `now` with a lease of 60 s. */
  readonly claim: (token: string, now?: number, batchSize?: number) => Promise<OutboxMessage[]>;
}

/**
 * Registers the scenarios every {@link OutboxStore} must pass: add and claim with ordering by
 * `occurredAt` then `id`, batch size, due time, leases and take over, attempt counting, token
 * fencing of complete, retry, dead letter and release, retry clearing the claim, content kept as
 * is, duplicate ids, disjoint parallel claims and aborted calls. Runner-agnostic: pass your runner's `describe`
 * and `it`.
 *
 * ```ts no-run
 * import { describe, it } from 'vitest';
 * describeOutboxStoreContract('MyStore', () => new MyStore(), { describe, it });
 * ```
 *
 * The factory runs once per scenario. A store shared across scenarios must start empty each
 * time (the scenarios use unique ids but claim everything that is due).
 */
export function describeOutboxStoreContract(
  name: string,
  factory: () => OutboxStore | Promise<OutboxStore>,
  api: ContractTestApi,
  options: OutboxStoreContractOptions = {},
): void {
  const parallelism = options.parallelism ?? 10;
  let counter = 0;

  const scenario = (title: string, body: (ctx: Scenario) => Promise<void>) =>
    api.it(title, async () => {
      const store = await factory();
      counter += 1;
      const run = `${Date.now().toString(36)}-${counter}`;
      const id = (suffix: string) => `${run}-${suffix}`;
      await body({
        store,
        id,
        message: (suffix, occurredAt = 0, nextAttemptAt = 0) => ({
          id: id(suffix),
          type: 'Test',
          content: `{"n":"${suffix}"}`,
          occurredAt: at(occurredAt),
          nextAttemptAt: at(nextAttemptAt),
        }),
        claim: (token, now = 0, batchSize = 100) =>
          store.claim({ token, batchSize, now: at(now), leaseUntil: at(now + LEASE) }),
      });
    });

  api.describe(`${name} (outbox store contract)`, () => {
    scenario('claims added messages with the token, lease and first attempt', async (ctx) => {
      const { store, message, claim, id } = ctx;
      await store.add([message('a')]);
      const [claimed, ...rest] = await claim('t1');
      check(claimed !== undefined && rest.length === 0, 'expected one claimed message');
      check(claimed.id === id('a') && claimed.type === 'Test', 'claim returned another message');
      check(claimed.content === `{"n":"a"}`, 'claim changed the content');
      check(claimed.occurredAt.getTime() === at(0).getTime(), 'claim changed occurredAt');
      check(claimed.attempts === 1, `expected attempts 1, got ${claimed.attempts}`);
      check(claimed.claimToken === 't1', 'claim did not set the token');
      check(claimed.leaseUntil?.getTime() === at(LEASE).getTime(), 'claim did not set leaseUntil');
    });

    scenario('orders by occurredAt, then id', async ({ store, message, claim, id }) => {
      await store.add([message('c', 5), message('b', 10), message('a', 10)]);
      const claimed = await claim('t1');
      check(ids(claimed) === [id('c'), id('a'), id('b')].join(','), `wrong order: ${ids(claimed)}`);
    });

    scenario('claims at most batchSize messages', async ({ store, message, claim, id }) => {
      await store.add([message('a', 1), message('b', 2), message('c', 3)]);
      check(ids(await claim('t1', 0, 2)) === [id('a'), id('b')].join(','), 'first batch');
      check(ids(await claim('t2', 0, 2)) === id('c'), 'second batch');
    });

    scenario('skips messages that are not due yet', async ({ store, message, claim, id }) => {
      await store.add([message('later', 0, 1_000)]);
      check((await claim('t1', 999)).length === 0, 'claimed a message before nextAttemptAt');
      check(ids(await claim('t2', 1_000)) === id('later'), 'did not claim a due message');
    });

    scenario('keeps a leased message until the lease ends', async ({ store, message, claim }) => {
      await store.add([message('a')]);
      await claim('t1');
      check((await claim('t2', LEASE - 1)).length === 0, 'claimed a message under a lease');
      const [again] = await claim('t3', LEASE);
      check(again?.claimToken === 't3', 'did not take over an ended lease');
      check(again.attempts === 2, `expected attempts 2, got ${again.attempts}`);
    });

    scenario('fences the old token after a take over', async ({ store, message, claim, id }) => {
      await store.add([message('a')]);
      await claim('t1');
      await claim('t2', LEASE);
      check(!(await store.complete(id('a'), 't1', at(LEASE))), 'stale complete returned true');
      check(!(await store.retry(id('a'), 't1', at(LEASE), 'x')), 'stale retry returned true');
      check(!(await store.deadLetter(id('a'), 't1', at(LEASE), 'x')), 'stale dead letter');
      check((await store.release([id('a')], 't1')) === 0, 'stale release released');
      check(await store.complete(id('a'), 't2', at(LEASE)), 'complete with the new token');
    });

    scenario('never claims a completed message again', async ({ store, message, claim, id }) => {
      await store.add([message('a')]);
      await claim('t1');
      check(await store.complete(id('a'), 't1', at(1)), 'complete returned false');
      check(!(await store.complete(id('a'), 't1', at(2))), 'second complete returned true');
      check((await claim('t2', LEASE * 2)).length === 0, 'claimed a completed message');
    });

    scenario('refuses calls with another token', async ({ store, message, claim, id }) => {
      await store.add([message('a')]);
      await claim('t1');
      check(!(await store.complete(id('a'), 'other', at(1))), 'complete with another token');
      check(!(await store.retry(id('a'), 'other', at(1), 'x')), 'retry with another token');
      check(!(await store.deadLetter(id('a'), 'other', at(1), 'x')), 'dead letter, other token');
      check((await store.release([id('a')], 'other')) === 0, 'release with another token');
      check(!(await store.complete(id('missing'), 't1', at(1))), 'complete of an unknown id');
    });

    scenario('retry stores the error and the next attempt time', async (ctx) => {
      const { store, message, claim, id } = ctx;
      await store.add([message('a')]);
      await claim('t1');
      check(await store.retry(id('a'), 't1', at(5_000), 'boom ü'), 'retry returned false');
      check((await claim('t2', 4_999)).length === 0, 'claimed before the retry time');
      const [again] = await claim('t3', 5_000);
      check(again?.error === 'boom ü', 'retry did not store the error');
      check(again.attempts === 2, `expected attempts 2, got ${again.attempts}`);
    });

    scenario('retry clears the claim', async ({ store, message, claim, id }) => {
      await store.add([message('a')]);
      await claim('t1');
      check(await store.retry(id('a'), 't1', at(5_000), 'x'), 'retry returned false');
      check((await store.release([id('a')], 't1')) === 0, 'released a retried message');
      check(!(await store.complete(id('a'), 't1', at(1))), 'completed a retried message');
    });

    scenario('never claims a dead-lettered message again', async (ctx) => {
      const { store, message, claim, id } = ctx;
      await store.add([message('a')]);
      await claim('t1');
      check(await store.deadLetter(id('a'), 't1', at(1), 'gone'), 'dead letter returned false');
      check((await store.release([id('a')], 't1')) === 0, 'released a dead-lettered message');
      check((await claim('t2', LEASE * 2)).length === 0, 'claimed a dead-lettered message');
    });

    scenario('release frees held messages and takes the attempt back', async (ctx) => {
      const { store, message, claim, id } = ctx;
      await store.add([message('a', 1), message('b', 2), message('c', 3)]);
      await claim('t1');
      check(await store.complete(id('a'), 't1', at(1)), 'complete returned false');
      const released = await store.release([id('a'), id('b'), id('c'), id('missing')], 't1');
      check(released === 2, `expected 2 released, got ${released}`);
      const again = await claim('t2', 1);
      check(ids(again) === [id('b'), id('c')].join(','), `claim after release: ${ids(again)}`);
      check(
        again.every((m) => m.attempts === 1),
        'release did not take the attempt back',
      );
    });

    scenario('adds nothing for an empty list', async ({ store, claim }) => {
      await store.add([]);
      check((await claim('t1')).length === 0, 'claimed after an empty add');
    });

    scenario('rejects a duplicate id', async ({ store, message }) => {
      await store.add([message('a')]);
      await checkRejects(() => store.add([message('a')]), 'add of an existing id');
    });

    scenario('gives parallel claims disjoint messages', async ({ store, message }) => {
      const count = parallelism * 3;
      await store.add(Array.from({ length: count }, (_, i) => message(`m${i}`, i)));
      const batches = await Promise.all(
        Array.from({ length: parallelism }, (_, i) =>
          store.claim({ token: `p${i}`, batchSize: 3, now: at(count), leaseUntil: at(LEASE) }),
        ),
      );
      const all = batches.flat().map((m) => m.id);
      check(new Set(all).size === all.length, 'two claims returned the same message');
      check(all.length === count, `expected ${count} claimed, got ${all.length}`);
    });

    scenario('rejects aborted calls', async ({ store, message, claim, id }) => {
      const controller = new AbortController();
      controller.abort();
      const { signal } = controller;
      await checkRejects(() => store.add([message('a')], { signal }), 'aborted add');
      await store.add([message('b')]);
      await checkRejects(
        () => store.claim({ token: 't', batchSize: 1, now: at(0), leaseUntil: at(1) }, signal),
        'aborted claim',
      );
      await claim('t1');
      await checkRejects(() => store.complete(id('b'), 't1', at(1), signal), 'aborted complete');
      await checkRejects(() => store.retry(id('b'), 't1', at(1), 'x', signal), 'aborted retry');
      await checkRejects(
        () => store.deadLetter(id('b'), 't1', at(1), 'x', signal),
        'aborted dead letter',
      );
      await checkRejects(() => store.release([id('b')], 't1', signal), 'aborted release');
      check(await store.complete(id('b'), 't1', at(1)), 'complete after aborted calls');
    });
  });
}
