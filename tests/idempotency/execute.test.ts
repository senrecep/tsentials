import { Err, ErrorType } from '../../src/errors/index.js';
import {
  createIdempotency,
  DEFAULT_MESSAGING_RETENTION_MS,
  executeIdempotent,
  type IdempotencyStore,
  InMemoryIdempotencyStore,
  idempotencyKeys,
  idempotencyScopes,
  processMessage,
} from '../../src/idempotency/index.js';
import { Result } from '../../src/result/index.js';

const scope = idempotencyScopes.tenant('t1');
const base = (store: IdempotencyStore) => ({ store, namespace: 'email', key: 'k1', scope });

/** Records the retention of every `complete`. */
function recording() {
  const inner = new InMemoryIdempotencyStore();
  const retentions: number[] = [];
  const store: IdempotencyStore = {
    reserve: (...a) => inner.reserve(...a),
    complete: (key, token, fp, payload, retentionMs) => {
      retentions.push(retentionMs);
      return inner.complete(key, token, fp, payload, retentionMs);
    },
    release: (...a) => inner.release(...a),
    extend: (...a) => inner.extend(...a),
  };
  return { store, retentions };
}

/** A store whose `extend` always reports a lost lease; the first beat runs after 10 ms. */
function losing(): IdempotencyStore {
  const inner = new InMemoryIdempotencyStore();
  return {
    reserve: (...a) => inner.reserve(...a),
    complete: (...a) => inner.complete(...a),
    release: (...a) => inner.release(...a),
    extend: async () => false,
  };
}

const aborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));

