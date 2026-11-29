import { safeString } from './safe-string.js';

/**
 * Immutable metadata map for carrying additional error context.
 */
export type ErrorMetadata = ReadonlyMap<string, unknown>;

const SKIPPED_FIELDS = new Set(['name', 'message', 'stack']);

const exceptionDetails = (err: Error, seen = new Set<Error>()): Map<string, unknown> => {
  seen.add(err);
  const meta = new Map<string, unknown>([
    ['exceptionType', err.constructor.name],
    ['exceptionStackTrace', err.stack ?? ''],
    ['exceptionMessage', err.message],
  ]);
  // Nested map for `error.cause`; the `seen` guard stops cyclic `cause` chains.
  if (err.cause instanceof Error && !seen.has(err.cause)) {
    meta.set('innerException', exceptionDetails(err.cause, seen));
  }
  // `AggregateError.errors`, keyed by index; the same `seen` guard stops cycles.
  if (err instanceof AggregateError && Array.isArray(err.errors)) {
    const inner = new Map<string, unknown>();
    for (const [i, e] of err.errors.entries()) {
      if (!(e instanceof Error)) inner.set(String(i), safeString(e));
      else if (!seen.has(e)) inner.set(String(i), exceptionDetails(e, seen));
    }
    meta.set('innerExceptions', inner);
  }
  // Own enumerable primitive fields such as `code`, `errno`, `syscall` or `detail`. Reading
  // descriptors never runs a getter; existing keys win. `name`/`message`/`stack` repeat the keys above.
  for (const [key, { value, enumerable }] of Object.entries(
    Object.getOwnPropertyDescriptors(err),
  )) {
    const type = typeof value;
    if (
      enumerable &&
      !meta.has(key) &&
      !SKIPPED_FIELDS.has(key) &&
      (type === 'string' || type === 'number' || type === 'boolean')
    ) {
      meta.set(key, value);
    }
  }
  return meta;
};

const toPlain = (value: unknown): unknown =>
  value instanceof Map
    ? Object.fromEntries([...value].map(([k, v]) => [String(k), toPlain(v)]))
    : value;

export const ErrorMetadata = {
  /** Metadata key that names the field (property path) an error belongs to. */
  FIELD_KEY: 'field',

  /** Metadata holding only `field` under {@link ErrorMetadata.FIELD_KEY}. */
  forField(field: string): ErrorMetadata {
    return new Map<string, unknown>([[ErrorMetadata.FIELD_KEY, field]]);
  },

  /** The {@link ErrorMetadata.FIELD_KEY} value, or `undefined` when it is missing or not a string. */
  getField(metadata: ErrorMetadata | undefined): string | undefined {
    const field = metadata?.get(ErrorMetadata.FIELD_KEY);
    return typeof field === 'string' ? field : undefined;
  },

  empty(): ErrorMetadata {
    return new Map<string, unknown>();
  },

  fromRecord(record: Record<string, unknown>): ErrorMetadata {
    return new Map<string, unknown>(Object.entries(record));
  },

  /**
   * Captures exception details: `exceptionType`, `exceptionStackTrace`, `exceptionMessage`
   * and, when `error.cause` is an Error, a nested `innerException` metadata map (recursive).
   * An `AggregateError` adds `innerExceptions`, a map from each index of `errors` to its details
   * (a non-Error entry as a string). Own enumerable string, number and boolean fields such as
   * `code`, `errno`, `syscall` or `detail` are copied too (not `name`, `message` or `stack`); they
   * never replace the keys above.
   */
  fromException(error: unknown): ErrorMetadata {
    return exceptionDetails(error instanceof Error ? error : new Error(safeString(error)));
  },

  /**
   * Captures the current call stack under the `stackTrace` key.
   * Merge it into other metadata with {@link ErrorMetadata.combine}.
   */
  withStackTrace(): ErrorMetadata {
    return new Map<string, unknown>([['stackTrace', new Error().stack ?? '']]);
  },

  /**
   * Merges two metadata maps into a new map. On key collision the value from `base`
   * is kept (first wins), so `additional` can only add keys. Inputs are not mutated.
   */
  combine(base: ErrorMetadata, additional?: ErrorMetadata): ErrorMetadata {
    if (additional === undefined) return base;
    const merged = new Map<string, unknown>(base);
    for (const [key, value] of additional) {
      if (!merged.has(key)) merged.set(key, value);
    }
    return merged;
  },

  /**
   * Converts metadata to a plain record. Nested metadata maps (e.g. `innerException`)
   * are converted recursively so the result is JSON-serializable.
   */
  toRecord(metadata: ErrorMetadata): Record<string, unknown> {
    return toPlain(metadata) as Record<string, unknown>;
  },
} as const;
