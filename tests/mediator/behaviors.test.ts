import {
  type AppError,
  DomainError,
  Err,
  ErrorMetadata,
  ErrorType,
} from '../../src/errors/index.js';
import {
  exceptionHandlingBehavior,
  jsonResultSerializer,
  loggingBehavior,
  type MediatorLogLevel,
  type NextHandler,
  type RequestContext,
} from '../../src/mediator/index.js';
import { Result } from '../../src/result/index.js';

const ctx = (signal?: AbortSignal): RequestContext => ({ requestName: 'GetUser', signal });

function nextOf<T>(fn: () => Result<T> | Promise<Result<T>>): NextHandler<unknown, T> {
  return async () => fn();
}

function memoryLogger(disabled: MediatorLogLevel[] = []) {
  const entries: { level: MediatorLogLevel; message: string; props: Record<string, unknown> }[] =
    [];
  return {
    entries,
    log: (level: MediatorLogLevel, message: string, props: Readonly<Record<string, unknown>>) => {
      entries.push({ level, message, props: { ...props } });
    },
    isEnabled: (level: MediatorLogLevel) => !disabled.includes(level),
  };
}

describe('exceptionHandlingBehavior', () => {
  const behavior = exceptionHandlingBehavior();

  it('passes successes and failures through', async () => {
    const failure = Result.failure<number>(Err.notFound('X', 'y'));
    expect(
      await behavior(
        1,
        nextOf(() => Result.success(1)),
        ctx(),
      ),
    ).toEqual(Result.success(1));
    expect(
      await behavior(
        1,
        nextOf(() => failure),
        ctx(),
      ),
    ).toBe(failure);
  });

  it('converts sync and async throws to Err.fromException', async () => {
    const r1 = await behavior(
      1,
      () => {
        throw new TypeError('sync');
      },
      ctx(),
    );
    const r2 = await behavior(
      1,
      nextOf(async () => {
        await Promise.resolve();
        throw new Error('after await');
      }),
      ctx(),
    );
    expect(r1.ok || r1.errors[0]).toMatchObject({
      code: 'TypeError',
      description: 'sync',
      type: ErrorType.Unexpected,
    });
    expect(r2.ok || r2.errors[0]).toMatchObject({ code: 'Error', description: 'after await' });
  });

  it('returns the errors of a thrown DomainError as-is', async () => {
    const errors = [Err.conflict('Order.Shipped', 'shipped'), Err.notFound('Order.X', 'x')];
    const r = await behavior(
      1,
      nextOf(() => {
        throw new DomainError(errors);
      }),
      ctx(),
    );
    expect(r).toEqual({ ok: false, errors });
    const empty = await behavior(
      1,
      nextOf(() => {
        throw new DomainError([]);
      }),
      ctx(),
    );
    expect(empty.ok || empty.errors[0]?.code).toBe('DomainError');
  });

  it('propagates the caller abort even when a DomainError is thrown', async () => {
    const controller = new AbortController();
    const reason = new DomainError(Err.conflict('C', 'c'));
    controller.abort(reason);
    await expect(
      behavior(
        1,
        nextOf(() => {
          throw reason;
        }),
        ctx(controller.signal),
      ),
    ).rejects.toBe(reason);
  });

  it('converts a thrown value String() rejects (no prototype) instead of rejecting', async () => {
    const r = await behavior(
      1,
      nextOf(() => {
        throw Object.create(null);
      }),
      ctx(),
    );
    expect(r.ok || r.errors[0]).toMatchObject({ code: 'Error', description: '[object Object]' });
  });

  it('propagates abort errors', async () => {
    const abort = new DOMException('aborted', 'AbortError');
    await expect(
      behavior(
        1,
        nextOf(() => {
          throw abort;
        }),
        ctx(),
      ),
    ).rejects.toBe(abort);
    const controller = new AbortController();
    const reason = new Error('custom reason');
    controller.abort(reason);
    await expect(
      behavior(
        1,
        nextOf(() => {
          throw reason;
        }),
        ctx(controller.signal),
      ),
    ).rejects.toBe(reason);
  });
});

