import { Err } from '../errors/app-error.js';
import type { Json } from '../json/json-types.js';
import { rethrowIfAborted, throwIfAborted, withAbort } from '../result/abort.js';
import { Result } from '../result/result.js';

/** Options of {@link readJsonBody}. */
export interface ReadJsonBodyOptions<T> {
  /**
   * The largest body in bytes. Default 1 MiB; `0` or `Infinity` turns the limit off.
   * NaN or a negative value rejects with a `RangeError`.
   */
  readonly maxBytes?: number | undefined;
  /** Checks the parsed value; `false` gives the same failure as malformed JSON. */
  readonly guard?: ((value: unknown) => value is T) | undefined;
  /** The caller's signal: an abort rejects with `signal.reason`. */
  readonly signal?: AbortSignal | undefined;
}

const DEFAULT_MAX_BYTES = 1024 * 1024;

const invalid = (): Result<never> => Result.failure(Err.validation('$', 'The value is invalid.'));

function isJsonType(header: string | null): boolean {
  const type = (header ?? '').replace(/;.*$/s, '').trim().toLowerCase();
  return type === 'application/json' || /^application\/[^/]+\+json$/.test(type);
}

/** The body bytes, or `undefined` once they pass `limit` (the stream is cancelled there). */
async function readLimited(
  body: ReadableStream<Uint8Array>,
  limit: number,
  signal: AbortSignal | undefined,
): Promise<Uint8Array | undefined> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await withAbort(reader.read(), signal);
      if (done) break;
      size += value.byteLength;
      if (size > limit) return undefined;
      chunks.push(value);
    }
  } finally {
    reader.cancel().catch(() => undefined);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Reads a JSON request body as a `Result`:
 * - a content type other than `application/json` or `application/*+json` →
 *   `Http.UnsupportedMediaType`;
 * - a body larger than `maxBytes` (by `content-length` or while reading, which stops there) →
 *   `Http.PayloadTooLarge`;
 * - an empty body, malformed UTF-8 or JSON, or a value the `guard` rejects →
 *   `Err.validation('$', 'The value is invalid.')`.
 *
 * All failures are `Validation`; the problem helpers answer them with 415, 413 and 400
 * ({@link defaultErrorStatus}). The caller's abort rejects with `signal.reason`.
 *
 * Rejects with a `RangeError` when `maxBytes` is NaN or negative.
 */
export async function readJsonBody<T = Json>(
  request: Request,
  options: ReadJsonBodyOptions<T> = {},
): Promise<Result<T>> {
  const { maxBytes = DEFAULT_MAX_BYTES, guard, signal } = options;
  if (!(maxBytes >= 0)) {
    throw new RangeError(`readJsonBody: maxBytes must be 0 or more, got ${maxBytes}`);
  }
  throwIfAborted(signal);
  if (!isJsonType(request.headers.get('content-type'))) {
    return Result.failure(
      Err.validation('Http.UnsupportedMediaType', 'The request body must be JSON.'),
    );
  }
  const limit = maxBytes === 0 ? Number.POSITIVE_INFINITY : maxBytes;
  const tooLarge = () =>
    Result.failure<T>(
      Err.validation('Http.PayloadTooLarge', `The request body is larger than ${limit} bytes.`),
    );
  if (Number(request.headers.get('content-length')) > limit) return tooLarge();
  let value: unknown;
  try {
    const bytes =
      request.body === null ? new Uint8Array() : await readLimited(request.body, limit, signal);
    if (bytes === undefined) return tooLarge();
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    rethrowIfAborted(error, signal);
    return invalid();
  }
  return guard === undefined || guard(value) ? Result.success(value as T) : invalid();
}
