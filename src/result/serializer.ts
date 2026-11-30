import { decodeAppError } from '../errors/app-error.js';
import type { AppError } from '../errors/index.js';
import { Result } from './result.js';

/** Converts results to and from strings (cache entries, idempotency replays). */
export interface ResultSerializer {
  serialize(result: Result<unknown>): string;
  /** Returns `undefined` when the text is not a serialized result. */
  deserialize(text: string): Result<unknown> | undefined;
}

/**
 * Default serializer: JSON of `{ ok, value }` / `{ ok, errors }` (errors in the AppError wire
 * shape); errors are revived as `Err.fromJSON` reads them, so a type name or ordinal this
 * version does not know becomes `Unknown`.
 */
export const jsonResultSerializer: ResultSerializer = {
  serialize: (result) => JSON.stringify(result),
  deserialize: (text) => {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const { ok, value, errors } = parsed as Record<string, unknown>;
    if (ok === true) return Result.success(value);
    if (ok !== false || !Array.isArray(errors) || errors.length === 0) return undefined;
    const revived: AppError[] = [];
    for (const [i, raw] of errors.entries()) {
      const error = decodeAppError(raw, `errors[${i}]`);
      if (!error.ok) return undefined;
      revived.push(error.value);
    }
    return Result.failureFrom(revived);
  },
};