describe('loggingBehavior', () => {
  it('logs request, response and elapsed time without payloads by default', async () => {
    const logger = memoryLogger();
    let t = 0;
    const behavior = loggingBehavior({
      logger,
      now: () => {
        const current = t;
        t += 1500;
        return current;
      },
    });
    await behavior(
      { id: 1 },
      nextOf(() => Result.success('u')),
      ctx(),
    );
    expect(logger.entries.map((e) => e.message)).toEqual([
      'Handling GetUser request',
      'Handled Result response',
      'Request GetUser took 00:00:01.5000000',
    ]);
    expect(logger.entries.every((e) => e.level === 'information')).toBe(true);
    expect(logger.entries[2]?.props).toEqual({ RequestName: 'GetUser', ElapsedTime: 1500 });
  });

  it.each([
    [2_000, '00:00:02'],
    [90_061_000, '1.01:01:01'],
    [-1_500, '-00:00:01.5000000'],
  ])('formats an elapsed time of %d ms as %s', async (elapsed, text) => {
    const logger = memoryLogger();
    const times = [0, elapsed];
    const behavior = loggingBehavior({ logger, now: () => times.shift() ?? 0 });
    await behavior(
      { id: 1 },
      nextOf(() => Result.success('u')),
      ctx(),
    );
    expect(logger.entries.at(-1)?.message).toBe(`Request GetUser took ${text}`);
  });

  it('logs payloads when enabled', async () => {
    const logger = memoryLogger();
    const behavior = loggingBehavior({
      logger,
      logRequest: true,
      logResponse: (req) => (req as { id: number }).id === 1,
      responseName: () => 'User',
    });
    await behavior(
      { id: 1 },
      nextOf(() => Result.success('u')),
      ctx(),
    );
    expect(logger.entries[0]?.message).toBe('Handling GetUser request: {"id":1}');
    expect(logger.entries[1]?.message).toBe('Handled User response: {"ok":true,"value":"u"}');
  });

  it('skips payload logging when information is disabled', async () => {
    const logger = memoryLogger(['information']);
    const result = await loggingBehavior({ logger, logRequest: true, logResponse: true })(
      { id: 1 },
      nextOf(() => Result.success('u')),
      ctx(),
    );
    expect(result).toEqual(Result.success('u'));
    expect(logger.entries).toEqual([]);
  });

  it('never throws when payloads are not JSON-serializable (BigInt, circular)', async () => {
    const logger = memoryLogger();
    const behavior = loggingBehavior({ logger, logRequest: true, logResponse: true });
    const circular: Record<string, unknown> = { name: 'c' };
    circular['self'] = circular;
    const r = await behavior(
      { id: 10n },
      nextOf(() => Result.success(circular)),
      ctx(),
    );
    expect(r.ok).toBe(true);
    expect(logger.entries[0]?.message).toBe('Handling GetUser request: {"id":"10"}');
    expect(logger.entries[1]?.message).toBe('Handled Result response: [object Object]');

    const bare = Object.create(null) as Record<string, unknown>;
    bare['self'] = bare;
    await behavior(
      bare,
      nextOf(() => Result.ok()),
      ctx(),
    );
    expect(logger.entries[3]?.message).toBe('Handling GetUser request: [object Object]');

    const hostile = {
      toJSON() {
        throw new Error('no json');
      },
      [Symbol.toPrimitive]() {
        throw new Error('no primitive');
      },
      get [Symbol.toStringTag](): string {
        throw new Error('no tag');
      },
    };
    await behavior(
      hostile,
      nextOf(() => Result.ok()),
      ctx(),
    );
    expect(logger.entries[6]?.message).toBe('Handling GetUser request: [unserializable]');
  });

  it('a throwing logger never fails the request', async () => {
    const throwingLog = {
      log: () => {
        throw new Error('logger down');
      },
    };
    const r1 = await loggingBehavior({ logger: throwingLog, logRequest: true, logResponse: true })(
      { id: 1 },
      nextOf(() => Result.success('u')),
      ctx(),
    );
    expect(r1).toEqual(Result.success('u'));

    let handled = 0;
    const throwingIsEnabled = {
      log: () => undefined,
      isEnabled: () => {
        throw new Error('isEnabled down');
      },
    };
    const r2 = await loggingBehavior({ logger: throwingIsEnabled, logRequest: true })(
      { id: 1 },
      nextOf(() => {
        handled++;
        return Result.success('v');
      }),
      ctx(),
    );
    expect(r2).toEqual(Result.success('v'));
    expect(handled).toBe(1);
  });

  it('a throwing logger does not swallow the handler error', async () => {
    const throwingLog = {
      log: () => {
        throw new Error('logger down');
      },
    };
    await expect(
      loggingBehavior({ logger: throwingLog })(
        { id: 1 },
        nextOf(() => {
          throw new Error('handler boom');
        }),
        ctx(),
      ),
    ).rejects.toThrow('handler boom');
  });

  it('logs null for a request that JSON cannot represent', async () => {
    const logger = memoryLogger();
    await loggingBehavior({ logger, logRequest: true })(
      undefined,
      nextOf(() => Result.ok()),
      ctx(),
    );
    expect(logger.entries[0]?.message).toBe('Handling GetUser request: null');
  });

  it('logs when the logger does not implement isEnabled', async () => {
    const messages: string[] = [];
    const logger = {
      log: (_level: MediatorLogLevel, message: string) => void messages.push(message),
    };
    await loggingBehavior({ logger, now: () => 0 })(
      1,
      nextOf(() => Result.ok()),
      ctx(),
    );
    expect(messages).toHaveLength(3);
    expect(messages[0]).toBe('Handling GetUser request');
  });

  it('serializes failed results with the AppError wire shape', async () => {
    const logger = memoryLogger();
    const behavior = loggingBehavior({ logger, logResponse: true });
    await behavior(
      1,
      nextOf(() => Result.failure(Err.validation('A', 'b'))),
      ctx(),
    );
    expect(logger.entries[1]?.message).toContain('"code":"A"');
  });

  it('logs nothing after the request when the pipeline throws', async () => {
    const logger = memoryLogger();
    const behavior = loggingBehavior({ logger });
    await expect(
      behavior(
        1,
        nextOf(() => {
          throw new Error('x');
        }),
        ctx(),
      ),
    ).rejects.toThrow('x');
    expect(logger.entries).toHaveLength(1);
  });

  it('skips disabled levels', async () => {
    const logger = memoryLogger(['information']);
    const toJSON = vi.fn(() => ({}));
    await loggingBehavior({ logger, logRequest: true })(
      { toJSON },
      nextOf(() => Result.ok()),
      ctx(),
    );
    expect(logger.entries).toHaveLength(0);
    expect(toJSON).not.toHaveBeenCalled();
  });
});

