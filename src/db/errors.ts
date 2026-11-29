import type { AppError } from '../errors/app-error.js';
import { Err } from '../errors/app-error.js';
import { ErrorMetadata } from '../errors/error-metadata.js';
import { rethrowIfAborted, withAbort } from '../result/abort.js';
import type { Result } from '../result/result.js';
import { Result as R } from '../result/result.js';

/** Turns a database error into an `AppError`, or returns `undefined` when it does not apply. */
export type DbErrorTranslator = (error: unknown) => AppError | undefined;

/** The SQLSTATE codes {@link translateSqlState} translates. */
export const SqlState = {
  UniqueViolation: '23505',
  ForeignKeyViolation: '23503',
  CheckViolation: '23514',
  NotNullViolation: '23502',
  SerializationFailure: '40001',
  DeadlockDetected: '40P01',
} as const;

export type SqlState = (typeof SqlState)[keyof typeof SqlState];

const SQLSTATE = /^[0-9A-Z]{5}$/;

type Translation = readonly [
  factory: (code: string, description: string, metadata?: ErrorMetadata) => AppError,
  code: string,
  description: string,
  retryable: boolean,
];

const translations: Readonly<Record<string, Translation>> = {
  [SqlState.UniqueViolation]: [
    Err.conflict,
    'Db.UniqueViolation',
    'The record already exists.',
    false,
  ],
  [SqlState.ForeignKeyViolation]: [
    Err.conflict,
    'Db.ForeignKeyViolation',
    'The record references a record that does not exist, or is still referenced.',
    false,
  ],
  [SqlState.CheckViolation]: [
    Err.validation,
    'Db.CheckViolation',
    'A value breaks a check constraint.',
    false,
  ],
  [SqlState.NotNullViolation]: [
    Err.validation,
    'Db.NotNullViolation',
    'A required value is missing.',
    false,
  ],
  [SqlState.SerializationFailure]: [
    Err.conflict,
    'Db.SerializationFailure',
    'The transaction conflicted with another transaction. Try again.',
    true,
  ],
  [SqlState.DeadlockDetected]: [
    Err.conflict,
    'Db.DeadlockDetected',
    'The transaction was chosen as a deadlock victim. Try again.',
    true,
  ],
};

const readSqlState = (error: object): string | undefined => {
  for (const key of ['sqlState', 'code'] as const) {
    const value = (error as Record<string, unknown>)[key];
    if (typeof value === 'string' && SQLSTATE.test(value)) return value;
  }
  return undefined;
};

/**
 * Translates an error that carries a SQLSTATE (`code` as in node-postgres and postgres.js, or
 * `sqlState` as in mysql2) into an `AppError`. Looks at the error and then along its `.cause`
 * chain, so errors wrapped by a query builder still match. Only the codes in {@link SqlState}
 * are translated; anything else returns `undefined`.
 *
 * The description is a fixed text. The driver's message and details are never copied, because
 * they can hold row values. Metadata holds `sqlState`, plus `retryable: true` for serialization
 * failures and deadlocks. A property read that throws returns `undefined`.
 */
export const translateSqlState: DbErrorTranslator = (error) => {
  const seen = new Set<object>();
  let current: unknown = error;
  // A getter or Proxy that throws ends the walk: no match, and tryDb rethrows the original error.
  try {
    while (typeof current === 'object' && current !== null && !seen.has(current)) {
      seen.add(current);
      const state = readSqlState(current);
      const translation = state === undefined ? undefined : translations[state];
      if (translation !== undefined) {
        const [factory, code, description, retryable] = translation;
        const metadata: Record<string, unknown> = { sqlState: state as string };
        if (retryable) metadata['retryable'] = true;
        return factory(code, description, ErrorMetadata.fromRecord(metadata));
      }
      current = (current as { cause?: unknown }).cause;
    }
  } catch {
    return undefined;
  }
  return undefined;
};

/** Combines translators: the first one that returns an error wins. */
export function composeDbErrorTranslators(
  ...translators: readonly DbErrorTranslator[]
): DbErrorTranslator {
  return (error) => {
    for (const translate of translators) {
      const translated = translate(error);
      if (translated !== undefined) return translated;
    }
    return undefined;
  };
}

/**
 * True when the error says that running the transaction again may succeed (metadata
 * `retryable === true`): a serialization failure or a deadlock. Pass it as `shouldRetry` to
 * `withRetry` or `retryIfFailed` from `tsentials/resilience`.
 */
export function isTransientDbError(error: AppError): boolean {
  return error.metadata?.get('retryable') === true;
}

/** Options of {@link tryDb}. */
export interface TryDbOptions {
  /** Tried in order; the first match wins. Replaces the default `[translateSqlState]`. */
  readonly translators?: readonly DbErrorTranslator[] | undefined;
  readonly signal?: AbortSignal | undefined;
}

/**
 * Runs `fn` and returns its value as a success. A thrown error that a translator recognizes
 * becomes a failure. Any other error is rethrown unchanged: it is a bug or an outage, not an
 * expected outcome. A caller abort rejects with `signal.reason`.
 */
export async function tryDb<T>(
  fn: (signal: AbortSignal | undefined) => PromiseLike<T>,
  options?: TryDbOptions,
): Promise<Result<T>> {
  const signal = options?.signal;
  try {
    return R.success(await withAbort(fn(signal), signal));
  } catch (e) {
    rethrowIfAborted(e, signal);
    const translated = composeDbErrorTranslators(...(options?.translators ?? [translateSqlState]))(
      e,
    );
    if (translated === undefined) throw e;
    return R.failure(translated);
  }
}
