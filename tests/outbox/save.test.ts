import { Err } from '../../src/errors/index.js';
import {
  createOutboxEvent,
  createOutboxEventRegistry,
  InMemoryOutboxStore,
  type NewOutboxMessage,
  type OutboxEvent,
  type OutboxStore,
  saveWithOutbox,
} from '../../src/outbox/index.js';
import { Result } from '../../src/result/index.js';

type Placed = OutboxEvent<'OrderPlaced'> & { orderId: string };

class Order {
  private readonly events: Placed[] = [];
  constructor(readonly id: string) {}
  place() {
    this.events.push(createOutboxEvent('OrderPlaced', { orderId: this.id }));
  }
  pullEvents() {
    return this.events.splice(0);
  }
  restoreEvents(events: readonly Placed[]) {
    this.events.unshift(...events);
  }
  get pending() {
    return this.events.length;
  }
}

const registry = createOutboxEventRegistry<Placed>().add('OrderPlaced');
const noTx = <R>(work: (tx: undefined) => Promise<R>) => work(undefined);

describe('saveWithOutbox', () => {
  it('saves and adds the pulled events', async () => {
    const store = new InMemoryOutboxStore();
    const order = new Order('o-1');
    order.place();
    const result = await saveWithOutbox([order], {
      store,
      registry,
      transaction: noTx,
      save: () => Result.success(order.id),
    });
    expect(result).toEqual(Result.success('o-1'));
    expect(order.pending).toBe(0);
    expect(store.messages().map((m) => m.type)).toEqual(['OrderPlaced']);
  });

  it('skips the add when there are no events', async () => {
    const add = vi.fn();
    const result = await saveWithOutbox([new Order('o-1')], {
      store: { add } as unknown as OutboxStore,
      registry,
      transaction: noTx,
      save: async () => Result.ok(),
    });
    expect(result.ok).toBe(true);
    expect(add).not.toHaveBeenCalled();
  });

  it('returns a failed save and restores the events', async () => {
    const store = new InMemoryOutboxStore();
    const order = new Order('o-1');
    order.place();
    const plain = { pullEvents: () => [createOutboxEvent('OrderPlaced', { orderId: 'x' })] };
    const failure = Result.failure<string>(Err.conflict('Order.Stale', 'stale'));
    const result = await saveWithOutbox([order, plain], {
      store,
      registry,
      transaction: noTx,
      save: () => failure,
    });
    expect(result).toBe(failure);
    expect(order.pending).toBe(1);
    expect(store.messages()).toEqual([]);
  });

  it('rethrows and restores on a throw or an unregistered type', async () => {
    const order = new Order('o-1');
    order.place();
    const boom = new Error('boom');
    await expect(
      saveWithOutbox([order], {
        store: new InMemoryOutboxStore(),
        registry,
        transaction: noTx,
        save: () => {
          throw boom;
        },
      }),
    ).rejects.toBe(boom);
    expect(order.pending).toBe(1);
    const transaction = vi.fn(noTx<Result<void>>);
    await expect(
      saveWithOutbox([order], {
        store: new InMemoryOutboxStore(),
        registry: createOutboxEventRegistry<Placed>(),
        transaction,
        save: () => Result.ok(),
      }),
    ).rejects.toThrow(TypeError);
    expect(transaction).not.toHaveBeenCalled();
    expect(order.pending).toBe(1);
  });

  it('rejects an aborted signal before pulling', async () => {
    const order = new Order('o-1');
    order.place();
    const controller = new AbortController();
    controller.abort(new Error('stop'));
    await expect(
      saveWithOutbox([order], {
        store: new InMemoryOutboxStore(),
        registry,
        transaction: noTx,
        save: () => Result.ok(),
        signal: controller.signal,
      }),
    ).rejects.toThrow('stop');
    expect(order.pending).toBe(1);
  });
});

type Db = import('node:sqlite').DatabaseSync;
let sqlite: typeof import('node:sqlite') | undefined;
try {
  sqlite = await import('node:sqlite');
} catch {
  sqlite = undefined;
}

// node:sqlite is built into Node 22.13 and later; older runtimes skip this block.
const sqliteTitle = `saveWithOutbox with node:sqlite${sqlite ? '' : ' (skipped: node:sqlite needs Node 22.13 or later)'}`;
describe.skipIf(sqlite === undefined)(sqliteTitle, () => {
  const open = (): Db => {
    const db = new (sqlite as typeof import('node:sqlite')).DatabaseSync(':memory:');
    db.exec('CREATE TABLE orders (id TEXT PRIMARY KEY)');
    db.exec(
      'CREATE TABLE outbox (id TEXT PRIMARY KEY, type TEXT, content TEXT, occurred_at TEXT, next_attempt_at TEXT)',
    );
    return db;
  };
  const transaction =
    (db: Db) =>
    async <R>(work: (tx: Db) => Promise<R>): Promise<R> => {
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
  // Only `add` is used by saveWithOutbox; the other methods belong to a full store.
  const store = {
    async add(messages: readonly NewOutboxMessage[], options?: { tx?: Db | undefined }) {
      const insert = options?.tx?.prepare('INSERT INTO outbox VALUES (?, ?, ?, ?, ?)');
      for (const m of messages) {
        insert?.run(
          m.id,
          m.type,
          m.content,
          m.occurredAt.toISOString(),
          m.nextAttemptAt.toISOString(),
        );
      }
    },
  } as OutboxStore<Db>;
  const count = (db: Db, table: string) =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

  it('commits the row and its messages together', async () => {
    const db = open();
    const order = new Order('o-1');
    order.place();
    const result = await saveWithOutbox([order], {
      store,
      registry,
      transaction: transaction(db),
      save: (tx) => {
        tx.prepare('INSERT INTO orders VALUES (?)').run(order.id);
        return Result.success(order.id);
      },
    });
    expect(result.ok).toBe(true);
    expect([count(db, 'orders'), count(db, 'outbox')]).toEqual([1, 1]);
  });

  it('rolls back the row and the messages when the save fails', async () => {
    const db = open();
    const order = new Order('o-1');
    order.place();
    const result = await saveWithOutbox([order], {
      store,
      registry,
      transaction: transaction(db),
      save: (tx) => {
        tx.prepare('INSERT INTO orders VALUES (?)').run(order.id);
        return Result.failure(Err.validation('Order.Invalid', 'invalid'));
      },
    });
    expect(result.ok).toBe(false);
    expect([count(db, 'orders'), count(db, 'outbox')]).toEqual([0, 0]);
    expect(order.pending).toBe(1);
  });

  it('rolls back the row when the outbox add fails', async () => {
    const db = open();
    db.prepare('INSERT INTO outbox VALUES (?, ?, ?, ?, ?)').run('dup', 'x', '', '', '');
    const order = {
      pullEvents: () => [{ ...createOutboxEvent('OrderPlaced', { orderId: 'o' }), eventId: 'dup' }],
    };
    await expect(
      saveWithOutbox([order], {
        store,
        registry,
        transaction: transaction(db),
        save: (tx) => {
          tx.prepare('INSERT INTO orders VALUES (?)').run('o');
          return Result.ok();
        },
      }),
    ).rejects.toThrow();
    expect([count(db, 'orders'), count(db, 'outbox')]).toEqual([0, 1]);
  });
});
