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

// ─── Safe extraction ─────────────────────────────────────────────────────────

/**
 * Returns the first element: safe because NonEmptyArray guarantees existence.
 */
export function head<T>(as: ReadonlyNonEmptyArray<T>): T {
  return as[0] as T;
}

/**
 * Returns the last element: safe because NonEmptyArray guarantees existence.
 */
export function last<T>(as: ReadonlyNonEmptyArray<T>): T {
  return as[as.length - 1] as T;
}

// ─── Conversions ─────────────────────────────────────────────────────────────

/**
 * Converts a plain array to a Maybe<NonEmptyArray>.
 * Returns None if the array is empty.
 */
export function asNonEmptyArray<T>(as: ReadonlyArray<T>): Maybe<NonEmptyArray<T>> {
  return as.length > 0 ? Maybe.some(as as NonEmptyArray<T>) : Maybe.none<NonEmptyArray<T>>();
}

// ─── Namespace ───────────────────────────────────────────────────────────────

export const NonEmptyArray = {
  isNonEmpty,
  head,
  last,
  asNonEmptyArray,
} as const;
