import {
  createCommitCallbacks,
  createTransactionRunner,
  type TransactionAdapter,
} from '../../src/db/index.js';
import { Err } from '../../src/errors/index.js';
import { Result } from '../../src/result/index.js';

type Tx = { readonly id: number; readonly savepoint: boolean };

/** Records what the adapter did; `retries` makes `transaction` run `fn` again after a failure. */
function fakeAdapter(options: { nested?: boolean; retries?: number; failCommit?: number } = {}) {
  const log: string[] = [];
  let next = 0;
  let commitFailures = options.failCommit ?? 0;
  const adapter: TransactionAdapter<Tx> = {
    async transaction(fn) {
      for (let attempt = 0; ; attempt++) {
        const tx = { id: ++next, savepoint: false };
        log.push(`begin ${tx.id}`);
        try {
          const value = await fn(tx);
          if (commitFailures > 0) {
            commitFailures--;
            throw new Error('serialization failure at commit');
          }
          log.push(`commit ${tx.id}`);
          return value;
        } catch (e) {
          log.push(`rollback ${tx.id}`);
          if (attempt >= (options.retries ?? 0)) throw e;
        }
      }
    },
  };
  if (options.nested) {
    adapter.nested = async (outer, fn) => {
      const tx = { id: ++next, savepoint: true };
      log.push(`savepoint ${tx.id} in ${outer.id}`);
      try {
        const value = await fn(tx);
        log.push(`release ${tx.id}`);
        return value;
      } catch (e) {
        log.push(`rollback to ${tx.id}`);
        throw e;
      }
    };
  }
  return { adapter, log };
}

describe('createCommitCallbacks', () => {
  it('runs a callback now when no unit is open, with the given signal', async () => {
    const callbacks = createCommitCallbacks();
    const ctrl = new AbortController();
    let seen: AbortSignal | undefined | null = null;
    await callbacks.onCommitted((signal) => {
      seen = signal;
    }, ctrl.signal);
    expect(seen).toBe(ctrl.signal);
  });

  it('rejects with the reason of an aborted signal and does not queue', async () => {
    const callbacks = createCommitCallbacks();
    const ctrl = new AbortController();
    ctrl.abort(new Error('stop'));
    const cb = vi.fn();
    const mark = callbacks.begin();
    await expect(callbacks.onCommitted(cb, ctrl.signal)).rejects.toBe(ctrl.signal.reason);
    await callbacks.complete(mark, true);
    expect(cb).not.toHaveBeenCalled();
  });

  it('runs queued callbacks in order after the outermost commit, without a signal', async () => {
    const callbacks = createCommitCallbacks();
    const order: string[] = [];
    const outer = callbacks.begin();
    await callbacks.onCommitted(async (signal) => {
      order.push(`a ${signal}`);
    });
    const inner = callbacks.begin();
    expect(callbacks.depth).toBe(2);
    await callbacks.onCommitted(() => {
      order.push('b');
    }, new AbortController().signal);
    await callbacks.complete(inner, true);
    expect(order).toEqual([]);
    await callbacks.complete(outer, true);
    expect(order).toEqual(['a undefined', 'b']);
    expect(callbacks.depth).toBe(0);
  });

  it('drops only the inner callbacks when a nested unit rolls back', async () => {
    const callbacks = createCommitCallbacks();
    const order: string[] = [];
    const outer = callbacks.begin();
    await callbacks.onCommitted(() => void order.push('outer'));
    const inner = callbacks.begin();
    await callbacks.onCommitted(() => void order.push('inner'));
    await callbacks.complete(inner, false);
    await callbacks.onCommitted(() => void order.push('after'));
    await callbacks.complete(outer, true);
    expect(order).toEqual(['outer', 'after']);
  });

  it('drops everything when the outermost unit rolls back', async () => {
    const callbacks = createCommitCallbacks();
    const cb = vi.fn();
    const outer = callbacks.begin();
    await callbacks.onCommitted(cb);
    const inner = callbacks.begin();
    await callbacks.onCommitted(cb);
    await callbacks.complete(inner, true);
    await callbacks.complete(outer, false);
    const again = callbacks.begin();
    await callbacks.complete(again, true);
    expect(cb).not.toHaveBeenCalled();
  });

  it('runs every callback and then throws an AggregateError', async () => {
    const callbacks = createCommitCallbacks();
    const ran: number[] = [];
    const first = new Error('first');
    const mark = callbacks.begin();
    await callbacks.onCommitted(() => {
      ran.push(1);
      throw first;
    });
    await callbacks.onCommitted(() => void ran.push(2));
    await callbacks.onCommitted(async () => {
      ran.push(3);
      throw 'second';
    });
    const error = await callbacks.complete(mark, true).catch((e: unknown) => e);
    expect(ran).toEqual([1, 2, 3]);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toEqual([first, 'second']);
    expect((error as AggregateError).message).toBe(
      '2 of 3 after-commit callbacks failed. The transaction is committed.',
    );
  });

  it('runs a callback registered by another callback right away', async () => {
    const callbacks = createCommitCallbacks();
    const order: string[] = [];
    const mark = callbacks.begin();
    await callbacks.onCommitted(async () => {
      order.push('a');
      await callbacks.onCommitted(() => void order.push('nested'));
    });
    await callbacks.onCommitted(() => void order.push('b'));
    await callbacks.complete(mark, true);
    expect(order).toEqual(['a', 'nested', 'b']);
  });

  it('throws when complete is called without an open unit', () => {
    expect(() => createCommitCallbacks().complete(0, true)).toThrow('without an open unit');
  });
});

