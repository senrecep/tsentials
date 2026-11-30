import { describe, expect, expectTypeOf, it } from 'vitest';
import { type AppError, Err } from '../../src/errors/index.js';
import { Result, TypedResult } from '../../src/result/index.js';
import { expectFailure } from '../../src/testing/index.js';

describe('expectFailure overloads', () => {
  const err = Err.notFound('X.Missing', 'missing');

  it('types an any argument as the Result errors, as in 5.1', () => {
    // biome-ignore lint/suspicious/noExplicitAny: checks the overload an `any` argument picks
    const errs = expectFailure(Result.failure(err) as any);
    expectTypeOf(errs).toEqualTypeOf<readonly AppError[]>();
    expect(errs[0]?.code).toBe('X.Missing');
  });

  it('returns the one error of a TypedResult and works point-free on Results', () => {
    expect(expectFailure(TypedResult.failure(err))).toBe(err);
    const all = [Result.failure(err)].map(expectFailure);
    expectTypeOf(all).toEqualTypeOf<(readonly AppError[])[]>();
  });
});
