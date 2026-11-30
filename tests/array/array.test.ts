import { NonEmptyArray, type ReadonlyNonEmptyArray } from '../../src/array/index.js';
import { Maybe } from '../../src/maybe/index.js';

describe('NonEmptyArray.isNonEmpty', () => {
  it('returns false for empty arrays', () => {
    expect(NonEmptyArray.isNonEmpty([])).toBe(false);
  });

  it('returns true for non-empty arrays', () => {
    expect(NonEmptyArray.isNonEmpty([1])).toBe(true);
    expect(NonEmptyArray.isNonEmpty([1, 2, 3])).toBe(true);
  });

  it('narrows a mutable array to a mutable NonEmptyArray', () => {
    const xs: number[] = [1];
    if (!NonEmptyArray.isNonEmpty(xs)) throw new Error('expected non-empty');
    expectTypeOf(xs).toEqualTypeOf<NonEmptyArray<number>>();
    xs.push(2);
    expect(xs).toEqual([1, 2]);
  });

  it('narrows when passed to filter as a callback', () => {
    const xss: number[][] = [[], [1]];
    const mutable: NonEmptyArray<number>[] = xss.filter(NonEmptyArray.isNonEmpty);
    expect(mutable).toEqual([[1]]);
    const ross: ReadonlyArray<readonly number[]> = [[], [2]];
    const readonlyOnes: ReadonlyNonEmptyArray<number>[] = ross.filter(NonEmptyArray.isNonEmpty);
    expect(readonlyOnes).toEqual([[2]]);
  });
});

describe('NonEmptyArray.head', () => {
  it('returns the first element', () => {
    expect(NonEmptyArray.head([1, 2, 3])).toBe(1);
  });
});

describe('NonEmptyArray.last', () => {
  it('returns the last element', () => {
    expect(NonEmptyArray.last([1, 2, 3])).toBe(3);
  });
});

describe('NonEmptyArray.asNonEmptyArray', () => {
  it('returns None for empty array', () => {
    const result = NonEmptyArray.asNonEmptyArray([]);
    expect(Maybe.isNone(result)).toBe(true);
  });

  it('returns Some for non-empty array', () => {
    const result = NonEmptyArray.asNonEmptyArray([1, 2]);
    expect(Maybe.isSome(result)).toBe(true);
    if (Maybe.isSome(result)) expect(result.value).toEqual([1, 2]);
  });
});