describe('executeIdempotent', () => {
  it('runs once per key and replays the value, undefined included', async () => {
    const store = new InMemoryIdempotencyStore();
    const op = vi.fn(async () => ({ sent: 1 }));
    expect(await executeIdempotent(op, base(store))).toEqual({
      status: 'executed',
      value: { sent: 1 },
    });
    expect(await executeIdempotent(op, base(store))).toEqual({
      status: 'replayed',
      value: { sent: 1 },
    });
    expect(op).toHaveBeenCalledTimes(1);

    const none = { ...base(store), key: 'k2' };
    await executeIdempotent(() => undefined, none);
    expect(await executeIdempotent(() => 'other', none)).toEqual({
      status: 'replayed',
      value: undefined,
    });
  });

  it('answers keyReused for another fingerprint and inFlight for a running key', async () => {
    const store = new InMemoryIdempotencyStore();
    await executeIdempotent(() => 1, { ...base(store), fingerprint: { to: 'a' } });
    const reused = await executeIdempotent(() => 2, { ...base(store), fingerprint: { to: 'b' } });
    expect(reused.status).toBe('keyReused');
    expect(!('value' in reused) && reused.error.code).toBe('Idempotency.KeyReused');

    let finish: () => void = () => undefined;
    const first = executeIdempotent(
      () => new Promise<number>((resolve) => (finish = () => resolve(1))),
      { ...base(store), key: 'k2' },
    );
    await new Promise((r) => setTimeout(r, 5));
    const second = await executeIdempotent(() => 2, { ...base(store), key: 'k2' });
    expect(second.status).toBe('inFlight');
    expect(!('value' in second) && second.error.metadata?.get('retryAfterMs')).toBe(1_000);
    finish();
    expect(await first).toEqual({ status: 'executed', value: 1 });
  });

  it('answers scopeRequired without a scope, and runs without a key', async () => {
    const store = new InMemoryIdempotencyStore();
    const op = vi.fn(() => 'v');
    expect((await executeIdempotent(op, { ...base(store), scope: null })).status).toBe(
      'scopeRequired',
    );
    expect(op).not.toHaveBeenCalled();
    const run = { ...base(store), key: undefined };
    expect(await executeIdempotent(op, run)).toEqual({ status: 'executed', value: 'v' });
    expect(await executeIdempotent(op, run)).toEqual({ status: 'executed', value: 'v' });
  });

  it('uses the codec and its classification', async () => {
    const { store, retentions } = recording();
    const codec = {
      serialize: (n: number) => `n=${n}`,
      deserialize: (s: string) => Number(s.slice(2)),
      classify: (n: number) => (n > 100 ? 'release' : n < 0 ? 'storeAsFailure' : 'store') as never,
    };
    const opts = { ...base(store), codec, retentionMs: 5_000, serverErrorRetentionMs: 1_000 };
    await executeIdempotent(() => 7, opts);
    expect(await executeIdempotent(() => 8, opts)).toEqual({ status: 'replayed', value: 7 });
    await executeIdempotent(() => -1, { ...opts, key: 'neg' });
    expect(retentions).toEqual([5_000, 1_000]);

    const released = vi.fn(() => 500);
    await executeIdempotent(released, { ...opts, key: 'big' });
    await executeIdempotent(released, { ...opts, key: 'big' });
    expect(released).toHaveBeenCalledTimes(2);
  });

  it('stores a marker for a value JSON cannot serialize, so a retry does not run again', async () => {
    const store = new InMemoryIdempotencyStore();
    const warnings: unknown[] = [];
    const logger = {
      log: (_level: string, _message: string, props: unknown) => warnings.push(props),
    };
    const op = vi.fn(async () => 10n);
    expect(await executeIdempotent(op, { ...base(store), logger })).toEqual({
      status: 'executed',
      value: 10n,
    });
    const second = await executeIdempotent(op, base(store));
    expect(second.status).toBe('resultUnavailable');
    expect('error' in second && second.error.code).toBe('Idempotency.ResultUnavailable');
    expect(op).toHaveBeenCalledTimes(1);
    expect(warnings).toContainEqual(
      expect.objectContaining({
        EventName: 'Idempotency.ResponseNotReplayable',
        Reason: 'serialize_failed',
      }),
    );
  });

  it('passes the caller signal off and observe, and the lease signal in enforce', async () => {
    const caller = new AbortController();
    const seen: (AbortSignal | undefined)[] = [];
    const op = (signal?: AbortSignal) => {
      seen.push(signal);
      return 1;
    };
    const store = new InMemoryIdempotencyStore();
    await executeIdempotent(op, { ...base(store), mode: 'off', signal: caller.signal });
    await executeIdempotent(op, { ...base(store), mode: 'observe', signal: caller.signal });
    await executeIdempotent(op, { ...base(store), key: 'k2', signal: caller.signal });
    expect(seen[0]).toBe(caller.signal);
    expect(seen[1]).toBe(caller.signal);
    expect(seen[2]).toBeInstanceOf(AbortSignal);
    expect(seen[2]).not.toBe(caller.signal);
  });

  it('answers reservationLost when the operation fails on the lost lease', async () => {
    const outcome = await executeIdempotent(
      async (signal) => {
        await aborted(signal!);
        signal!.throwIfAborted();
      },
      { ...base(losing()), leaseMs: 30 },
    );
    expect(outcome.status).toBe('reservationLost');
  });

  it('releases a storeAsFailure value after a lost lease', async () => {
    const store = losing();
    const codec = {
      serialize: String,
      deserialize: Number,
      classify: () => 'storeAsFailure' as const,
    };
    const op = vi.fn(async (signal?: AbortSignal) => {
      await aborted(signal!);
      return 1;
    });
    const opts = { ...base(store), leaseMs: 30, codec };
    expect(await executeIdempotent(op, opts)).toEqual({ status: 'executed', value: 1 });
    expect(
      await store.reserve({ namespace: 'email', scope: 'tenant:t1', key: 'k1' }, 'x', 10),
    ).toEqual(expect.objectContaining({ status: 'reserved' }));
  });

  it('rejects bad arguments', async () => {
    const store = new InMemoryIdempotencyStore();
    await expect(executeIdempotent(() => 1, { ...base(store), namespace: '' })).rejects.toThrow(
      TypeError,
    );
    await expect(executeIdempotent(() => 1, { ...base(store), key: 'a b' })).rejects.toThrow(
      'not a valid idempotency key',
    );
    await expect(executeIdempotent(() => 1, { namespace: 'n', key: 'k', scope })).rejects.toThrow(
      'a store is required',
    );
    await expect(executeIdempotent(() => 1, { ...base(store), profile: 'x' })).rejects.toThrow(
      RangeError,
    );
  });

  it('createIdempotency().execute applies defaults and profiles', async () => {
    const { store, retentions } = recording();
    const idem = createIdempotency({ store, profiles: { short: { retentionMs: 2_000 } } });
    await idem.execute(() => 1, { namespace: 'n', key: 'k', scope, profile: 'short' });
    await idem.execute(() => 1, { namespace: 'n', key: 'k2', scope });
    expect(retentions).toEqual([2_000, 86_400_000]);
  });
});

