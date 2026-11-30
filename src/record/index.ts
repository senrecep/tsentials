/**
 * Record<K, V> utilities, functional operations on plain objects.
 *
 * The whole `tsentials/record` module is deprecated. Native `Object.fromEntries` creates a `__proto__` key as an own property, so it is as safe as these helpers.
 *
 * @example
 * import { Record as R } from 'tsentials/record';
 *
 * const users = { a: { name: 'Alice' }, b: { name: 'Bob' } };
 *
 * const names = R.map(users, u => u.name); // { a: 'Alice', b: 'Bob' }
 * const renamed = R.upsert(users, 'b', { name: 'Bobby' }); // key must belong to the record's key union
 *
 * @deprecated Use the native `Object` functions (`Object.keys`, `Object.entries`, `Object.fromEntries`, `Object.hasOwn`, `Object.groupBy`) and spread syntax. Removed in 5.0.
 * @module
 */

// ─── Query ───────────────────────────────────────────────────────────────────

/**
 * Gets the keys of a record as a typed array.
 *
 * @deprecated Use `Object.keys(record)`, which returns `string[]`; cast with `as K[]` if you need the key union. Removed in 5.0.
 */
export function keys<K extends string>(record: Readonly<Record<K, unknown>>): ReadonlyArray<K> {
  return Object.keys(record) as Array<K>;
}

/**
 * Gets the values of a record.
 *
 * @deprecated Use `Object.values(record)`. Removed in 5.0.
 */
export function values<V>(record: Readonly<Record<string, V>>): ReadonlyArray<V> {
  return Object.values(record);
}

/**
 * Gets the entries of a record as [key, value] pairs.
 *
 * @deprecated Use `Object.entries(record)`, which returns `[string, V][]`; cast with `as [K, V][]` if you need the key union. Removed in 5.0.
 */
export function entries<K extends string, V>(
  record: Readonly<Record<K, V>>,
): ReadonlyArray<[K, V]> {
  return Object.entries(record) as Array<[K, V]>;
}

/**
 * Checks if a key exists in a record.
 *
 * @deprecated Use `Object.hasOwn(record, key)`. Removed in 5.0.
 */
export function has<K extends string>(record: Readonly<Record<K, unknown>>, key: string): boolean {
  return Object.hasOwn(record, key);
}

/**
 * Returns the number of entries in a record.
 *
 * @deprecated Use `Object.keys(record).length`. Removed in 5.0.
 */
export function size(record: Readonly<Record<string, unknown>>): number {
  return Object.keys(record).length;
}

/**
 * Checks if a record has no entries.
 *
 * @deprecated Use `Object.keys(record).length === 0`. Removed in 5.0.
 */
export function isEmpty(record: Readonly<Record<string, unknown>>): boolean {
  return Object.keys(record).length === 0;
}

// ─── Transformation ──────────────────────────────────────────────────────────

/** Writes an own data property; a plain `obj['__proto__'] = v` would set the prototype instead. */
function set(target: object, key: string, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(target, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } else {
    (target as Record<string, unknown>)[key] = value;
  }
}

/**
 * Maps over the values of a record, preserving keys.
 *
 * @deprecated Use `Object.fromEntries(Object.entries(record).map(([k, v]) => [k, f(v, k)]))`, or `mapValues` from remeda or es-toolkit. Removed in 5.0.
 */
export function map<K extends string, V, U>(
  record: Readonly<Record<K, V>>,
  f: (value: V, key: K) => U,
): Record<K, U> {
  const result = {} as Record<K, U>;
  for (const key of Object.keys(record) as Array<K>) {
    set(result, key, f(record[key], key));
  }
  return result;
}

/**
 * Maps over the keys and values, optionally changing keys.
 *
 * @deprecated Use `Object.fromEntries(Object.entries(record).map(([k, v]) => f(k, v)))`. Removed in 5.0.
 */
