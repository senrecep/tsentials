import { describe, expect, expectTypeOf, it } from 'vitest';
import type { AppError } from '../../src/errors/index.js';
import { Err } from '../../src/errors/index.js';
import { Maybe } from '../../src/maybe/index.js';
import {
  fromAsync,
  jsonResultSerializer,
  Result,
  ResultAsync,
  TypedResult,
} from '../../src/result/index.js';
import { expectFailure, ResultAssertionError } from '../../src/testing/index.js';

class OutOfStockError extends Error {
  readonly type = 'OutOfStock';
  constructor(readonly sku: string) {
    super(`Out of stock: ${sku}`);
  }
}
type OutOfStock = { readonly type: 'OutOfStock'; readonly sku: string };
const isOutOfStock = (e: unknown): e is OutOfStockError => e instanceof OutOfStockError;
const isAnyError = (e: unknown): e is Error => e instanceof Error;

const thenable = <T>(value: T): PromiseLike<T> => ({
  // biome-ignore lint/suspicious/noThenProperty: a hand-written thenable for the test
  then: (onfulfilled, onrejected) => Promise.resolve(value).then(onfulfilled, onrejected),
});

describe('TypedResult.tryAsync', () => {
  it('returns the value of a success', async () => {
    expect(await TypedResult.tryAsync(async () => 1, isOutOfStock)).toEqual({ ok: true, value: 1 });
  });

  it('turns a matching rejection into the failure, through toError', async () => {
    const r = await TypedResult.tryAsync(
      async () => {
        throw new OutOfStockError('A-1');
      },
      isOutOfStock,
      (e): OutOfStock => ({ type: 'OutOfStock', sku: e.sku }),
    );
    expectTypeOf(r).toEqualTypeOf<TypedResult<never, OutOfStock>>();
    expect(r).toEqual({ ok: false, error: { type: 'OutOfStock', sku: 'A-1' } });
  });

  it('rethrows a rejection that does not pass isError', async () => {
    const boom = new Error('boom');
    await expect(
      TypedResult.tryAsync(async () => {
        throw boom;
      }, isOutOfStock),
    ).rejects.toBe(boom);
  });

  it("rejects with the caller's abort even when isError accepts it", async () => {
    const controller = new AbortController();
    const pending = TypedResult.tryAsync(
      (signal) =>
        new Promise<number>((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason));
        }),
      isAnyError,
      (e) => ({ type: 'Failed', message: e.message }),
      { signal: controller.signal },
    );
    const reason = new Error('stop');
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });

  it('passes an abort-like error to isError while the signal is not aborted', async () => {
    const signal = new AbortController().signal;
    const abortLike = new DOMException('Aborted', 'AbortError');
    const r = await TypedResult.tryAsync(
      async () => {
        throw abortLike;
      },
      isAnyError,
      (e) => ({ type: 'Failed', name: e.name }),
      { signal },
    );
    expect(r).toEqual({ ok: false, error: { type: 'Failed', name: 'AbortError' } });
  });

  it('keeps the thrown error without toError, with options as the third argument', async () => {
    const thrown = new OutOfStockError('B-2');
    const r = await TypedResult.tryAsync(
      async () => {
        throw thrown;
      },
      isOutOfStock,
      { signal: new AbortController().signal },
    );
    expect(r).toEqual({ ok: false, error: thrown });
  });
});

describe('Result.toJSON', () => {
  const notFound = Err.notFound('User.NotFound', 'No user', new Map([['id', 7]]));

  it('writes the same text as jsonResultSerializer', () => {
    for (const r of [Result.success({ id: 1 }), Result.failure(notFound)]) {
      expect(JSON.stringify(Result.toJSON(r))).toBe(jsonResultSerializer.serialize(r));
    }
  });

  it('writes errors through Err.toJSON', () => {
    expect(Result.toJSON(Result.failure(notFound))).toEqual({
      ok: false,
      errors: [Err.toJSON(notFound)],
    });
    expect(Result.toJSON(Result.success(1))).toEqual({ ok: true, value: 1 });
  });

  it('round-trips through Result.fromJSON', () => {
    const failed = Result.failure<number>(notFound);
    const text = JSON.stringify(Result.toJSON(failed));
    expect(Result.equals(Result.fromJSON<number>(JSON.parse(text)), failed)).toBe(true);
    expect(Result.fromJSON(JSON.parse(JSON.stringify(Result.toJSON(Result.success(2)))))).toEqual(
      Result.success(2),
    );
  });

  it('works point-free', () => {
    expect([Result.success(1)].map(Result.toJSON)).toEqual([{ ok: true, value: 1 }]);
    expect([{ ok: true, value: 1 }].map(Result.fromJSON)).toEqual([Result.success(1)]);
  });
});

describe('expectFailure', () => {
  it('returns the one error of a TypedResult failure', () => {
    const error: OutOfStock = { type: 'OutOfStock', sku: 'A-1' };
    const r: TypedResult<number, OutOfStock> = TypedResult.failure(error);
    const got = expectFailure(r);
    expectTypeOf(got).toEqualTypeOf<OutOfStock>();
    expect(got).toBe(error);
    expect(() => expectFailure(TypedResult.success(1))).toThrow(ResultAssertionError);
  });

  it('still returns the errors of a Result, also point-free', () => {
    const e = Err.validation('A', 'a');
    const all = [Result.failure<number>(e)].map(expectFailure);
    expectTypeOf(all).toEqualTypeOf<(readonly AppError[])[]>();
    expect(all).toEqual([[e]]);
  });
});

describe('PromiseLike inputs', () => {
  it('fromAsync takes a thenable', async () => {
    expect(await fromAsync(thenable(Result.success(1))).map((n) => n + 1)).toEqual(
      Result.success(2),
    );
  });

  it('ResultAsync.andThen, compensate and bindIf take a thenable', async () => {
    const failed = Result.failure<number>(Err.notFound('X', 'x'));
    expect(
      await ResultAsync.from(Result.success(1)).andThen((n) => thenable(Result.success(n + 1))),
    ).toEqual(Result.success(2));
    expect(await ResultAsync.from(failed).compensate(() => thenable(Result.success(5)))).toEqual(
      Result.success(5),
    );
    expect(
      await ResultAsync.from(Result.success(1)).bindIf(true, (n) =>
        thenable(Result.success(n * 3)),
      ),
    ).toEqual(Result.success(3));
  });

  it('ResultAsync.map types a thenable return as its value', async () => {
    const r = ResultAsync.from(Result.success(1)).map((n) => thenable(n + 1));
    expectTypeOf(r).toEqualTypeOf<ResultAsync<number>>();
    expect(await r).toEqual(Result.success(2));
  });

  it('Result.thenAsync and Maybe.mapAsync take a thenable', async () => {
    expect(
      await Result.thenAsync(Result.success(1), (n) => thenable(Result.success(n + 1))),
    ).toEqual(Result.success(2));
    expect(await Maybe.mapAsync(Maybe.some(1), (n) => thenable(n + 1))).toEqual(Maybe.some(2));
  });
});
