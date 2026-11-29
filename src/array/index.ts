/**
 * NonEmptyArray<T>: a type-safe array guaranteed to have at least one element.
 *
 * @example
 * import { NonEmptyArray, asNonEmptyArray, head } from 'tsentials/array';
 *
 * const items: NonEmptyArray<string> = ['a', 'b', 'c'];
 * const first = head(items); // 'a', no Maybe, no null check needed
 *
 * // Safe conversion from plain array
 * const maybeNonEmpty = asNonEmptyArray([]);        // None
 * const definitelyNonEmpty = asNonEmptyArray([1]);  // Some([1])
 */

import { Maybe } from '../maybe/index.js';

/**
 * An array that is guaranteed to have at least one element.
 */
export type NonEmptyArray<T> = Array<T> & { readonly 0: T };

/**
 * A read-only non-empty array.
 */
export type ReadonlyNonEmptyArray<T> = ReadonlyArray<T> & { readonly 0: T };

// ─── Type guards ─────────────────────────────────────────────────────────────

/**
 * Checks whether an array is non-empty, narrowing the type. A mutable array narrows to
 * `NonEmptyArray<T>`, a readonly array to `ReadonlyNonEmptyArray<T>`.
 */
export function isNonEmpty<A extends ReadonlyArray<unknown>>(
  as: A,
): as is A & { readonly 0: A[number] } {
  return as.length > 0;
}

// ─── Constructors ────────────────────────────────────────────────────────────

/**
 * Prepends an element to an array, producing a NonEmptyArray.
 *
 * @deprecated Use an annotated literal: `const xs: NonEmptyArray<T> = [head, ...tail]`. Removed in 5.0.
 */
export function prepend<T>(head: T, tail: ReadonlyArray<T>): NonEmptyArray<T> {
  return [head, ...tail] as NonEmptyArray<T>;
}

/**
 * Appends an element to an array, producing a NonEmptyArray.
 *
 * @deprecated Use `[...init, last]` and narrow it with `isNonEmpty`. Removed in 5.0.
 */
export function append<T>(init: ReadonlyArray<T>, last: T): NonEmptyArray<T> {
  return [...init, last] as unknown as NonEmptyArray<T>;
}

// ─── Safe extraction ─────────────────────────────────────────────────────────

/**
 * Returns the first element: safe because NonEmptyArray guarantees existence.
 */
export function head<T>(as: ReadonlyNonEmptyArray<T>): T {
  return as[0] as T;
}

/**
 * Returns all elements except the first.
 *
 * @deprecated Use `items.slice(1)`. Removed in 5.0.
 */
export function tail<T>(as: ReadonlyNonEmptyArray<T>): Array<T> {
  return as.slice(1);
}

/**
 * Returns the last element: safe because NonEmptyArray guarantees existence.
 */
export function last<T>(as: ReadonlyNonEmptyArray<T>): T {
  return as[as.length - 1] as T;
}

/**
 * Returns all elements except the last.
 *
 * @deprecated Use `items.slice(0, -1)`. Removed in 5.0.
 */
export function init<T>(as: ReadonlyNonEmptyArray<T>): Array<T> {
  return as.slice(0, -1);
}

// ─── Conversions ─────────────────────────────────────────────────────────────

/**
 * Converts a plain array to a Maybe<NonEmptyArray>.
 * Returns None if the array is empty.
 */
export function asNonEmptyArray<T>(as: ReadonlyArray<T>): Maybe<NonEmptyArray<T>> {
  return as.length > 0 ? Maybe.some(as as NonEmptyArray<T>) : Maybe.none<NonEmptyArray<T>>();
}

/**
 * Converts a NonEmptyArray to a plain array (widening).
 *
 * @deprecated A NonEmptyArray is already an array; use it directly. Removed in 5.0.
 */
export function toArray<T>(as: NonEmptyArray<T>): Array<T>;
/**
 * Converts a ReadonlyNonEmptyArray to a plain readonly array (widening).
 *
 * @deprecated A NonEmptyArray is already an array; use it directly. Removed in 5.0.
 */
export function toArray<T>(as: ReadonlyNonEmptyArray<T>): ReadonlyArray<T>;
export function toArray<T>(as: ReadonlyArray<T>): ReadonlyArray<T> {
  return as;
}

// ─── Utilities ───────────────────────────────────────────────────────────────

/**
 * Maps over a NonEmptyArray, preserving the non-empty guarantee.
 *
 * @deprecated Use `items.map(fn)` and narrow the result with `isNonEmpty` when you need a NonEmptyArray. Removed in 5.0.
 */
export function map<T, U>(as: ReadonlyNonEmptyArray<T>, f: (value: T) => U): NonEmptyArray<U> {
  return (as as ReadonlyArray<T>).map(f) as NonEmptyArray<U>;
}

/**
 * Filters a NonEmptyArray. Result is a plain array because filtering may empty it.
 *
 * @deprecated Use `items.filter(fn)`. Removed in 5.0.
 */
export function filter<T>(as: ReadonlyNonEmptyArray<T>, f: (value: T) => boolean): Array<T> {
  return (as as ReadonlyArray<T>).filter(f);
}

/**
 * Reverses a NonEmptyArray, preserving the non-empty guarantee.
 *
 * @deprecated Use `[...items].reverse()` and narrow the result with `isNonEmpty` when you need a NonEmptyArray. Removed in 5.0.
 */
export function reverse<T>(as: ReadonlyNonEmptyArray<T>): NonEmptyArray<T> {
  return [...(as as ReadonlyArray<T>)].reverse() as NonEmptyArray<T>;
}

/**
 * Sorts a NonEmptyArray, preserving the non-empty guarantee.
 *
 * @deprecated Use `[...items].sort(compare)` and narrow the result with `isNonEmpty` when you need a NonEmptyArray. Removed in 5.0.
 */
export function sort<T>(
  as: ReadonlyNonEmptyArray<T>,
  compare: (a: T, b: T) => number,
): NonEmptyArray<T> {
  return [...(as as ReadonlyArray<T>)].sort(compare) as NonEmptyArray<T>;
}

// ─── Namespace ───────────────────────────────────────────────────────────────

export const NonEmptyArray = {
  isNonEmpty,
  /** @deprecated Use an annotated literal: `const xs: NonEmptyArray<T> = [head, ...tail]`. Removed in 5.0. */
  prepend,
  /** @deprecated Use `[...init, last]` and narrow it with `isNonEmpty`. Removed in 5.0. */
  append,
  head,
  /** @deprecated Use `items.slice(1)`. Removed in 5.0. */
  tail,
  last,
  /** @deprecated Use `items.slice(0, -1)`. Removed in 5.0. */
  init,
  asNonEmptyArray,
  /** @deprecated A NonEmptyArray is already an array; use it directly. Removed in 5.0. */
  toArray,
  /** @deprecated Use `items.map(fn)` and narrow the result with `isNonEmpty` when you need a NonEmptyArray. Removed in 5.0. */
  map,
  /** @deprecated Use `items.filter(fn)`. Removed in 5.0. */
  filter,
  /** @deprecated Use `[...items].reverse()` and narrow the result with `isNonEmpty` when you need a NonEmptyArray. Removed in 5.0. */
  reverse,
  /** @deprecated Use `[...items].sort(compare)` and narrow the result with `isNonEmpty` when you need a NonEmptyArray. Removed in 5.0. */
  sort,
} as const;