describe('createTransactionRunner', () => {
  it('commits, then runs the callbacks', async () => {
    const { adapter, log } = fakeAdapter();
    const runner = createTransactionRunner(adapter);
    const value = await runner.execute(async (tx) => {
      expect(runner.current()).toBe(tx);
      expect(runner.depth).toBe(1);
      await runner.onCommitted(() => void log.push('callback'));
      return 'done';
    });
    expect(value).toBe('done');
    expect(log).toEqual(['begin 1', 'commit 1', 'callback']);
    expect(runner.current()).toBeUndefined();
    expect(runner.depth).toBe(0);
  });

  it('runs onCommitted now outside a unit', async () => {
    const runner = createTransactionRunner(fakeAdapter().adapter);
    const cb = vi.fn();
    await runner.onCommitted(cb);
    expect(cb).toHaveBeenCalledWith(undefined);
  });

  it('passes the signal to the adapter and to work', async () => {
    const ctrl = new AbortController();
    const seen: unknown[] = [];
    const runner = createTransactionRunner<Tx>({
      transaction: (fn, signal) => {
        seen.push(signal);
        return fn({ id: 1, savepoint: false });
      },
    });
    await runner.execute(
      async (_tx, signal) => {
        seen.push(signal);
      },
      { signal: ctrl.signal },
    );
    expect(seen).toEqual([ctrl.signal, ctrl.signal]);
  });

  it('rejects with the reason when the signal is already aborted', async () => {
    const { adapter, log } = fakeAdapter();
    const ctrl = new AbortController();
    ctrl.abort(new Error('stop'));
    const runner = createTransactionRunner(adapter);
    await expect(runner.execute(async () => 1, { signal: ctrl.signal })).rejects.toBe(
      ctrl.signal.reason,
    );
    expect(log).toEqual([]);
  });

  it('rolls back and drops the callbacks when work throws', async () => {
    const { adapter, log } = fakeAdapter();
    const runner = createTransactionRunner(adapter);
    const cb = vi.fn();
    const boom = new Error('boom');
    await expect(
      runner.execute(async () => {
        await runner.onCommitted(cb);
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(log).toEqual(['begin 1', 'rollback 1']);
    expect(cb).not.toHaveBeenCalled();
    expect(runner.depth).toBe(0);
  });

  it('rolls back a failed Result by default and still resolves with it', async () => {
    const { adapter, log } = fakeAdapter();
    const runner = createTransactionRunner(adapter);
    const cb = vi.fn();
    const failure = Result.failure<number>(Err.validation('Bad', 'bad'));
    const value = await runner.execute(async () => {
      await runner.onCommitted(cb);
      return failure;
    });
    expect(value).toBe(failure);
    expect(log).toEqual(['begin 1', 'rollback 1']);
    expect(cb).not.toHaveBeenCalled();

    expect(await runner.execute(async () => Result.success(1))).toEqual(Result.success(1));
    expect(await runner.execute(async () => null)).toBeNull();
    expect(await runner.execute(async () => ({ ok: false }))).toEqual({ ok: false });
    expect(log.filter((l) => l.startsWith('commit'))).toHaveLength(3);
  });

  it('uses shouldCommit', async () => {
    const { adapter, log } = fakeAdapter();
    const runner = createTransactionRunner(adapter);
    expect(await runner.execute(async () => 5, { shouldCommit: (n) => n > 10 })).toBe(5);
    expect(log).toEqual(['begin 1', 'rollback 1']);
  });

  it('rethrows the error of a failed commit and runs no callbacks', async () => {
    const { adapter, log } = fakeAdapter({ failCommit: 1 });
    const runner = createTransactionRunner(adapter);
    const cb = vi.fn();
    await expect(runner.execute(async () => runner.onCommitted(cb))).rejects.toThrow(
      'serialization failure',
    );
    expect(log).toEqual(['begin 1', 'rollback 1']);
    expect(cb).not.toHaveBeenCalled();
    expect(runner.depth).toBe(0);
  });

  it('drops the callbacks of an attempt the adapter retries', async () => {
    const { adapter, log } = fakeAdapter({ retries: 1, failCommit: 1 });
    const runner = createTransactionRunner(adapter);
    let attempt = 0;
    await runner.execute(async () => {
      const n = ++attempt;
      await runner.onCommitted(() => void log.push(`callback ${n}`));
    });
    expect(log).toEqual(['begin 1', 'rollback 1', 'begin 2', 'commit 2', 'callback 2']);
    expect(runner.depth).toBe(0);
  });

  it('uses a savepoint for a nested unit; its rollback drops only its callbacks', async () => {
    const { adapter, log } = fakeAdapter({ nested: true });
    const runner = createTransactionRunner(adapter);
    await runner.execute(async (outer) => {
      await runner.onCommitted(() => void log.push('outer callback'));
      await runner
        .execute(async (inner) => {
          expect(inner.savepoint).toBe(true);
          expect(runner.current()).toBe(inner);
          expect(runner.depth).toBe(2);
          await runner.onCommitted(() => void log.push('inner callback'));
          throw new Error('inner failed');
        })
        .catch(() => undefined);
      expect(runner.current()).toBe(outer);
      await runner.execute(async () =>
        runner.onCommitted(() => void log.push('second inner callback')),
      );
    });
    expect(log).toEqual([
      'begin 1',
      'savepoint 2 in 1',
      'rollback to 2',
      'savepoint 3 in 1',
      'release 3',
      'commit 1',
      'outer callback',
      'second inner callback',
    ]);
  });

  it('joins the outer transaction without nested; an inner rollback rolls back the whole transaction', async () => {
    const { adapter, log } = fakeAdapter();
    const runner = createTransactionRunner(adapter);
    await expect(
      runner.execute(async (outer) => {
        const value = await runner.execute(
          async (inner) => {
            expect(inner).toBe(outer);
            await runner.onCommitted(() => void log.push('inner callback'));
            return Result.failure(Err.conflict());
          },
          { signal: undefined },
        );
        expect(value.ok).toBe(false);
        await runner.onCommitted(() => void log.push('outer callback'));
      }),
    ).rejects.toThrow('A joined unit rolled back');
    expect(log).toEqual(['begin 1', 'rollback 1']);
    expect(runner.depth).toBe(0);
  });

  it('rolls back the whole transaction when the outer unit catches a joined unit that threw', async () => {
    const { adapter, log } = fakeAdapter();
    const runner = createTransactionRunner(adapter);
    await expect(
      runner.execute(async () => {
        await runner
          .execute(async () => {
            await runner.execute(async () => {
              throw new Error('inner');
            });
          })
          .catch(() => undefined);
        await runner.onCommitted(() => void log.push('outer callback'));
        return 'done';
      }),
    ).rejects.toThrow('A joined unit rolled back');
    expect(log).toEqual(['begin 1', 'rollback 1']);
  });

  it('resolves with the value when a joined unit rolls back and the outer unit rolls back too', async () => {
    const { adapter, log } = fakeAdapter();
    const runner = createTransactionRunner(adapter);
    const value = await runner.execute(async () => {
      await runner.execute(async () => Result.failure(Err.conflict()));
      return Result.failure<void>(Err.conflict());
    });
    expect(value.ok).toBe(false);
    // The next transaction starts clean.
    await expect(runner.execute(async () => 'ok')).resolves.toBe('ok');
    expect(log).toEqual(['begin 1', 'rollback 1', 'begin 2', 'commit 2']);
  });

  it('clears the rollback mark when the adapter retries the transaction', async () => {
    const { adapter, log } = fakeAdapter({ retries: 1 });
    const runner = createTransactionRunner(adapter);
    let attempt = 0;
    const value = await runner.execute(async () => {
      attempt++;
      if (attempt === 1) {
        await runner.execute(async () => Result.failure(Err.conflict()));
        throw new Error('serialization failure');
      }
      return 'saved';
    });
    expect(value).toBe('saved');
    expect(log).toEqual(['begin 1', 'rollback 1', 'begin 2', 'commit 2']);
  });

  it('drops a nested committed unit when the outer unit rolls back', async () => {
    const { adapter } = fakeAdapter({ nested: true });
    const runner = createTransactionRunner(adapter);
    const cb = vi.fn();
    await expect(
      runner.execute(async () => {
        await runner.execute(async () => runner.onCommitted(cb));
        throw new Error('outer failed');
      }),
    ).rejects.toThrow('outer failed');
    expect(cb).not.toHaveBeenCalled();
  });

  it('rejects with an AggregateError when a callback fails after the commit', async () => {
    const { adapter, log } = fakeAdapter();
    const runner = createTransactionRunner(adapter);
    const error = await runner
      .execute(async () => {
        await runner.onCommitted(() => {
          throw new Error('email down');
        });
        await runner.onCommitted(() => void log.push('second'));
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as Error).message).toContain('The transaction is committed.');
    expect(log).toEqual(['begin 1', 'commit 1', 'second']);
  });

  it('resolves when the adapter never calls fn', async () => {
    const runner = createTransactionRunner<Tx>({ transaction: async () => 'skipped' as never });
    expect(await runner.execute(async () => 'work')).toBe('skipped');
    expect(runner.depth).toBe(0);
  });

  it('rethrows an adapter error raised before fn runs', async () => {
    const boom = new Error('cannot connect');
    const runner = createTransactionRunner<Tx>({
      transaction: async () => {
        throw boom;
      },
    });
    await expect(runner.execute(async () => 1)).rejects.toBe(boom);
  });
});

type Sqlite = typeof import('node:sqlite');
const sqlite: Sqlite | undefined = await import('node:sqlite').catch(() => undefined);

describe.skipIf(sqlite === undefined)(
  'createTransactionRunner on node:sqlite (needs Node 22.13+)',
  () => {
    type Db = InstanceType<Sqlite['DatabaseSync']>;

    const setup = () => {
      const db: Db = new (sqlite as Sqlite).DatabaseSync(':memory:');
      db.exec('CREATE TABLE users (email TEXT NOT NULL UNIQUE)');
      let savepoints = 0;
      const adapter: TransactionAdapter<Db> = {
        async transaction(fn) {
          db.exec('BEGIN');
          try {
            const value = await fn(db);
            db.exec('COMMIT');
            return value;
          } catch (e) {
            db.exec('ROLLBACK');
            throw e;
          }
        },
        async nested(tx, fn) {
          const name = `sp${++savepoints}`;
          tx.exec(`SAVEPOINT ${name}`);
          try {
            const value = await fn(tx);
            tx.exec(`RELEASE ${name}`);
            return value;
          } catch (e) {
            tx.exec(`ROLLBACK TO ${name}`);
            tx.exec(`RELEASE ${name}`);
            throw e;
          }
        },
      };
      const emails = () =>
        db
          .prepare('SELECT email FROM users ORDER BY email')
          .all()
          .map((row) => row['email']);
      return { db, runner: createTransactionRunner(adapter), emails };
    };

    it('commits writes and runs the callback after the commit', async () => {
      const { runner, emails } = setup();
      let seenAtCallback: unknown[] = [];
      await runner.execute(async (tx) => {
        tx.prepare('INSERT INTO users VALUES (?)').run('a@x.test');
        await runner.onCommitted(() => {
          seenAtCallback = emails();
        });
      });
      expect(seenAtCallback).toEqual(['a@x.test']);
    });

    it('rolls back a savepoint and keeps the outer writes and callbacks', async () => {
      const { runner, emails } = setup();
      const sent: string[] = [];
      await runner.execute(async (tx) => {
        tx.prepare('INSERT INTO users VALUES (?)').run('a@x.test');
        await runner.onCommitted(() => void sent.push('a'));
        const inner = await runner.execute(async (t) => {
          t.prepare('INSERT INTO users VALUES (?)').run('b@x.test');
          await runner.onCommitted(() => void sent.push('b'));
          return Result.failure(Err.validation('B.Rejected', 'rejected'));
        });
        expect(inner.ok).toBe(false);
      });
      expect(emails()).toEqual(['a@x.test']);
      expect(sent).toEqual(['a']);
    });

    it('rolls back everything when the outer unit fails', async () => {
      const { runner, emails } = setup();
      const sent = vi.fn();
      await expect(
        runner.execute(async (tx) => {
          tx.prepare('INSERT INTO users VALUES (?)').run('a@x.test');
          await runner.onCommitted(sent);
          tx.prepare('INSERT INTO users VALUES (?)').run('a@x.test');
        }),
      ).rejects.toThrow();
      expect(emails()).toEqual([]);
      expect(sent).not.toHaveBeenCalled();
    });
  },
);
