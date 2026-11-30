import { Err } from '../../src/errors/index.js';
import {
  createOutboxEvent,
  createOutboxEventRegistry,
  createOutboxProcessor,
  InMemoryOutboxStore,
  OUTBOX_LAST_LEASE_ENDED,
  type OutboxEvent,
  type OutboxHandler,
  type OutboxLogger,
  type OutboxProcessor,
  type OutboxProcessorOptions,
  outboxRetryBackoff,
  runOutboxProcessor,
  toOutboxMessages,
} from '../../src/outbox/index.js';
import { Result } from '../../src/result/index.js';
import { createFakeDateTimeProvider } from '../../src/time/index.js';

type Ping = OutboxEvent<'Ping'> & { n: number };

const START = new Date('2026-01-01T00:00:00Z');

async function setup(
  count: number,
  handler: OutboxHandler<Ping>,
  options: Partial<OutboxProcessorOptions<Ping>> = {},
) {
  const clock = createFakeDateTimeProvider(START);
  const store = new InMemoryOutboxStore();
  const registry = createOutboxEventRegistry<Ping>().add('Ping');
  const events = Array.from({ length: count }, (_, i) => {
    clock.advance(1);
    return createOutboxEvent('Ping', { n: i }, clock);
  });
  // Add in reverse so the processor's ordering is what puts them back in order.
  await store.add(toOutboxMessages([...events].reverse(), registry, clock));
  const logs: { level: string; message: string; properties: Record<string, unknown> }[] = [];
  const logger: OutboxLogger = {
    log: (level, message, properties) => logs.push({ level, message, properties }),
  };
  const processor = createOutboxProcessor({
    store,
    registry,
    handler,
    clock,
    jitter: false,
    retryBaseDelayMs: 1_000,
    logger,
    ...options,
  });
  return { clock, store, registry, processor, logs, events };
}

