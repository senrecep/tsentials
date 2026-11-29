import {
  composeDbErrorTranslators,
  type DbErrorTranslator,
  isTransientDbError,
  SqlState,
  translateSqlState,
  tryDb,
} from '../../src/db/index.js';
import { Err, ErrorType } from '../../src/errors/index.js';
import { retryIfFailed } from '../../src/resilience/index.js';
import { Result } from '../../src/result/index.js';

const pgError = (code: string, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
    code,
    detail: 'Key (email)=(a@b.com) already exists.',
    ...extra,
  });

describe('translateSqlState', () => {
  it.each([
    [SqlState.UniqueViolation, 'Db.UniqueViolation', ErrorType.Conflict, false],
    [SqlState.ForeignKeyViolation, 'Db.ForeignKeyViolation', ErrorType.Conflict, false],
    [SqlState.CheckViolation, 'Db.CheckViolation', ErrorType.Validation, false],
    [SqlState.NotNullViolation, 'Db.NotNullViolation', ErrorType.Validation, false],
    [SqlState.SerializationFailure, 'Db.SerializationFailure', ErrorType.Conflict, true],
    [SqlState.DeadlockDetected, 'Db.DeadlockDetected', ErrorType.Conflict, true],
  ])('translates %s to %s', (state, code, type, retryable) => {
    const error = translateSqlState(pgError(state));
    expect(error?.code).toBe(code);
    expect(error?.type).toBe(type);
    expect(error?.metadata?.get('sqlState')).toBe(state);
    expect(error?.metadata?.has('retryable')).toBe(retryable);
    expect(isTransientDbError(error as NonNullable<typeof error>)).toBe(retryable);
  });

  it('never copies the driver message or detail', () => {
    const error = translateSqlState(pgError(SqlState.UniqueViolation));
    const json = JSON.stringify(error);
    expect(json).not.toContain('a@b.com');
    expect(json).not.toContain('users_email_key');
  });

  it('reads sqlState before code (mysql2 shape)', () => {
    const error = translateSqlState({ code: 'ER_LOCK_DEADLOCK', sqlState: '40001' });
    expect(error?.code).toBe('Db.SerializationFailure');
  });

  it('walks the cause chain', () => {
    const wrapped = new Error('query failed', {
      cause: new Error('driver', { cause: pgError(SqlState.ForeignKeyViolation) }),
    });
    expect(translateSqlState(wrapped)?.code).toBe('Db.ForeignKeyViolation');
  });

  it('stops on a cause cycle', () => {
    const a: { cause?: unknown } = {};
    const b = { cause: a };
    a.cause = b;
    expect(translateSqlState(a)).toBeUndefined();
  });

  it('returns undefined when reading a property throws', () => {
    const throwingCode = Object.defineProperty({}, 'code', {
      get() {
        throw new Error('getter');
      },
    });
    const throwingCause = Object.defineProperty({}, 'cause', {
      get() {
        throw new Error('getter');
      },
    });
    expect(translateSqlState(throwingCode)).toBeUndefined();
    expect(translateSqlState(throwingCause)).toBeUndefined();
  });

  it('lets tryDb rethrow the original error when a property read throws', async () => {
    const original = new Proxy(new Error('driver'), {
      get(target, key) {
        if (key === 'sqlState') throw new Error('proxy');
        return Reflect.get(target, key);
      },
    });
    await expect(
      tryDb(async () => {
        throw original;
      }),
    ).rejects.toBe(original);
  });

  it.each([
    ['an unknown SQLSTATE', pgError('42P01')],
    ['a non-SQLSTATE code', { code: 'EPIPE' }],
    ['a lower-case code', { code: '40p01' }],
    ['a number code', { code: 23505 }],
    ['a string', '23505'],
    ['null', null],
    ['undefined', undefined],
  ])('returns undefined for %s', (_, error) => {
    expect(translateSqlState(error)).toBeUndefined();
  });
});

describe('composeDbErrorTranslators', () => {
  const sqlite: DbErrorTranslator = (e) =>
    (e as { errcode?: unknown } | null)?.errcode === 2067
      ? Err.conflict('Db.UniqueViolation', 'The record already exists.')
      : undefined;

  it('returns the first match', () => {
    const translate = composeDbErrorTranslators(sqlite, translateSqlState);
    expect(translate({ errcode: 2067 })?.code).toBe('Db.UniqueViolation');
    expect(translate(pgError(SqlState.CheckViolation))?.code).toBe('Db.CheckViolation');
    expect(translate(new Error('other'))).toBeUndefined();
  });

  it('returns undefined with no translators', () => {
    expect(composeDbErrorTranslators()(pgError(SqlState.UniqueViolation))).toBeUndefined();
  });
});

describe('tryDb', () => {
  it('wraps the value in a success', async () => {
    expect(await tryDb(async () => 42)).toEqual(Result.success(42));
  });

  it('passes the signal to fn', async () => {
    const ctrl = new AbortController();
    let seen: AbortSignal | undefined;
    await tryDb(
      async (signal) => {
        seen = signal;
      },
      { signal: ctrl.signal },
    );
    expect(seen).toBe(ctrl.signal);
  });

  it('turns a translated error into a failure', async () => {
    const r = await tryDb(async () => {
      throw pgError(SqlState.UniqueViolation);
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.code).toBe('Db.UniqueViolation');
  });

  it('rethrows an error no translator knows', async () => {
    const boom = new Error('connection refused');
    await expect(
      tryDb(async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
  });

  it('uses the given translators instead of the default', async () => {
    const pg = pgError(SqlState.UniqueViolation);
    await expect(
      tryDb(
        async () => {
          throw pg;
        },
        { translators: [] },
      ),
    ).rejects.toBe(pg);
    const custom = await tryDb(
      async () => {
        throw pg;
      },
      { translators: [() => Err.failure('Custom', 'custom')] },
    );
    expect(custom.ok ? undefined : custom.errors[0]?.code).toBe('Custom');
  });

  it('rejects with the reason when the caller aborts', async () => {
    const ctrl = new AbortController();
    const reason = new Error('stop');
    const pending = tryDb(
      (signal) =>
        new Promise((_, reject) => {
          signal?.addEventListener('abort', () => reject(pgError(SqlState.DeadlockDetected)));
        }),
      { signal: ctrl.signal },
    );
    ctrl.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });

  it('rejects with the abort error thrown by fn while the caller is aborted', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(
      tryDb(
        async () => {
          throw ctrl.signal.reason;
        },
        { signal: ctrl.signal },
      ),
    ).rejects.toBe(ctrl.signal.reason);
  });
});

describe('isTransientDbError with retryIfFailed', () => {
  it('retries a deadlock but not a unique violation', async () => {
    const run = async (state: string) => {
      let calls = 0;
      await retryIfFailed(
        () => {
          calls++;
          return tryDb(async () => {
            throw pgError(state);
          });
        },
        { maxAttempts: 2, delay: 0, shouldRetry: isTransientDbError },
      );
      return calls;
    };
    expect(await run(SqlState.DeadlockDetected)).toBe(3);
    expect(await run(SqlState.UniqueViolation)).toBe(1);
  });

  it('is false for an error without metadata', () => {
    expect(isTransientDbError(Err.conflict())).toBe(false);
  });
});