export function mapWithKey<K extends string, V, L extends string>(
  record: Readonly<Record<K, V>>,
  f: (key: K, value: V) => [L, V],
): Record<L, V> {
  const result = {} as Record<L, V>;
  for (const key of Object.keys(record) as Array<K>) {
    const [newKey, newValue] = f(key, record[key]);
    set(result, newKey, newValue);
  }
  return result;
}

/**
 * Filters a record by value predicate.
 *
 * @deprecated Use `Object.fromEntries(Object.entries(record).filter(([k, v]) => p(v, k)))`, or `pickBy` from remeda or es-toolkit. Removed in 5.0.
 */
export function filter<K extends string, V>(
  record: Readonly<Record<K, V>>,
  predicate: (value: V, key: K) => boolean,
): Partial<Record<K, V>> {
  const result = {} as Partial<Record<K, V>>;
  for (const key of Object.keys(record) as Array<K>) {
    if (predicate(record[key], key)) {
      set(result, key, record[key]);
    }
  }
  return result;
}

/**
 * Filters a record by value predicate, keeping only entries that match.
 *
 * @deprecated Map `Object.entries(record)`, drop the `null` and `undefined` values and rebuild the object with `Object.fromEntries`. Removed in 5.0.
 */
export function filterMap<K extends string, V, U>(
  record: Readonly<Record<K, V>>,
  f: (value: V, key: K) => U | null | undefined,
): Partial<Record<K, U>> {
  const result = {} as Partial<Record<K, U>>;
  for (const key of Object.keys(record) as Array<K>) {
    const mapped = f(record[key], key);
    if (mapped != null) {
      set(result, key, mapped);
    }
  }
  return result;
}

// ─── Modification ────────────────────────────────────────────────────────────

/**
 * Inserts or updates a key in a record.
 *
 * @deprecated Use spread syntax: `{ ...record, [key]: value }`. Removed in 5.0.
 */
export function upsert<K extends string, V>(
  record: Readonly<Record<K, V>>,
  key: K,
  value: V,
): Record<K, V> {
  return { ...record, [key]: value };
}

/**
 * Removes a key from a record.
 *
 * @deprecated Use rest destructuring (`const { [key]: _, ...rest } = record`), or `omit` from remeda or es-toolkit. Removed in 5.0.
 */
export function remove<K extends string, L extends string, V>(
  record: Readonly<Record<K | L, V>>,
  key: L,
): Record<K, V> {
  const result = {} as Record<K, V>;
  for (const k of Object.keys(record) as Array<K | L>) {
    if (k !== key) {
      set(result, k, record[k]);
    }
  }
  return result;
}

/**
 * Picks a subset of keys from a record.
 *
 * @deprecated Use `pick` from remeda or es-toolkit, or `Object.fromEntries` over the kept keys. Removed in 5.0.
 */
export function pick<K extends string, L extends K, V>(
  record: Readonly<Record<K, V>>,
  ...keysToPick: ReadonlyArray<L>
): Record<L, V> {
  const result = {} as Record<L, V>;
  for (const key of keysToPick) {
    if (has(record as Readonly<Record<string, unknown>>, key)) {
      set(result, key, record[key]);
    }
  }
  return result;
}

/**
 * Omits a set of keys from a record.
 *
 * @deprecated Use rest destructuring, or `omit` from remeda or es-toolkit. Removed in 5.0.
 */
export function omit<K extends string, L extends K, V>(
  record: Readonly<Record<K, V>>,
  ...keysToOmit: ReadonlyArray<L>
): Record<Exclude<K, L>, V> {
  const result = {} as Record<Exclude<K, L>, V>;
  const omitSet = new Set(keysToOmit);
  for (const key of Object.keys(record) as Array<K>) {
    if (!omitSet.has(key as L)) {
      set(result, key, record[key]);
    }
  }
  return result;
}

// ─── Aggregation ─────────────────────────────────────────────────────────────

/**
 * Reduces a record to a single value.
 *
 * @deprecated Use `Object.entries(record).reduce(...)`. Removed in 5.0.
 */