describe('processMessage', () => {
  const message = { id: 'evt_1', tenantId: 't1' };
  const opts = (store: IdempotencyStore) => ({
    store,
    consumer: 'billing',
    messageId: message.id,
    scope: idempotencyScopes.tenant(message.tenantId),
  });

  it('runs a message once and replays the result to a redelivery', async () => {
    const { store, retentions } = recording();
    const handler = vi.fn(async () => Result.success(42));
    expect(await processMessage(handler, opts(store))).toEqual({
      status: 'executed',
      result: Result.success(42),
    });
    expect(await processMessage(handler, opts(store))).toEqual({
      status: 'replayed',
      result: Result.success(42),
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(retentions).toEqual([DEFAULT_MESSAGING_RETENTION_MS]);

    // Same message, other consumer: runs again.
    await processMessage(handler, { ...opts(store), consumer: 'audit' });
    expect(handler).toHaveBeenCalledTimes(2);

    // The record lives under messaging:{consumer} with the fromMessage key.
    const reservation = await store.reserve(
      {
        namespace: 'messaging:billing',
        scope: 'tenant:t1',
        key: await idempotencyKeys.fromMessage('evt_1', 'billing'),
      },
      'other',
      10,
    );
    expect(reservation.status).toBe('mismatch');
  });

  it('releases a failure so a redelivery runs again', async () => {
    const store = new InMemoryIdempotencyStore();
    const handler = vi.fn(() => Result.failure<number>(Err.unexpected('Db.Down', 'down')));
    const first = await processMessage(handler, opts(store));
    expect(first.status === 'executed' && first.result.ok).toBe(false);
    await processMessage(handler, opts(store));
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('answers inFlight while another delivery runs', async () => {
    const store = new InMemoryIdempotencyStore();
    let finish: () => void = () => undefined;
    const first = processMessage(
      () => new Promise<Result<number>>((resolve) => (finish = () => resolve(Result.success(1)))),
      opts(store),
    );
    await new Promise((r) => setTimeout(r, 5));
    const second = await processMessage(() => Result.success(2), opts(store));
    expect(second.status).toBe('inFlight');
    expect(!('result' in second) && second.error.type).toBe(ErrorType.Conflict);
    finish();
    await first;
  });

  it('uses the messaging profile, another profile, or a call retention', async () => {
    const { store, retentions } = recording();
    const idem = createIdempotency({
      store,
      profiles: { messaging: { retentionMs: 3_000 }, slow: { retentionMs: 4_000 } },
    });
    await idem.processMessage(() => Result.success(1), opts(store));
    await idem.processMessage(() => Result.success(1), {
      ...opts(store),
      messageId: 'e2',
      profile: 'slow',
    });
    await idem.processMessage(() => Result.success(1), {
      ...opts(store),
      messageId: 'e3',
      retentionMs: 5_000,
    });
    const plain = createIdempotency({ store, retentionMs: 1_000_000 });
    await plain.processMessage(() => Result.success(1), { ...opts(store), messageId: 'e4' });
    // Without a messaging profile, the instance's retention wins over the 7-day default.
    expect(retentions).toEqual([3_000, 4_000, 5_000, 1_000_000]);
  });

  it('rejects a stored payload that is not a result', async () => {
    const store: IdempotencyStore = {
      reserve: async () => ({ status: 'completed', payload: '{"x":1}' }),
      complete: async () => true,
      release: async () => true,
    };
    await expect(processMessage(() => Result.success(1), opts(store))).rejects.toThrow(
      'not a result',
    );
  });

  it('rejects bad arguments', async () => {
    const store = new InMemoryIdempotencyStore();
    const ok = () => Result.success(1);
    await expect(processMessage(ok, { ...opts(store), scope: undefined as never })).rejects.toThrow(
      'a scope is required',
    );
    await expect(processMessage(ok, { ...opts(store), consumer: '' })).rejects.toThrow(
      'consumer must be',
    );
    await expect(processMessage(ok, { ...opts(store), messageId: 1 as never })).rejects.toThrow(
      'messageId must be',
    );
  });
});
