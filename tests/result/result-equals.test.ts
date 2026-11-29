import { describe, expect, it } from 'vitest';
import { Eq } from '../../src/eq/index.js';
import { Err } from '../../src/errors/index.js';
import { Result } from '../../src/result/index.js';

describe('Result.equals', () => {
  it('compares success values with === by default', () => {
    expect(Result.equals(Result.success(1), Result.success(1))).toBe(true);
    expect(Result.equals(Result.success(1), Result.success(2))).toBe(false);
    expect(Result.equals(Result.success(Number.NaN), Result.success(Number.NaN))).toBe(false);
    expect(Result.equals(Result.success({ a: 1 }), Result.success({ a: 1 }))).toBe(false);
  });

  it('uses the given Eq for success values', () => {
    const byId = Eq.contramap(Eq.number, (u: { id: number; name: string }) => u.id);
    expect(
      Result.equals(
        Result.success({ id: 1, name: 'a' }),
        Result.success({ id: 1, name: 'b' }),
        byId,
      ),
    ).toBe(true);
    expect(
      Result.equals(
        Result.success({ id: 1, name: 'a' }),
        Result.success({ id: 2, name: 'a' }),
        byId,
      ),
    ).toBe(false);
  });

  it('compares failure errors in order with Err.equals', () => {
    const e1 = Err.validation('A', 'a');
    const e2 = Err.notFound('B', 'b');
    const same = Result.failure(Err.validation('A', 'a'), Err.notFound('B', 'b'));
    expect(Result.equals(Result.failure(e1, e2), same)).toBe(true);
    expect(Result.equals(Result.failure(e1, e2), Result.failure(e2, e1))).toBe(false);
    expect(Result.equals(Result.failure(e1, e2), Result.failure(e1))).toBe(false);
    expect(Result.equals(Result.failure(e1), Result.failure(Err.validation('A', 'other')))).toBe(
      false,
    );
  });

  it('never treats a success and a failure as equal', () => {
    const f = Result.failure<number>(Err.failure());
    expect(Result.equals(Result.success(1), f)).toBe(false);
    expect(Result.equals(f, Result.success(1))).toBe(false);
  });
});
