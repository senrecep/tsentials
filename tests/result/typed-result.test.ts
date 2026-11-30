import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { Eq } from '../../src/eq/index.js';
import type { AppError, ConflictError, NotFoundError } from '../../src/errors/index.js';
import { Err } from '../../src/errors/index.js';
import { Result, TypedResult, TypedResultUnwrapError } from '../../src/result/index.js';

type OutOfStock = { readonly type: 'OutOfStock'; readonly sku: string };
type Closed = { readonly type: 'Closed' };
type OrderError = OutOfStock | Closed;

const outOfStock: OutOfStock = { type: 'OutOfStock', sku: 'A-1' };
const closed: Closed = { type: 'Closed' };
const ok = (n: number): TypedResult<number, OrderError> => TypedResult.success(n);
const fail = (e: OrderError): TypedResult<number, OrderError> => TypedResult.failure(e);

describe('TypedResult create and inspect', () => {
  it('creates frozen successes and failures', () => {
    const s = ok(1);
    const f = fail(closed);
    expect(s).toEqual({ ok: true, value: 1 });
    expect(f).toEqual({ ok: false, error: closed });
    expect(Object.isFrozen(s)).toBe(true);
    expect(Object.isFrozen(f)).toBe(true);
    expect(TypedResult.isSuccess(s)).toBe(true);
    expect(TypedResult.isFailure(s)).toBe(false);
    expect(TypedResult.isFailure(f)).toBe(true);
  });

  it('is and getError match the error type', () => {
    const f = fail(outOfStock);
    expect(TypedResult.is(f, 'OutOfStock')).toBe(true);
    expect(TypedResult.is(f, 'Closed')).toBe(false);
    expect(TypedResult.is(ok(1), 'Closed')).toBe(false);
    expect(TypedResult.getError(f, 'OutOfStock')?.sku).toBe('A-1');
    expect(TypedResult.getError(f, 'Closed')).toBeUndefined();
    expect(TypedResult.getError(ok(1), 'Closed')).toBeUndefined();
    if (TypedResult.is(f, 'OutOfStock')) expectTypeOf(f.error).toEqualTypeOf<OutOfStock>();
    expectTypeOf(TypedResult.getError(f, 'Closed')).toEqualTypeOf<Closed | undefined>();
  });

  it('match calls the handler of the error type', () => {
    const handlers = {
      ok: (n: number) => `ok ${n}`,
      OutOfStock: (e: OutOfStock) => `out ${e.sku}`,
      Closed: () => 'closed',
    };
    expect(TypedResult.match(ok(2), handlers)).toBe('ok 2');
    expect(TypedResult.match(fail(outOfStock), handlers)).toBe('out A-1');
    expect(TypedResult.match(fail(closed), handlers)).toBe('closed');
  });

  it('match is exhaustive at compile time', () => {
    const r = fail(closed);
    // @ts-expect-error the Closed handler is missing
    expect(() => TypedResult.match(r, { ok: () => 1, OutOfStock: () => 2 })).toThrow(TypeError);
  });

  it('match throws a TypeError for a type with no own handler', () => {
    const odd = TypedResult.failure<{ type: string }>({ type: 'toString' });
    expect(() => TypedResult.match(odd, { ok: () => 1 } as never)).toThrow(
      "TypedResult.match has no handler for error type 'toString'.",
    );
    const notFn = TypedResult.failure<{ type: 'X' }>({ type: 'X' });
    expect(() => TypedResult.match(notFn, { ok: () => 1, X: 5 } as never)).toThrow(TypeError);
  });
});

