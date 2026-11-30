import type { AppError } from '../errors/app-error.js';
import { Result } from '../result/result.js';
import type { Rule } from '../rules/rule.js';

/**
 * Predicate<T>: composable, type-safe boolean functions.
 *
 * The whole `tsentials/predicate` module is deprecated.
 *
 * @example
 * import { Err } from 'tsentials/errors';
 * import { Predicate } from 'tsentials/predicate';
 *
 * const isAdult = Predicate.from((u: User) => u.age >= 18);
 * const isActive = Predicate.from((u: User) => u.isActive);
 *
 * const isValidUser = Predicate.and(isAdult, isActive);
 * isValidUser.test({ age: 20, isActive: true }); // true
 *
 * const adultRule = Predicate.toRule(isAdult, Err.validation('User.Minor', 'Must be 18 or older'));
 * adultRule({ age: 20, isActive: true }); // Result.ok()
 *
 * @deprecated Use a plain `(value: A) => boolean` function and combine predicates with `&&`, `||`, `!`, `every` and `some`. Removed in 5.0.
 * @module
 */

/**
 * A type-safe predicate: a function that refines a type.
 *
 * @deprecated Use a plain `(value: A) => boolean` function and combine predicates with `&&`, `||`, `!`, `every` and `some`. Removed in 5.0.
 */
export interface Predicate<A> {
  readonly test: (value: A) => boolean;
}

/**
 * A refinement predicate: narrows the type on success.
 *
 * @deprecated Use a plain type guard `(value: A) => value is B`. Removed in 5.0.
 */
export interface Refinement<A, B extends A> {
  readonly test: (value: A) => value is B;
}

// ─── Constructors ────────────────────────────────────────────────────────────

/**
 * Creates a Predicate from a plain boolean function.
 *
 * @deprecated Use the function itself: `p(x)` replaces `p.test(x)`. Removed in 5.0.
 */
export function from<A>(f: (value: A) => boolean): Predicate<A> {
  return { test: f };
}

/**
 * Creates a Refinement from a type guard.
 *
 * @deprecated Use the type guard function itself. Removed in 5.0.
 */
export function refinement<A, B extends A>(f: (value: A) => value is B): Refinement<A, B> {
  return { test: f };
}

// ─── Combinators ─────────────────────────────────────────────────────────────

/**
 * Logical AND of two predicates.
 *
 * @deprecated Use `(value) => p1(value) && p2(value)`. Removed in 5.0.
 */
export function and<A>(p1: Predicate<A>, p2: Predicate<A>): Predicate<A> {
  return { test: (value) => p1.test(value) && p2.test(value) };
}

/**
 * Logical OR of two predicates.
 *
 * @deprecated Use `(value) => p1(value) || p2(value)`. Removed in 5.0.
 */
export function or<A>(p1: Predicate<A>, p2: Predicate<A>): Predicate<A> {
  return { test: (value) => p1.test(value) || p2.test(value) };
}

/**
 * Logical NOT of a predicate.
 *
 * @deprecated Use `(value) => !p(value)`. Removed in 5.0.
 */
export function not<A>(p: Predicate<A>): Predicate<A> {
  return { test: (value) => !p.test(value) };
}

/**
 * Combines multiple predicates with AND.
 *
 * @deprecated Use `(value) => predicates.every((p) => p(value))`. Removed in 5.0.
 */
export function all<A>(...predicates: ReadonlyArray<Predicate<A>>): Predicate<A> {
  return { test: (value) => predicates.every((p) => p.test(value)) };
}

/**
 * Combines multiple predicates with OR.
 *
 * @deprecated Use `(value) => predicates.some((p) => p(value))`. Removed in 5.0.
 */
export function any<A>(...predicates: ReadonlyArray<Predicate<A>>): Predicate<A> {
  return { test: (value) => predicates.some((p) => p.test(value)) };
}

// ─── Refinement combinators ──────────────────────────────────────────────────

/**
 * AND of two refinements (narrows to intersection).
 *
 * @deprecated Write the guard by hand: `(v): v is B & C => isB(v) && isC(v)`. Removed in 5.0.
 */
export function andRefinement<A, B extends A, C extends A>(
  r1: Refinement<A, B>,
  r2: Refinement<A, C>,
): Refinement<A, B & C> {
  return { test: (value): value is B & C => r1.test(value) && r2.test(value) };
}

// ─── Utilities ───────────────────────────────────────────────────────────────

/**
 * Converts a Predicate to a `Rule<A>` from `tsentials/rules`: `Result.ok()` when the
 * predicate holds, otherwise a failure carrying `error`.
 *
 * @deprecated Use `RuleEngine.fromPredicate(f, error)` from `tsentials/rules`, which also takes a lazy error and has an async variant. Removed in 5.0.
 */
export function toRule<A>(p: Predicate<A>, error: AppError): Rule<A> {
  return (value) => (p.test(value) ? Result.ok() : Result.failure(error));
}

// ─── Namespace ───────────────────────────────────────────────────────────────

/** @deprecated Use a plain `(value: A) => boolean` function and combine predicates with `&&`, `||`, `!`, `every` and `some`. Removed in 5.0. */
export const Predicate = {
  /** @deprecated Use the function itself: `p(x)` replaces `p.test(x)`. Removed in 5.0. */
  from,
  /** @deprecated Use the type guard function itself. Removed in 5.0. */
  refinement,
  /** @deprecated Use `(value) => p1(value) && p2(value)`. Removed in 5.0. */
  and,
  /** @deprecated Use `(value) => p1(value) || p2(value)`. Removed in 5.0. */
  or,
  /** @deprecated Use `(value) => !p(value)`. Removed in 5.0. */
  not,
  /** @deprecated Use `(value) => predicates.every((p) => p(value))`. Removed in 5.0. */
  all,
  /** @deprecated Use `(value) => predicates.some((p) => p(value))`. Removed in 5.0. */
  any,
  /** @deprecated Write the guard by hand: `(v): v is B & C => isB(v) && isC(v)`. Removed in 5.0. */
  andRefinement,
  /** @deprecated Use `RuleEngine.fromPredicate(f, error)` from `tsentials/rules`, which also takes a lazy error and has an async variant. Removed in 5.0. */
  toRule,
} as const;