describe('createOutboxProcessor', () => {
  it('handles due messages in occurredAt order and completes them', async () => {
    const seen: number[] = [];
    const { processor, store } = await setup(3, (e, { message }) => {
      seen.push(e.n);
      expect(message.attempts).toBe(1);
      expect(e.occurredAt).toBeInstanceOf(Date);
      return Result.ok();
    });
    expect(processor.batchSize).toBe(50);
    expect(await processor.processBatch()).toBe(3);
    expect(seen).toEqual([0, 1, 2]);
    expect(store.messages().every((m) => m.processedAt !== undefined)).toBe(true);
    expect(await processor.processBatch()).toBe(0);
  });

  it('retries a failure with backoff and the error text', async () => {
    let calls = 0;
    const { processor, store, clock } = await setup(1, async () => {
      calls++;
      return calls === 1 ? Result.failure(Err.failure('Bus.Down', 'Broker down')) : Result.ok();
    });
    await processor.processBatch();
    const [failed] = store.messages();
    expect(failed?.error).toBe('Bus.Down: Broker down');
    expect(failed?.nextAttemptAt.getTime()).toBe(clock.utcNowMs() + 1_000);
    expect(await processor.processBatch()).toBe(0);
    clock.advance(1_000);
    expect(await processor.processBatch()).toBe(1);
    expect(store.messages()[0]?.processedAt).toBeDefined();
    expect(store.messages()[0]?.attempts).toBe(2);
  });

  it('retries a throw, an unknown type and an abort-like error without a caller abort', async () => {
    const thrown: unknown[] = [new Error('boom'), 'plain', new DOMException('x', 'AbortError')];
    const { processor, store, clock, registry } = await setup(3, (e) => {
      throw thrown[e.n];
    });
    await store.add([
      {
        id: 'unknown',
        type: 'Other',
        content: '{}',
        occurredAt: new Date(0),
        nextAttemptAt: new Date(0),
      },
    ]);
    expect(registry.has('Other')).toBe(false);
    await processor.processBatch();
    expect(store.messages().map((m) => m.error)).toEqual([
      'AbortError',
      'Thrown string',
      'Error',
      "Outbox.UnknownEventType: Outbox event type 'Other' is not registered.",
    ]);
    expect(store.messages().every((m) => m.nextAttemptAt.getTime() > clock.utcNowMs())).toBe(true);
  });

  it('dead-letters on the last attempt and logs it', async () => {
    const { processor, store, clock, logs } = await setup(
      1,
      () => Result.failure(Err.failure('X', 'no')),
      { maxAttempts: 2, retryDelay: (attempt) => attempt * 10 },
    );
    await processor.processBatch();
    expect(store.messages()[0]?.nextAttemptAt.getTime()).toBe(clock.utcNowMs() + 10);
    clock.advance(10);
    await processor.processBatch();
    const [dead] = store.messages();
    expect(dead?.deadLetteredAt).toBeDefined();
    expect(dead?.error).toBe('X: no');
    expect(logs.map((l) => l.message)).toEqual(['Outbox message dead-lettered']);
    clock.advance(1_000_000);
    expect(await processor.processBatch()).toBe(0);
  });

  it('dead-letters a message whose last attempt ended without a result', async () => {
    const handler = vi.fn(() => Result.ok());
    const { processor, store, clock } = await setup(1, handler, {
      maxAttempts: 1,
      leaseMs: 100,
    });
    await store.claim({
      token: 'crashed',
      batchSize: 1,
      now: clock.utcNow(),
      leaseUntil: new Date(clock.utcNowMs() + 100),
    });
    clock.advance(100);
    expect(await processor.processBatch()).toBe(1);
    expect(handler).not.toHaveBeenCalled();
    expect(store.messages()[0]?.error).toBe(OUTBOX_LAST_LEASE_ENDED);
    expect(store.messages()[0]?.deadLetteredAt).toBeDefined();
  });

  it('releases the rest of the batch when the lease ends', async () => {
    let clockRef: { advance(ms: number): void } | undefined;
    const { processor, store, logs, clock } = await setup(
      3,
      () => {
        clockRef?.advance(100);
        return Result.ok();
      },
      { leaseMs: 100 },
    );
    clockRef = clock;
    expect(await processor.processBatch()).toBe(3);
    const [first, second, third] = store.messages().reverse();
    expect(first?.processedAt).toBeDefined();
    expect(second?.processedAt).toBeUndefined();
    expect(second?.attempts).toBe(0);
    expect(second?.claimToken).toBeUndefined();
    expect(third?.attempts).toBe(0);
    expect(logs[0]).toMatchObject({ level: 'warning', properties: { released: 2 } });
  });

  it('warns when the lease was lost and skips logs a logger turns off', async () => {
    const { store, registry, clock } = await setup(1, () => Result.ok());
    const logs: string[] = [];
    const processor = createOutboxProcessor({
      store: { ...wrap(store), complete: async () => false },
      registry,
      clock,
      handler: () => Result.ok(),
      logger: { log: (_l, message) => logs.push(message) },
    });
    await processor.processBatch();
    expect(logs).toEqual(['Outbox message lease lost']);
    const quiet: string[] = [];
    clock.advance(1_000_000);
    await createOutboxProcessor({
      store: { ...wrap(store), complete: async () => false },
      registry,
      clock,
      handler: () => Result.ok(),
      logger: { log: (_l, message) => quiet.push(message), isEnabled: () => false },
    }).processBatch();
    expect(quiet).toEqual([]);
    const fenced: string[] = [];
    await store.add([
      { id: 'late', type: 'Ping', content: '{}', occurredAt: START, nextAttemptAt: START },
    ]);
    await createOutboxProcessor({
      store: { ...wrap(store), deadLetter: async () => false },
      registry,
      clock,
      maxAttempts: 1,
      handler: () => Result.failure(Err.failure('X', 'x')),
      logger: { log: (_l, message) => fenced.push(message) },
    }).processBatch();
    expect(fenced).toEqual(['Outbox message lease lost']);
  });

  it('cuts the error text at maxErrorLength', async () => {
    const { processor, store } = await setup(
      2,
      (e) => {
        throw e.n === 0 ? 'x'.repeat(10) : 'y'.repeat(11);
      },
      { maxErrorLength: 10, describeError: String },
    );
    await processor.processBatch();
    expect(
      store
        .messages()
        .map((m) => m.error)
        .sort(),
    ).toEqual(['xxxxxxxxxx', 'yyyyyyyyyy']);
  });

  it('rejects a caller abort and records nothing', async () => {
    const controller = new AbortController();
    const reason = new Error('stop');
    const { processor, store } = await setup(2, () => {
      controller.abort(reason);
      return Result.ok();
    });
    await expect(processor.processBatch({ signal: controller.signal })).rejects.toBe(reason);
    const [second, first] = store.messages();
    for (const m of [first, second]) {
      expect(m?.processedAt).toBeUndefined();
      expect(m?.error).toBeUndefined();
    }
    expect(first?.attempts).toBe(1);
    expect(first?.claimToken).toBeDefined();
    // The unstarted message is released with its attempt back.
    expect(second?.attempts).toBe(0);
    expect(second?.claimToken).toBeUndefined();
    await expect(processor.processBatch({ signal: controller.signal })).rejects.toBe(reason);
  });

  it('runs the handler for an unstarted message after a mid-batch abort on its last attempt', async () => {
    const controller = new AbortController();
    const seen: number[] = [];
    const { processor, store, clock } = await setup(
      2,
      (e) => {
        seen.push(e.n);
        if (e.n === 0) controller.abort(new Error('stop'));
        return Result.ok();
      },
      { maxAttempts: 1, leaseMs: 100 },
    );
    await expect(processor.processBatch({ signal: controller.signal })).rejects.toThrow('stop');
    clock.advance(100);
    expect(await processor.processBatch()).toBe(2);
    expect(seen).toEqual([0, 1]);
    const [second, first] = store.messages();
    expect(first?.error).toBe(OUTBOX_LAST_LEASE_ENDED);
    expect(second?.processedAt).toBeDefined();
    expect(second?.deadLetteredAt).toBeUndefined();
  });

  it('releases unstarted messages when a store write throws', async () => {
    const { store, registry, clock } = await setup(3, () => Result.ok());
    const boom = new Error('db down');
    const processor = createOutboxProcessor({
      store: {
        ...wrap(store),
        complete: async () => Promise.reject(boom),
        release: async () => Promise.reject(new Error('ignored')),
      },
      registry,
      clock,
      handler: () => Result.ok(),
    });
    // A release that throws is ignored: the store error is what rejects.
    await expect(processor.processBatch()).rejects.toBe(boom);
    clock.advance(1_000_000);
    const released = vi.spyOn(store, 'release');
    const second = createOutboxProcessor({
      store: { ...wrap(store), complete: async () => Promise.reject(boom) },
      registry,
      clock,
      handler: () => Result.ok(),
    });
    await expect(second.processBatch()).rejects.toBe(boom);
    expect(released).toHaveBeenCalledTimes(1);
    const free = store.messages().filter((m) => m.claimToken === undefined);
    expect(free.map((m) => m.attempts)).toEqual([1, 1]);
  });

  it('falls back to the default backoff when retryDelay returns an invalid delay', async () => {
    for (const bad of [Number.NaN, -1, Infinity]) {
      const { processor, store, clock, logs } = await setup(
        1,
        () => Result.failure(Err.failure('X', 'x')),
        { retryDelay: () => bad },
      );
      await processor.processBatch();
      expect(store.messages()[0]?.nextAttemptAt.getTime()).toBe(clock.utcNowMs() + 1_000);
      expect(logs.map((l) => l.message)).toEqual([
        'Outbox retryDelay returned an invalid delay; used the default backoff',
      ]);
    }
  });

  it('stores only the error name of a throw unless describeError says otherwise', async () => {
    const { processor, store } = await setup(
      1,
      () => {
        throw new TypeError('connect to db.internal:5432 failed');
      },
      { describeError: (e) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e)) },
    );
    await processor.processBatch();
    expect(store.messages()[0]?.error).toBe('TypeError: connect to db.internal:5432 failed');
  });

  it('rejects a caller abort thrown by the handler', async () => {
    const controller = new AbortController();
    const { processor, store } = await setup(1, (_e, { signal }) => {
      controller.abort();
      throw signal?.reason;
    });
    await expect(processor.processBatch({ signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(store.messages()[0]?.error).toBeUndefined();
  });

  it('checks its options', () => {
    const base = {
      store: new InMemoryOutboxStore(),
      registry: createOutboxEventRegistry(),
      handler: () => Result.ok(),
    };
    expect(() => createOutboxProcessor({ ...base, batchSize: 0 })).toThrow(RangeError);
    expect(() => createOutboxProcessor({ ...base, maxAttempts: 1.5 })).toThrow(
      'maxAttempts must be an integer >= 1.',
    );
    expect(() => createOutboxProcessor({ ...base, leaseMs: Number.NaN })).toThrow(RangeError);
    expect(() => createOutboxProcessor({ ...base, retryMaxDelayMs: Infinity })).toThrow(
      'retryMaxDelayMs must be a number >= 0.',
    );
  });
});

function wrap(store: InMemoryOutboxStore) {
  return {
    add: store.add.bind(store),
    claim: store.claim.bind(store),
    complete: store.complete.bind(store),
    retry: store.retry.bind(store),
    deadLetter: store.deadLetter.bind(store),
    release: store.release.bind(store),
  };
}

describe('outboxRetryBackoff', () => {
  afterEach(() => vi.restoreAllMocks());

  it('doubles from the base and caps at the maximum', () => {
    expect([1, 2, 3, 4].map((a) => outboxRetryBackoff(a, 100, 500))).toEqual([100, 200, 400, 500]);
    expect(outboxRetryBackoff(0, 100, 500)).toBe(100);
    expect(outboxRetryBackoff(5_000, 100, 500)).toBe(500);
  });

  it('scales by a jitter factor in [0.75, 1.25) and caps again', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(outboxRetryBackoff(1, 100, 500, true)).toBe(75);
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    expect(outboxRetryBackoff(3, 100, 500, true)).toBe(499);
    expect(outboxRetryBackoff(4, 100, 500, true)).toBe(500);
  });

  it('uses jitter by default in the processor', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { processor, store, clock } = await setup(
      1,
      () => Result.failure(Err.failure('X', 'x')),
      {
        jitter: undefined,
      },
    );
    await processor.processBatch();
    expect(store.messages()[0]?.nextAttemptAt.getTime()).toBe(clock.utcNowMs() + 750);
  });
});

