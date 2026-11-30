import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ConflictError, NotFoundError } from '../../src/errors/index.js';
import { Err } from '../../src/errors/index.js';
import { TypedResult } from '../../src/result/index.js';
import { expectFailureOf, expectSuccess, ResultAssertionError } from '../../src/testing/index.js';

type OutOfStock = { readonly type: 'OutOfStock'; readonly sku: string };
type Closed = { readonly type: 'Closed' };

const thrown = (fn: () => unknown): ResultAssertionError => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ResultAssertionError);
    return e as ResultAssertionError;
  }
  throw new Error('expected a throw');
};

describe('expectSuccess with a TypedResult', () => {
  it('returns the value or throws with the error', () => {
    const ok: TypedResult<number, Closed> = TypedResult.success(5);
    expectTypeOf(expectSuccess(ok)).toEqualTypeOf<number>();
    expect(expectSuccess(ok)).toBe(5);
    const failed: TypedResult<number, Closed> = TypedResult.failure({ type: 'Closed' });
    expect(thrown(() => expectSuccess(failed)).message).toBe(
      'Expected a success, got a failure: {"type":"Closed"}',
    );
  });
});

describe('expectFailureOf', () => {
  it('returns the narrowed error', () => {
    const r: TypedResult<number, OutOfStock | Closed> = TypedResult.failure({
      type: 'OutOfStock',
      sku: 'A-1',
    });
    const error = expectFailureOf(r, 'OutOfStock');
    expectTypeOf(error).toEqualTypeOf<OutOfStock>();
    expect(error.sku).toBe('A-1');

    const app: TypedResult<number, NotFoundError | ConflictError> = TypedResult.failure(
      Err.notFound('User.NotFound', 'No user'),
    );
    expectTypeOf(expectFailureOf(app, 'NotFound')).toEqualTypeOf<NotFoundError>();
    expect(expectFailureOf(app, 'NotFound').code).toBe('User.NotFound');
  });

  it('throws on a success or another error type', () => {
    const ok: TypedResult<number, Closed | OutOfStock> = TypedResult.success(1);
    expect(thrown(() => expectFailureOf(ok, 'Closed')).message).toBe(
      "Expected a 'Closed' failure, got a success: 1",
    );
    const other: TypedResult<number, Closed | OutOfStock> = TypedResult.failure({ type: 'Closed' });
    expect(thrown(() => expectFailureOf(other, 'OutOfStock')).message).toBe(
      `Expected a 'OutOfStock' failure, got: {"type":"Closed"}`,
    );
  });
});