describe('jsonResultSerializer', () => {
  it('round-trips errors with metadata and type', () => {
    const errors: AppError[] = [
      Err.conflict('A', 'a', ErrorMetadata.fromRecord({ n: 1 })),
      Err.unauthorized('B', 'b'),
    ];
    const r = Result.failureFrom(errors);
    expect(jsonResultSerializer.deserialize(jsonResultSerializer.serialize(r))).toEqual(r);
  });

  it('revives errors as Err.fromJSON does: any key case, ordinals, unknown types', () => {
    const r = jsonResultSerializer.deserialize(
      JSON.stringify({
        ok: false,
        errors: [
          { code: 'A', description: 'a', type: 'Quota', metadata: { n: 1 } },
          { Code: 'B', Description: 'b', Type: 'notfound' },
          { code: 'C', description: 'c', type: 3 },
          { code: 'D', description: 'd', type: 'constructor' },
        ],
      }),
    );
    expect(r).toEqual(
      Result.failureFrom([
        Err.unknown('A', 'a', ErrorMetadata.fromRecord({ n: 1 })),
        Err.notFound('B', 'b'),
        Err.conflict('C', 'c'),
        Err.unknown('D', 'd'),
      ]),
    );
  });

  it('rejects unknown shapes', () => {
    expect(jsonResultSerializer.deserialize('{"ok":false,"errors":[]}')).toBeUndefined();
    expect(jsonResultSerializer.deserialize('{"ok":false,"errors":[{"code":1}]}')).toBeUndefined();
    expect(jsonResultSerializer.deserialize('"text"')).toBeUndefined();
    expect(jsonResultSerializer.deserialize('{"ok":false,"errors":[null]}')).toBeUndefined();
    expect(jsonResultSerializer.deserialize('{"ok":false,"errors":["E"]}')).toBeUndefined();
    expect(
      jsonResultSerializer.deserialize(
        '{"ok":false,"errors":[{"code":"A","description":"a","type":true}]}',
      ),
    ).toBeUndefined();
    expect(
      jsonResultSerializer.deserialize('{"ok":false,"errors":[{"code":"A","description":"a"}]}'),
    ).toBeUndefined();
    expect(() => jsonResultSerializer.deserialize('{bad')).toThrow(SyntaxError);
  });
});