describe('runOutboxProcessor', () => {
  const fake = (batchSize: number, run: (call: number) => Promise<number>): OutboxProcessor => {
    let call = 0;
    return { batchSize, processBatch: () => run(++call) };
  };

  it('runs a full batch again at once and polls after a short one until aborted', async () => {
    const controller = new AbortController();
    const calls: number[] = [];
    const started = Date.now();
    const processor = fake(2, async (call) => {
      calls.push(call);
      if (call === 3) controller.abort(new Error('stop'));
      return call === 1 ? 2 : 0;
    });
    await expect(
      runOutboxProcessor(processor, { pollingIntervalMs: 1, signal: controller.signal }),
    ).rejects.toThrow('stop');
    expect(calls).toEqual([1, 2, 3]);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('reports batch errors and goes on, or stops without onBatchError', async () => {
    const controller = new AbortController();
    const errors: unknown[] = [];
    const boom = new Error('db down');
    await expect(
      runOutboxProcessor(
        fake(1, async (call) => {
          if (call === 1) throw boom;
          controller.abort();
          throw controller.signal.reason;
        }),
        { pollingIntervalMs: 1, signal: controller.signal, onBatchError: (e) => errors.push(e) },
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(errors).toEqual([boom]);
    await expect(runOutboxProcessor(fake(1, async () => Promise.reject(boom)))).rejects.toBe(boom);
  });

  it('stops while waiting and rejects an aborted signal at once', async () => {
    const controller = new AbortController();
    const waiting = runOutboxProcessor(
      fake(5, async () => 0),
      {
        pollingIntervalMs: 60_000,
        signal: controller.signal,
      },
    );
    setTimeout(() => controller.abort(new Error('later')), 5);
    await expect(waiting).rejects.toThrow('later');
    await expect(
      runOutboxProcessor(
        fake(5, async () => 0),
        { signal: controller.signal },
      ),
    ).rejects.toThrow('later');
    await expect(
      runOutboxProcessor(
        fake(1, async () => 0),
        { pollingIntervalMs: -1 },
      ),
    ).rejects.toThrow(RangeError);
  });

  it('uses the default polling interval', async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const run = runOutboxProcessor(
        fake(5, async () => 0),
        { signal: controller.signal },
      );
      const settled = expect(run).rejects.toThrow('done');
      await vi.advanceTimersByTimeAsync(4_999);
      controller.abort(new Error('done'));
      await settled;
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects when the batch aborts the signal and returns', async () => {
    const controller = new AbortController();
    await expect(
      runOutboxProcessor(
        fake(5, async () => {
          controller.abort(new Error('mid'));
          return 0;
        }),
        { signal: controller.signal },
      ),
    ).rejects.toThrow('mid');
  });
});
