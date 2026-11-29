---
name: tsentials-outbox
description: Use when events must be saved in the same database transaction as a business change and published later (transactional outbox). saveWithOutbox() pulls events from objects and writes them with the save in one transaction; createOutboxProcessor() claims due messages with leases, publishes them in occurredAt order, retries with backoff and dead-letters after maxAttempts; runOutboxProcessor() is the polling loop. Covers OutboxEvent, createOutboxEvent, the event registry, the OutboxStore interface, InMemoryOutboxStore and describeOutboxStoreContract.
---

# tsentials/outbox

Saves events in the same transaction as a business change, then publishes them from a background loop. Import from `tsentials/outbox`; the root `tsentials` entry does not export it. No runtime dependencies: your database plugs in through `OutboxStore<Tx>`. Full guide: `docs/OUTBOX.md`.

## When to use

- A change must be followed by a message (bus, webhook, email), and you cannot lose the message or send it for a change that rolled back.
- You record domain events on objects and want them published reliably.

## Import

```ts no-run
import {
  createOutboxEvent, createOutboxEventRegistry, toOutboxMessages, saveWithOutbox,
  createOutboxProcessor, runOutboxProcessor, outboxRetryBackoff, OUTBOX_LAST_LEASE_ENDED,
  InMemoryOutboxStore, describeOutboxStoreContract, OutboxErrorCodes,
} from 'tsentials/outbox';
import type { OutboxEvent, OutboxEventSource, OutboxStore, OutboxMessage, NewOutboxMessage } from 'tsentials/outbox';
```

## Events and the registry

```ts
import { createOutboxEvent, createOutboxEventRegistry, type OutboxEvent } from 'tsentials/outbox';

type OrderPlaced = OutboxEvent<'OrderPlaced'> & { orderId: string };
type OrderShipped = OutboxEvent<'OrderShipped'> & { orderId: string };

const registry = createOutboxEventRegistry<OrderPlaced | OrderShipped>()
  .add('OrderPlaced') // default codec: JSON, occurredAt read back as a Date
  .add('OrderShipped');

const event = createOutboxEvent('OrderPlaced', { orderId: 'o-1' }); // eventId: UUIDv7, occurredAt: now
const parsed = registry.parse('OrderPlaced', registry.stringify(event));
console.log(parsed.ok && parsed.value.orderId); // o-1
console.log(registry.parse('Nope', '{}').ok); // false (Outbox.UnknownEventType)
```

- `add(type, { stringify, parse })` sets a custom codec. A duplicate type throws `TypeError`.
- `stringify` and `toOutboxMessages` throw `TypeError` for an unregistered type.

## Saving: `saveWithOutbox`

```ts
import { createOutboxEvent, createOutboxEventRegistry, InMemoryOutboxStore, type OutboxEvent, saveWithOutbox } from 'tsentials/outbox';
import { Err } from 'tsentials/errors';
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
    this.events.unshift(...events); // optional: gets the events back when the save does not commit
  }
}

const store = new InMemoryOutboxStore();
const registry = createOutboxEventRegistry<OrderPlaced>().add('OrderPlaced');
const order = new Order('o-1');
order.place();

const failed = await saveWithOutbox([order], {
  store,
  registry,
  transaction: (work) => work(undefined), // a real one: BEGIN, work(tx), COMMIT; ROLLBACK and rethrow on rejection
  save: async () => Result.failure<string>(Err.conflict('Order.Stale', 'Order changed')),
});
console.log(failed.ok, store.messages().length); // false 0

const saved = await saveWithOutbox([order], {
  store,
  registry,
  transaction: (work) => work(undefined),
  save: async () => Result.success(order.id),
});
console.log(saved.ok, store.messages().length); // true 1
```

- Order inside the transaction: `save(tx)`, then `store.add(messages, { tx })`. No events: no `add`.
- The store must write with the `tx` it gets. `InMemoryOutboxStore` ignores `tx` (tests only).
- A failed `save` rolls back through an internal error and is returned. A throw rolls back and is rethrown. `transaction` must rethrow the rejection of `work` unchanged.
- Without `restoreEvents`, the pulled events are lost on failure: load the object again before a retry.

## Processing