export function reduce<K extends string, V, U>(
  record: Readonly<Record<K, V>>,
  initial: U,
  f: (acc: U, value: V, key: K) => U,
): U {
  let acc = initial;
  for (const key of Object.keys(record) as Array<K>) {
    acc = f(acc, record[key], key);
  }
  return acc;
}

/**
 * Partitions a record into two based on a predicate.
 *
 * @deprecated Use `Object.groupBy(Object.entries(record), ([k, v]) => (p(v, k) ? 'pass' : 'fail'))` and rebuild each group with `Object.fromEntries`. Removed in 5.0.
 */
export function partition<K extends string, V>(
  record: Readonly<Record<K, V>>,
  predicate: (value: V, key: K) => boolean,
): { pass: Partial<Record<K, V>>; fail: Partial<Record<K, V>> } {
  const pass = {} as Partial<Record<K, V>>;
  const fail = {} as Partial<Record<K, V>>;
  for (const key of Object.keys(record) as Array<K>) {
    if (predicate(record[key], key)) {
      set(pass, key, record[key]);
    } else {
      set(fail, key, record[key]);
    }
  }
  return { pass, fail };
}

// ─── Namespace ───────────────────────────────────────────────────────────────

/** @deprecated Use the native `Object` functions (`Object.keys`, `Object.entries`, `Object.fromEntries`, `Object.hasOwn`, `Object.groupBy`) and spread syntax. Removed in 5.0. */
export const Record = {
  /** @deprecated Use `Object.keys(record)`, which returns `string[]`; cast with `as K[]` if you need the key union. Removed in 5.0. */
  keys,
  /** @deprecated Use `Object.values(record)`. Removed in 5.0. */
  values,
  /** @deprecated Use `Object.entries(record)`, which returns `[string, V][]`; cast with `as [K, V][]` if you need the key union. Removed in 5.0. */
  entries,
  /** @deprecated Use `Object.hasOwn(record, key)`. Removed in 5.0. */
  has,
  /** @deprecated Use `Object.keys(record).length`. Removed in 5.0. */
  size,
  /** @deprecated Use `Object.keys(record).length === 0`. Removed in 5.0. */
  isEmpty,
  /** @deprecated Use `Object.fromEntries(Object.entries(record).map(([k, v]) => [k, f(v, k)]))`, or `mapValues` from remeda or es-toolkit. Removed in 5.0. */
  map,
  /** @deprecated Use `Object.fromEntries(Object.entries(record).map(([k, v]) => f(k, v)))`. Removed in 5.0. */
  mapWithKey,
  /** @deprecated Use `Object.fromEntries(Object.entries(record).filter(([k, v]) => p(v, k)))`, or `pickBy` from remeda or es-toolkit. Removed in 5.0. */
  filter,
  /** @deprecated Map `Object.entries(record)`, drop the `null` and `undefined` values and rebuild the object with `Object.fromEntries`. Removed in 5.0. */
  filterMap,
  /** @deprecated Use spread syntax: `{ ...record, [key]: value }`. Removed in 5.0. */
  upsert,
  /** @deprecated Use rest destructuring (`const { [key]: _, ...rest } = record`), or `omit` from remeda or es-toolkit. Removed in 5.0. */
  remove,
  /** @deprecated Use `pick` from remeda or es-toolkit, or `Object.fromEntries` over the kept keys. Removed in 5.0. */
  pick,
  /** @deprecated Use rest destructuring, or `omit` from remeda or es-toolkit. Removed in 5.0. */
  omit,
  /** @deprecated Use `Object.entries(record).reduce(...)`. Removed in 5.0. */
  reduce,
  /** @deprecated Use `Object.groupBy(Object.entries(record), ([k, v]) => (p(v, k) ? 'pass' : 'fail'))` and rebuild each group with `Object.fromEntries`. Removed in 5.0. */
  partition,
} as const;