describe('TypedResult pipeline', () => {
  it('map, then and ensure', () => {
    expect(TypedResult.map(ok(2), (n) => n * 2)).toEqual({ ok: true, value: 4 });
    expect(TypedResult.map(fail(closed), (n) => n * 2)).toEqual({ ok: false, error: closed });

    const step = (n: number): TypedResult<string, NotFoundError> =>
      n > 0 ? TypedResult.success(String(n)) : TypedResult.failure(Err.notFound('N.Missing'));
    const chained = TypedResult.then(ok(3), step);
    expectTypeOf(chained).toEqualTypeOf<TypedResult<string, OrderError | NotFoundError>>();
    expect(chained).toEqual({ ok: true, value: '3' });
    expect(TypedResult.then(fail(closed), step)).toEqual({ ok: false, error: closed });

    const tooBig = { type: 'TooBig' as const };
    expect(TypedResult.ensure(ok(1), (n) => n < 5, tooBig)).toEqual({ ok: true, value: 1 });
    expect(TypedResult.ensure(ok(9), (n) => n < 5, tooBig)).toEqual({ ok: false, error: tooBig });
    const factory = vi.fn((n: number) => ({ type: 'TooBig' as const, n }));
    expect(TypedResult.ensure(ok(9), (n) => n < 5, factory)).toEqual({
      ok: false,
      error: { type: 'TooBig', n: 9 },
    });
    expect(TypedResult.ensure(fail(closed), () => false, factory)).toEqual({
      ok: false,
      error: closed,
    });
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('mapError, tap and tapError', () => {
    const mapped = TypedResult.mapError(fail(closed), () => ({ type: 'Other' as const }));
    expect(mapped).toEqual({ ok: false, error: { type: 'Other' } });
    expect(TypedResult.mapError(ok(1), () => ({ type: 'Other' as const }))).toEqual({
      ok: true,
      value: 1,
    });
    const seen: unknown[] = [];
    TypedResult.tap(ok(1), (v) => seen.push(v));
    TypedResult.tap(fail(closed), (v) => seen.push(v));
    TypedResult.tapError(fail(closed), (e) => seen.push(e));
    TypedResult.tapError(ok(1), (e) => seen.push(e));
    expect(seen).toEqual([1, closed]);
  });

  it('recover handles one kind and narrows the error union', () => {
    const r = TypedResult.recover(fail(closed), 'Closed', () => TypedResult.success('reopened'));
    expectTypeOf(r).toEqualTypeOf<TypedResult<number | string, OutOfStock>>();
    expect(r).toEqual({ ok: true, value: 'reopened' });
    const still = TypedResult.recover(fail(outOfStock), 'Closed', () => TypedResult.success(0));
    expect(still).toEqual({ ok: false, error: outOfStock });
    expect(TypedResult.recover(ok(1), 'Closed', () => TypedResult.success(0))).toEqual({
      ok: true,
      value: 1,
    });
    const swapped = TypedResult.recover(fail(outOfStock), 'OutOfStock', (e) =>
      TypedResult.failure({ type: 'Backorder' as const, sku: e.sku }),
    );
    expectTypeOf(swapped).toEqualTypeOf<
      TypedResult<number, Closed | { type: 'Backorder'; sku: string }>
    >();
    expect(swapped).toEqual({ ok: false, error: { type: 'Backorder', sku: 'A-1' } });
  });

  it('recover keeps every kind when the type is a union or wide', () => {
    const k = 'Closed' as 'Closed' | 'OutOfStock';
    const byUnion = TypedResult.recover(fail(outOfStock), k, () => TypedResult.success(0));
    expectTypeOf(byUnion).toEqualTypeOf<TypedResult<number, OrderError>>();
    expect(byUnion).toEqual({ ok: false, error: outOfStock });
    // @ts-expect-error a union type does not remove the kinds
    const _none: TypedResult<number, never> = byUnion;
    const app: TypedResult<number, AppError> = TypedResult.failure(Err.conflict('C', 'c'));
    const wide = TypedResult.recover(app, 'NotFound' as AppError['type'], () =>
      TypedResult.success(1),
    );
    expectTypeOf(wide).toEqualTypeOf<TypedResult<number, AppError>>();
    type Wide = { readonly type: string; readonly x: number };
    const w: TypedResult<number, Wide> = TypedResult.failure({ type: 'Foo', x: 1 });
    expectTypeOf(
      TypedResult.recover(w, 'Foo' as string, () => TypedResult.success(0)),
    ).toEqualTypeOf<TypedResult<number, Wide>>();
  });

  it('match needs literal error types', () => {
    type Wide = { readonly type: string; readonly x: number };
    const w: TypedResult<number, Wide> = TypedResult.failure({ type: 'Foo', x: 1 });
    // @ts-expect-error a wide type: string makes the handlers an index signature
    expect(TypedResult.match(w, { ok: (v) => v, Foo: (e) => e.x })).toBe(1);
  });

  it('try catches only the errors the guard accepts', () => {
    class Stock extends Error {
      constructor(readonly sku: string) {
        super('out of stock');
      }
    }
    const isStock = (e: unknown): e is Stock => e instanceof Stock;
    const toError = (e: Stock): OutOfStock => ({ type: 'OutOfStock', sku: e.sku });
    expect(TypedResult.try(() => 1, isStock, toError)).toEqual({ ok: true, value: 1 });
    const caught = TypedResult.try(
      () => {
        throw new Stock('B-2');
      },
      isStock,
      toError,
    );
    expectTypeOf(caught).toEqualTypeOf<TypedResult<never, OutOfStock>>();
    expect(caught).toEqual({ ok: false, error: { type: 'OutOfStock', sku: 'B-2' } });
    const boom = new Error('boom');
    expect(() =>
      TypedResult.try(
        () => {
          throw boom;
        },
        isStock,
        toError,
      ),
    ).toThrow(boom);

    const isClosed = (e: unknown): e is Closed =>
      typeof e === 'object' && e !== null && (e as Closed).type === 'Closed';
    expect(
      TypedResult.try(() => {
        throw closed;
      }, isClosed),
    ).toEqual({ ok: false, error: closed });
  });

  it('unwrap and unwrapOr', () => {
    expect(TypedResult.unwrap(ok(1))).toBe(1);
    expect(TypedResult.unwrapOr(ok(1), 0)).toBe(1);
    expect(TypedResult.unwrapOr(fail(closed), 0)).toBe(0);
    try {
      TypedResult.unwrap(fail(outOfStock));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(TypedResultUnwrapError);
      expect((e as TypedResultUnwrapError).error).toBe(outOfStock);
      expect((e as Error).name).toBe('TypedResultUnwrapError');
      expect((e as Error).message).toBe(
        'Cannot unwrap a failed TypedResult. Error type: OutOfStock',
      );
    }
  });
});

describe('TypedResult combine', () => {
  it('combine, sequence and traverse stop at the first error', () => {
    const name: TypedResult<string, Closed> = TypedResult.success('a');
    const both = TypedResult.combine(ok(1), name);
    expectTypeOf(both).toEqualTypeOf<TypedResult<[number, string], OrderError | Closed>>();
    expect(both).toEqual({ ok: true, value: [1, 'a'] });
    expect(TypedResult.combine(fail(outOfStock), fail(closed))).toEqual({
      ok: false,
      error: outOfStock,
    });
    expect(TypedResult.sequence([ok(1), ok(2)])).toEqual({ ok: true, value: [1, 2] });
    expect(TypedResult.sequence([ok(1), fail(closed), fail(outOfStock)])).toEqual({
      ok: false,
      error: closed,
    });
    const fn = vi.fn((n: number) => (n === 2 ? fail(closed) : ok(n * 10)));
    expect(TypedResult.traverse([1, 3], fn)).toEqual({ ok: true, value: [10, 30] });
    expect(TypedResult.traverse([1, 2, 3], fn)).toEqual({ ok: false, error: closed });
    expect(fn).toHaveBeenCalledTimes(4);
    expect(fn).toHaveBeenLastCalledWith(2, 1);
  });

  it('partition keeps every value and error', () => {
    expect(TypedResult.partition([ok(1), fail(closed), ok(2), fail(outOfStock)])).toEqual({
      values: [1, 2],
      errors: [closed, outOfStock],
    });
  });
});

describe('TypedResult async', () => {
  it('thenAsync and mapAsync', async () => {
    expect(await TypedResult.thenAsync(ok(1), async (n) => ok(n + 1))).toEqual({
      ok: true,
      value: 2,
    });
    expect(await TypedResult.thenAsync(fail(closed), async (n) => ok(n))).toEqual({
      ok: false,
      error: closed,
    });
    expect(await TypedResult.mapAsync(ok(1), async (n) => `${n}`)).toEqual({
      ok: true,
      value: '1',
    });
    expect(await TypedResult.mapAsync(fail(closed), async (n) => n)).toEqual({
      ok: false,
      error: closed,
    });
  });

  it('traverseAsync keeps order and runs one at a time by default', async () => {
    let running = 0;
    let max = 0;
    const r = await TypedResult.traverseAsync([3, 1, 2], async (n) => {
      running++;
      max = Math.max(max, running);
      await new Promise((resolve) => setTimeout(resolve, n));
      running--;
      return ok(n);
    });
    expect(r).toEqual({ ok: true, value: [3, 1, 2] });
    expect(max).toBe(1);
    expect(await TypedResult.traverseAsync([], async () => ok(1))).toEqual({
      ok: true,
      value: [],
    });
  });

  it('traverseAsync stops starting work after the first failure', async () => {
    const started: number[] = [];
    const r = await TypedResult.traverseAsync([1, 2, 3, 4], async (n) => {
      started.push(n);
      return n === 2 ? fail(closed) : ok(n);
    });
    expect(r).toEqual({ ok: false, error: closed });
    expect(started).toEqual([1, 2]);
  });

  it('traverseAsync with concurrency answers the earliest failure', async () => {
    const started: number[] = [];
    const r = await TypedResult.traverseAsync(
      [1, 2, 3, 4, 5],
      async (n) => {
        started.push(n);
        await new Promise((resolve) => setTimeout(resolve, n === 1 ? 20 : 1));
        if (n === 1) return fail(outOfStock);
        return n === 2 ? fail(closed) : ok(n);
      },
      { concurrency: 2 },
    );
    expect(r).toEqual({ ok: false, error: outOfStock });
    expect(started).toEqual([1, 2]);
    expect(
      await TypedResult.traverseAsync([1, 2, 3], async (n) => ok(n), {
        concurrency: Number.POSITIVE_INFINITY,
      }),
    ).toEqual({ ok: true, value: [1, 2, 3] });
  });

  it('traverseAsync rejects a bad concurrency', async () => {
    await expect(
      TypedResult.traverseAsync([1], async () => ok(1), { concurrency: 0 }),
    ).rejects.toThrow(RangeError);
  });

  it('traverseAsync rejects with the first throw', async () => {
    const boom = new Error('boom');
    const started: number[] = [];
    await expect(
      TypedResult.traverseAsync(
        [1, 2, 3, 4],
        async (n) => {
          started.push(n);
          await new Promise((resolve) => setTimeout(resolve, 1));
          if (n <= 2) throw n === 1 ? boom : new Error('second');
          return ok(n);
        },
        { concurrency: 2 },
      ),
    ).rejects.toBe(boom);
    expect(started).toEqual([1, 2]);
  });

  it('traverseAsync rejects with the caller abort reason and passes the signal', async () => {
    const controller = new AbortController();
    const reason = new Error('stop');
    const signals: (AbortSignal | undefined)[] = [];
    const p = TypedResult.traverseAsync(
      [1, 2, 3],
      async (n, signal) => {
        signals.push(signal);
        if (n === 1) controller.abort(reason);
        return ok(n);
      },
      { signal: controller.signal },
    );
    await expect(p).rejects.toBe(reason);
    expect(signals).toEqual([controller.signal]);
  });
});

describe('TypedResult toResult', () => {
  it('keeps an AppError as is', () => {
    const err = Err.notFound('User.NotFound', 'No user');
    const r: TypedResult<number, NotFoundError | ConflictError> = TypedResult.failure(err);
    const converted = TypedResult.toResult(r);
    expect(converted.ok).toBe(false);
    if (!converted.ok) expect(converted.errors[0]).toBe(err);
    expect(TypedResult.toResult(TypedResult.success(1))).toEqual(Result.success(1));
  });

  it('maps other errors with toAppError', () => {
    const converted = TypedResult.toResult(fail(outOfStock), (e) =>
      Err.conflict(`Order.${e.type}`, 'Order cannot proceed'),
    );
    expect(Result.firstError(converted).code).toBe('Order.OutOfStock');
    expect(TypedResult.toResult(ok(1), () => Err.failure())).toEqual(Result.success(1));
  });

  it('needs toAppError for a non-AppError error', () => {
    // @ts-expect-error OrderError is not an AppError
    expect(() => TypedResult.toResult(fail(closed))).toThrow(
      "TypedResult.toResult needs toAppError for the error type 'Closed'.",
    );
  });
});

describe('TypedResult JSON envelope', () => {
  const decodeNumber = (v: unknown): Result<number> =>
    typeof v === 'number' ? Result.success(v) : Result.failure(Err.validation('Num', 'number'));
  const cases = {
    Success: decodeNumber,
    ClosedError: () => Result.success(closed),
    OutOfStockError: (v: unknown) =>
      typeof v === 'object' && v !== null && typeof (v as OutOfStock).sku === 'string'
        ? Result.success<OutOfStock>({ type: 'OutOfStock', sku: (v as OutOfStock).sku })
        : Result.failure<OutOfStock>(Err.validation('Sku', 'sku')),
  };

  it('writes the envelope', () => {
    expect(TypedResult.toJSON(ok(5))).toEqual({ case: 'Success', value: 5 });
    expect(TypedResult.toJSON(fail(closed))).toEqual({ case: 'ClosedError', value: closed });
    expect(TypedResult.toJSON(fail(closed), (e) => e.type)).toEqual({
      case: 'Closed',
      value: closed,
    });
    const err = Err.notFound('User.NotFound', 'No user', new Map([['id', 1]]));
    expect(TypedResult.toJSON(TypedResult.failure(err))).toEqual({
      case: 'NotFoundError',
      value: Err.toJSON(err),
    });
  });

  it('round-trips through JSON text', () => {
    for (const r of [ok(5), fail(closed), fail(outOfStock)]) {
      const text = JSON.stringify(TypedResult.toJSON(r));
      const back = TypedResult.fromJSON<number, OrderError>(JSON.parse(text), cases);
      expect(back).toEqual(Result.success(r));
    }
  });

  it('round-trips an AppError decoded with Err.fromJSON', () => {
    const err = Err.notFound('User.NotFound', 'No user');
    const r: TypedResult<number, NotFoundError> = TypedResult.failure(err);
    const json = JSON.parse(JSON.stringify(TypedResult.toJSON(r)));
    const back = TypedResult.fromJSON<number, NotFoundError>(json, {
      Success: decodeNumber,
      NotFoundError: (v) =>
        Result.ensure(
          Err.fromJSON(v),
          (e) => e.type === 'NotFound',
          Err.validation('Bad', 'bad'),
        ) as Result<NotFoundError>,
    });
    expect(back.ok).toBe(true);
    if (back.ok) expect(TypedResult.equals(back.value, r)).toBe(true);
  });

  it('rejects bad shapes with TypedResult.InvalidJson', () => {
    for (const json of [
      null,
      3,
      [],
      {},
      { case: 'Success' },
      { case: 'Success', value: 1, extra: 1 },
      { kind: 'Success', value: 1 },
      { case: 1, value: 1 },
    ]) {
      expect(Result.firstError(TypedResult.fromJSON(json, cases)).code).toBe(
        'TypedResult.InvalidJson',
      );
    }
    // JSON.stringify drops an undefined value.
    const undef = JSON.parse(JSON.stringify(TypedResult.toJSON(TypedResult.success(undefined))));
    expect(Result.firstError(TypedResult.fromJSON(undef, cases)).code).toBe(
      'TypedResult.InvalidJson',
    );
  });

  it('rejects an unknown case and returns decoder failures', () => {
    for (const name of ['Nope', 'toString', '__proto__']) {
      const r = TypedResult.fromJSON(JSON.parse(`{"case":"${name}","value":1}`), cases);
      expect(Result.firstError(r).code).toBe('TypedResult.UnknownCase');
      expect(Result.firstError(r).type).toBe('Validation');
    }
    expect(
      Result.firstError(
        TypedResult.fromJSON({ case: 'X', value: 1 }, { Success: decodeNumber, X: 1 } as never),
      ).code,
    ).toBe('TypedResult.UnknownCase');
    expect(
      Result.firstError(TypedResult.fromJSON({ case: 'Success', value: 'x' }, cases)).code,
    ).toBe('Num');
    for (const decoded of [5, null, { type: 1 }, {}]) {
      const r = TypedResult.fromJSON<number, OrderError>(
        { case: 'ClosedError', value: 1 },
        { Success: decodeNumber, ClosedError: () => Result.success(decoded) as Result<number> },
      );
      expect(Result.firstError(r).code).toBe('TypedResult.InvalidJson');
    }
  });
});

describe('TypedResult.equals', () => {
  it('compares values and errors', () => {
    expect(TypedResult.equals(ok(1), ok(1))).toBe(true);
    expect(TypedResult.equals(ok(1), ok(2))).toBe(false);
    expect(TypedResult.equals(ok(1), fail(closed))).toBe(false);
    expect(TypedResult.equals(fail(closed), ok(1))).toBe(false);
    expect(TypedResult.equals(fail(closed), fail(closed))).toBe(true);
    expect(TypedResult.equals(fail(closed), fail({ type: 'Closed' }))).toBe(false);
    expect(
      TypedResult.equals(fail(closed), fail({ type: 'Closed' }), {
        error: { equals: (a, b) => a.type === b.type },
      }),
    ).toBe(true);
    const a = TypedResult.success<{ n: number }, Closed>({ n: 1 });
    const b = TypedResult.success<{ n: number }, Closed>({ n: 1 });
    expect(TypedResult.equals(a, b)).toBe(false);
    expect(TypedResult.equals(a, b, { value: Eq.contramap(Eq.number, (x) => x.n) })).toBe(true);
  });

  it('uses Err.equals for AppErrors', () => {
    const x: TypedResult<number, AppError> = TypedResult.failure(Err.notFound('A', 'a'));
    const y: TypedResult<number, AppError> = TypedResult.failure(Err.notFound('A', 'a'));
    const z: TypedResult<number, AppError> = TypedResult.failure(Err.notFound('B', 'b'));
    expect(TypedResult.equals(x, y)).toBe(true);
    expect(TypedResult.equals(x, z)).toBe(false);
    const mixed: TypedResult<number, AppError | Closed> = TypedResult.failure(closed);
    expect(TypedResult.equals(x as TypedResult<number, AppError | Closed>, mixed)).toBe(false);
  });
});

describe('TypedResult types', () => {
  it('narrows a plain AppError error by type', () => {
    const r: TypedResult<number, AppError> = TypedResult.failure(Err.notFound());
    expectTypeOf(TypedResult.getError(r, 'NotFound')).toEqualTypeOf<
      (AppError & { readonly type: 'NotFound' }) | undefined
    >();
    expect(TypedResult.getError(r, 'NotFound')?.code).toBe('NotFound');
  });

  it('narrows an AppError union and keeps match exhaustive', () => {
    const r: TypedResult<number, NotFoundError | ConflictError> = TypedResult.failure(
      Err.conflict('C', 'c'),
    );
    expectTypeOf(TypedResult.getError(r, 'Conflict')).toEqualTypeOf<ConflictError | undefined>();
    const status = TypedResult.match(r, {
      ok: () => 200,
      NotFound: () => 404,
      Conflict: (e) => (e.code === 'C' ? 409 : 500),
    });
    expect(status).toBe(409);
    // @ts-expect-error 'Validation' is not a member of the error union
    TypedResult.is(r, 'Validation');
  });
});
