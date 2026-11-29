# Outbox guide

`tsentials/outbox` writes events to an outbox table in the same transaction as your business change, then publishes them from a background loop. Either both the change and its events are saved, or neither is. The module has no runtime dependencies: your database plugs in through the small `OutboxStore` interface.

- [How it works](#how-it-works)
- [Events and the registry](#events-and-the-registry)
- [Saving with the outbox](#saving-with-the-outbox)
- [Processing messages](#processing-messages)
- [Retries and dead letters](#retries-and-dead-letters)
- [Running the loop](#running-the-loop)
- [Cancellation](#cancellation)
- [Writing a store](#writing-a-store)

## How it works

1. Your objects record events (`OrderPlaced`, ...).
2. `saveWithOutbox` pulls the events, saves your change and adds one message per event, all in one transaction.
3. A processor claims due messages, oldest first, and passes each event to your handler (a message bus, a webhook, an email).
4. A success completes the message. A failure retries it later with backoff. After `maxAttempts` it is dead-lettered.

Delivery is at least once. A handler can run twice for one event (a crash after publishing, before completing), so handlers must be idempotent. Use `eventId` as the idempotency key downstream.

## Events and the registry

An outbox event has `eventId`, `type` and `occurredAt`. Add your own fields. `createOutboxEvent` sets a new monotonic UUIDv7 `eventId` and `occurredAt`. Events created in the same millisecond (`order.place(); order.ship();`) keep their creation order, because the ids increase.

The registry maps each `type` to a codec. The default codec writes JSON and reads `occurredAt` back as a `Date`.

```ts
import { createOutboxEvent, createOutboxEventRegistry, type OutboxEvent, toOutboxMessages } from 'tsentials/outbox';

type OrderPlaced = OutboxEvent<'OrderPlaced'> & { orderId: string; total: number };
type OrderShipped = OutboxEvent<'OrderShipped'> & { orderId: string };
type OrderEvent = OrderPlaced | OrderShipped;

const registry = createOutboxEventRegistry<OrderEvent>()
  .add('OrderPlaced')
  .add('OrderShipped', {
    stringify: (e) => JSON.stringify({ id: e.eventId, at: e.occurredAt, orderId: e.orderId }),
    parse: (content) => {
      const raw = JSON.parse(content) as { id: string; at: string; orderId: string };
      return { eventId: raw.id, type: 'OrderShipped', occurredAt: new Date(raw.at), orderId: raw.orderId };
    },
  });

const placed = createOutboxEvent('OrderPlaced', { orderId: 'o-1', total: 30 });
const [message] = toOutboxMessages([placed], registry);
console.log(message?.id === placed.eventId, message?.type); // true OrderPlaced
```

- `add` throws `TypeError` when the type is already registered.
- `toOutboxMessages` throws `TypeError` for an unregistered type. `saveWithOutbox` calls it before the transaction starts, so nothing is written.

## Saving with the outbox

An object that records events exposes `pullEvents()`, which returns the events and forgets them. `restoreEvents(events)` is optional: it puts the events back when the save does not commit.

`saveWithOutbox(sources, options)`:

1. Pulls the events of every source.
2. Runs your `transaction`. Inside it, calls `save(tx)`, then `store.add(messages, { tx })`.
3. Returns the result of `save`.

When `save` returns a failure, the transaction rolls back and the failure is returned. When anything throws, the transaction rolls back and the error is rethrown. In both cases the events go back to sources that have `restoreEvents`. A source without it loses them, so load the object again before you retry.

**The store must write in the `tx` it receives.** That is what makes the change and the messages atomic. `InMemoryOutboxStore` ignores `tx`; it is for tests.

```ts
import { createOutboxEvent, createOutboxEventRegistry, InMemoryOutboxStore, type OutboxEvent, saveWithOutbox } from 'tsentials/outbox';
import { Result } from 'tsentials/result';

type OrderPlaced = OutboxEvent<'OrderPlaced'> & { orderId: string };

class Order {
  private readonly events: OrderPlaced[] = [];
  constructor(readonly id: string) {}
  place() {
    this.events.push(createOutboxEvent('OrderPlaced', { orderId: this.id }));
  }
  pullEvents() {
    return this.events.splice(0);
  }
  restoreEvents(events: readonly OrderPlaced[]) {
    this.events.unshift(...events);
  }
}

const store = new InMemoryOutboxStore();
const registry = createOutboxEventRegistry<OrderPlaced>().add('OrderPlaced');
const saved: string[] = [];

const order = new Order('o-1');
order.place();
const result = await saveWithOutbox([order], {
  store,
  registry,
  transaction: (work) => work(undefined), // your database transaction here
  save: async () => {
    saved.push(order.id);
    return Result.success(order.id);
  },
});

console.log(result.ok, saved, store.messages().length); // true [ 'o-1' ] 1
```

With a SQL database, `transaction` opens a transaction, passes its client as `tx`, commits when `work` resolves and rolls back when it rejects. The example uses `node:sqlite` (built into Node 22.13 and later) with one shared connection, so it only works when saves run one after another: two saves at the same time would mix their statements across the `await`. With concurrent requests, take one connection per transaction from a pool (for example `pool.connect()` in `pg`), or run the saves through a mutex.

```ts no-run
import { DatabaseSync } from 'node:sqlite';
import type { NewOutboxMessage, OutboxStore } from 'tsentials/outbox';

const db = new DatabaseSync('app.db');

const transaction = async <R>(work: (tx: DatabaseSync) => Promise<R>): Promise<R> => {
  db.exec('BEGIN');
  try {
    const result = await work(db);
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
};

// The add part of a SQL store: it writes with the transaction it is given.
async function add(messages: readonly NewOutboxMessage[], options?: { tx?: DatabaseSync | undefined }) {
  const insert = (options?.tx ?? db).prepare(
    'INSERT INTO outbox (id, type, content, occurred_at, next_attempt_at, attempts) VALUES (?, ?, ?, ?, ?, 0)',
  );
  for (const m of messages) {
    insert.run(m.id, m.type, m.content, m.occurredAt.toISOString(), m.nextAttemptAt.toISOString());
  }
}

declare const sqlStore: OutboxStore<DatabaseSync>; // add above, plus claim, complete, retry, deadLetter, release
console.log(typeof transaction, typeof add, typeof sqlStore);
```

`transaction` must rethrow the rejection of `work` unchanged. A failed `save` rolls back through an internal error; a runner that wraps it in another error turns the failure result into that thrown error.

## Processing messages

`createOutboxProcessor` returns a processor with `processBatch({ signal })`. One batch:

1. Claims up to `batchSize` due messages for `leaseMs`, ordered by `occurredAt`, then `id`.
2. For each message, in order: reads the event with the registry and calls `handler(event, { message, signal })`.
3. Completes, retries or dead-letters the message.
4. Returns the number of messages claimed.

The handler returns `Result.ok()` for success. A failure, a throw, an unknown type or unreadable content is a failed attempt.

`leaseMs` must be longer than the slowest handler run. The lease is checked only before a message starts; a handler that runs past it lets another processor take the message over and publish it again.

Order holds for the first attempt only. A failed message is retried later, so it does not hold back the events after it, even for the same object.

```ts
import { Err } from 'tsentials/errors';
import { createOutboxEvent, createOutboxEventRegistry, createOutboxProcessor, InMemoryOutboxStore, type OutboxEvent, toOutboxMessages } from 'tsentials/outbox';
import { Result } from 'tsentials/result';

type OrderPlaced = OutboxEvent<'OrderPlaced'> & { orderId: string };

const store = new InMemoryOutboxStore();
const registry = createOutboxEventRegistry<OrderPlaced>().add('OrderPlaced');
await store.add(
  toOutboxMessages(
    [createOutboxEvent('OrderPlaced', { orderId: 'o-1' }), createOutboxEvent('OrderPlaced', { orderId: 'o-2' })],
    registry,
  ),
);

const published: string[] = [];
const processor = createOutboxProcessor({
  store,
  registry,
  handler: async (event) => {
    if (event.orderId === 'o-2') return Result.failure(Err.unexpected('Bus.Down', 'Broker down'));
    published.push(event.orderId);
    return Result.ok();
  },
});

console.log(await processor.processBatch()); // 2
console.log(published); // [ 'o-1' ]
const failed = store.messages().find((m) => m.error !== undefined);
console.log(failed?.error, failed?.attempts); // Bus.Down: Broker down 1
```

Options and defaults:

| Option | Default | Meaning |
|--------|---------|---------|
| `batchSize` | 50 | Messages per claim |
| `maxAttempts` | 10 | Attempts before a dead letter |
| `leaseMs` | 300 000 | How long a claim holds its messages |
| `retryBaseDelayMs` | 5 000 | Delay after the first failed attempt; doubles each attempt |
| `retryMaxDelayMs` | 600 000 | Largest retry delay |
| `jitter` | `true` | Scales each delay by a random factor in [0.75, 1.25) |
| `retryDelay` | | `(attempt) => ms`, replaces the backoff; NaN, negative or infinite falls back to it with a warning |
| `maxErrorLength` | 2 000 | The stored error text is cut to this length |
| `describeError` | error name | `(error) => text` stored and logged for a throw |
| `clock` | system clock | A `DateTimeProvider` |
| `logger` | | Same shape as the mediator logger; gets `warning` entries |

A wrong option throws `RangeError` when the processor is created.

## Retries and dead letters

- A failed attempt stores the error text (`code: description` per error, `; ` between them, or for a throw only the error name, so driver text with hosts or payload data is not stored; set `describeError` to keep more) and sets `nextAttemptAt` to now plus the delay.
- `outboxRetryBackoff(attempt, baseMs, maxMs, jitter)` is the default delay: `baseMs * 2^(attempt - 1)`, capped at `maxMs`.
- On attempt `maxAttempts`, a failure dead-letters the message. It is never claimed again. The logger gets `Outbox message dead-lettered`.
- `claim` counts the attempt. When a process crashes during the last attempt, the next claim sees more than `maxAttempts` attempts. The message is then dead-lettered with `OUTBOX_LAST_LEASE_ENDED` (`'The lease of the last attempt ended without a result.'`) and the handler does not run.
- When the lease ends before a message starts, the processor releases the rest of the batch. Released messages get their attempt back and can be claimed at once.
- Every store write is fenced by the claim token. When another processor took a message over after the lease ended, the write is refused and the logger gets `Outbox message lease lost`.
- An unknown type is retried, not dead-lettered at once: during a rolling deploy, an older process may see a type that a newer one wrote.

```ts
import { outboxRetryBackoff } from 'tsentials/outbox';

console.log([1, 2, 3, 4].map((attempt) => outboxRetryBackoff(attempt, 5_000, 600_000))); // [ 5000, 10000, 20000, 40000 ]
console.log(outboxRetryBackoff(20, 5_000, 600_000)); // 600000
```

## Running the loop

`runOutboxProcessor(processor, { pollingIntervalMs, signal, onBatchError })` runs batches until `signal` aborts. After a full batch it starts the next one at once; otherwise it waits `pollingIntervalMs` (default 5 000).

The promise only settles by rejecting: with `signal.reason` when you stop it, or with a batch error when there is no `onBatchError`. With `onBatchError`, the loop reports the error, waits one interval and goes on.

```ts
import { createOutboxProcessor, createOutboxEventRegistry, InMemoryOutboxStore, runOutboxProcessor } from 'tsentials/outbox';
import { isCallerAbort, Result } from 'tsentials/result';

const processor = createOutboxProcessor({
  store: new InMemoryOutboxStore(),
  registry: createOutboxEventRegistry(),
  handler: () => Result.ok(),
});

const controller = new AbortController();
const running = runOutboxProcessor(processor, {
  pollingIntervalMs: 1_000,
  signal: controller.signal,
  onBatchError: (error) => console.error('outbox batch failed', error),
}).catch((error: unknown) => {
  if (!isCallerAbort(error, controller.signal)) throw error;
});

// On shutdown:
controller.abort();
await running;
console.log('stopped');
```

Run one loop per process. Several processes can share one store: claims never return the same message twice.

## Cancellation

The caller's abort follows the library rule: `processBatch` rejects with `signal.reason`. It records nothing after the abort, even when the handler finished. The message in progress stays claimed until its lease ends, then another batch takes it. The messages not started yet are released with their attempt back, so a shutdown costs them nothing. The same happens when a store call throws during the batch. An abort-like error thrown by the handler while the caller's signal is not aborted is an ordinary failed attempt.

## Writing a store

`OutboxStore<Tx>` has six methods:

| Method | Does |
|--------|------|
| `add(messages, { tx, signal })` | Inserts new messages, in `tx` when given. A duplicate id rejects. |
| `claim({ token, batchSize, now, leaseUntil }, signal)` | Takes up to `batchSize` messages that are not processed, not dead-lettered, due (`nextAttemptAt <= now`) and not under an unexpired lease, ordered by `occurredAt` then `id`. Sets the token and `leaseUntil`, adds 1 to `attempts`. |
| `complete(id, token, now)` | Sets `processedAt`. |
| `retry(id, token, nextAttemptAt, error)` | Sets `nextAttemptAt` and `error`. |
| `deadLetter(id, token, now, error)` | Sets `deadLetteredAt` and `error`. |
| `release(ids, token)` | Frees unstarted messages and takes the attempt back. Returns the count. |

`complete`, `retry`, `deadLetter` and `release` act only on a message the token still holds, then clear the claim. They return `false` (or count 0) otherwise. Parallel claims must never return the same message: in SQL, use one `UPDATE ... RETURNING` over a `SELECT ... FOR UPDATE SKIP LOCKED` (PostgreSQL), or a single `UPDATE` statement (SQLite).

Check a store with the contract suite. It works with any runner that has `describe` and `it`:

```ts no-run
import { describe, it } from 'vitest';
import { describeOutboxStoreContract, type OutboxStore } from 'tsentials/outbox';

declare function createSqlOutboxStore(db: unknown): OutboxStore; // your store
declare function freshDatabase(): Promise<unknown>; // an empty database or schema

describeOutboxStoreContract('SqlOutboxStore', async () => createSqlOutboxStore(await freshDatabase()), { describe, it });
```

The factory runs once per scenario and must return an empty store each time.