```ts
import { Err } from 'tsentials/errors';
import { createOutboxEvent, createOutboxEventRegistry, createOutboxProcessor, InMemoryOutboxStore, type OutboxEvent, toOutboxMessages } from 'tsentials/outbox';
import { Result } from 'tsentials/result';

type Ping = OutboxEvent<'Ping'> & { n: number };
const store = new InMemoryOutboxStore();
const registry = createOutboxEventRegistry<Ping>().add('Ping');
await store.add(toOutboxMessages([createOutboxEvent('Ping', { n: 1 })], registry));

const processor = createOutboxProcessor({
  store,
  registry,
  handler: async (event, { message, signal }) =>
    event.n > 0 ? Result.ok() : Result.failure(Err.unexpected('Bus.Down', `attempt ${message.attempts}`)),
  maxAttempts: 5, // defaults: batchSize 50, maxAttempts 10, leaseMs 300_000
  retryBaseDelayMs: 1_000, // backoff 1 s, 2 s, 4 s ... capped at retryMaxDelayMs (600_000), jitter on
});
console.log(await processor.processBatch()); // 1 (messages claimed)
console.log(store.messages()[0]?.processedAt instanceof Date); // true
```

- Order: `occurredAt`, then `id`. One message at a time.
- Failure, throw, unknown type, unreadable content: retry at now + delay, error text stored (`code: description`, cut to `maxErrorLength`, default 2 000). Attempt `maxAttempts`: dead letter.
- `claim` counts attempts. A message claimed again after its last attempt crashed is dead-lettered with `OUTBOX_LAST_LEASE_ENDED`, without running the handler.
- Lease ended before a message started: the rest of the batch is released (attempt given back).
- A fenced write (another processor took the message over) is not an error; the logger gets `Outbox message lease lost`.
- Caller abort: `processBatch` rejects with `signal.reason` and records nothing; the message in progress keeps its claim until the lease ends, and the unstarted ones are released with their attempt back.
- `leaseMs` must cover the slowest handler run. A thrown error is stored by name only; set `describeError` to keep its message.

## Polling loop

```ts
import { createOutboxEventRegistry, createOutboxProcessor, InMemoryOutboxStore, runOutboxProcessor } from 'tsentials/outbox';
import { isCallerAbort, Result } from 'tsentials/result';

const processor = createOutboxProcessor({
  store: new InMemoryOutboxStore(),
  registry: createOutboxEventRegistry(),
  handler: () => Result.ok(),
});
const controller = new AbortController();
const running = runOutboxProcessor(processor, {
  pollingIntervalMs: 1_000, // default 5_000; a full batch runs the next one at once
  signal: controller.signal,
  onBatchError: (e) => console.error(e), // without it, a batch error stops the loop
}).catch((e: unknown) => {
  if (!isCallerAbort(e, controller.signal)) throw e;
});
controller.abort();
await running;
```

## Stores

`OutboxStore<Tx>`: `add(messages, { tx, signal })`, `claim({ token, batchSize, now, leaseUntil }, signal)`, `complete(id, token, now)`, `retry(id, token, nextAttemptAt, error)`, `deadLetter(id, token, now, error)`, `release(ids, token)`. Every write after `claim` is fenced by the token and returns `false` (or 0) when the token no longer holds the message. Parallel claims must be disjoint. Check a custom store with `describeOutboxStoreContract(name, factory, { describe, it })`; the factory must return an empty store each time. For PostgreSQL, SQL Server or SQLite, use `createSqlOutboxStore` from `tsentials/outbox-sql` (skill `tsentials-outbox-sql`).

## Gotchas

| Wrong | Right | Why |
|-------|-------|-----|
| `store.add(messages)` outside the transaction | `store.add(messages, { tx })` in the same transaction | Otherwise a rollback keeps the messages, or a crash loses them |
| A handler that is not idempotent | Deduplicate by `eventId` downstream | Delivery is at least once |
| `import { saveWithOutbox } from 'tsentials'` | `from 'tsentials/outbox'` | Subpath-only module |
| `tsentials/entity` for events | Plain fields and `pullEvents() { return this.events.splice(0); }` | `tsentials/entity` was removed in 5.0 |
| Awaiting `runOutboxProcessor` without a `catch` | Catch and ignore `isCallerAbort(e, signal)` | It only settles by rejecting |

## Related skills

- `tsentials-result`: `Result`, `isCallerAbort`.
- `tsentials-idempotency`: idempotent consumers on the receiving side.
- `tsentials-uuid`: `uuidv7` for event ids.
- `tsentials-outbox-sql`: the SQL store and the claim statement.
