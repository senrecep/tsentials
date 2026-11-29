/**
 * RFC 9562 UUID version 7 generators: a 48-bit Unix millisecond timestamp followed by random bits,
 * so ids sort by creation time. Randomness comes from the global Web Crypto API.
 */

import { Err } from '../errors/app-error.js';
import type { Result } from '../result/result.js';
import { fromBase64Url, toBase64Url } from './base64url.js';

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
// 12 bits of rand_a plus the 6 bits beside the variant.
const MAX_SEQUENCE = 0x3ffff;
const MAX_MS = 2 ** 48 - 1;

export { createUuidv5, UuidNamespaces, uuidv5 } from './v5.js';

type SequenceState = { ms: number; seq: number };

/**
 * Advances a generator's (milliseconds, counter) pair so it is strictly greater than before.
 * The counter restarts at 0 on a new millisecond; on overflow, or when the clock goes back,
 * the timestamp moves one millisecond ahead.
 */
function nextSequence(state: SequenceState): SequenceState {
  const now = Date.now();
  if (now > state.ms) {
    state.ms = now;
    state.seq = 0;
  } else if (++state.seq > MAX_SEQUENCE) {
    state.ms++;
    state.seq = 0;
  }
  return state;
}

const v7State: SequenceState = { ms: -1, seq: 0 };
const sqlServerState: SequenceState = { ms: -1, seq: 0 };

function hex(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < 16; i++) {
    if (i === 4 || i === 6 || i === 8 || i === 10) s += '-';
    s += HEX[b[i] as number];
  }
  return s;
}

/** Writes `ms` as 48 bits big-endian at `b[at..at + 5]`. */
function writeMs(b: Uint8Array, at: number, ms: number): void {
  b[at] = Math.floor(ms / 2 ** 40) & 0xff;
  b[at + 1] = Math.floor(ms / 2 ** 32) & 0xff;
  b[at + 2] = (ms >>> 24) & 0xff;
  b[at + 3] = (ms >>> 16) & 0xff;
  b[at + 4] = (ms >>> 8) & 0xff;
  b[at + 5] = ms & 0xff;
}

function format(ms: number, b: Uint8Array): string {
  writeMs(b, 0, ms);
  b[6] = ((b[6] as number) & 0x0f) | 0x70;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  return hex(b);
}

const random16 = (): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(16));

/**
 * A new UUIDv7 string (lowercase, hyphenated) with 74 random bits. The timestamp is the current
 * time, or `at`: a `Date`, Unix milliseconds or a clock such as a `DateTimeProvider`.
 * Throws `RangeError` when the (floored) milliseconds are NaN or outside 0..2^48 - 1.
 * It never touches the {@link monotonicUuidv7} state.
 */
export function uuidv7(at?: Date | number | { utcNowMs(): number }): string {
  const ms = Math.floor(
    at === undefined
      ? Date.now()
      : typeof at === 'number'
        ? at
        : typeof (at as { utcNowMs?: unknown }).utcNowMs === 'function'
          ? (at as { utcNowMs(): number }).utcNowMs()
          : (at as Date).getTime(), // not instanceof: a Date from another realm must work too
  );
  if (!(ms >= 0 && ms <= MAX_MS)) throw new RangeError(`uuidv7: timestamp out of range: ${ms}`);
  return format(ms, random16());
}

/**
 * A new UUIDv7 that sorts after every id this function returned before in this process.
 * Within one millisecond an 18-bit counter replaces rand_a and the top 6 bits of rand_b; when it
 * overflows, or the clock goes back, the timestamp moves one millisecond ahead, so ids never repeat.
 */
export function monotonicUuidv7(): string {
  const { ms, seq } = nextSequence(v7State);
  const b = random16();
  b[6] = seq >>> 14;
  b[7] = (seq >>> 6) & 0xff;
  b[8] = seq & 0x3f;
  return format(ms, b);
}

/**
 * A new version 8 UUID that sorts after every id this function returned before in this process,
 * in SQL Server `uniqueidentifier` order (not in string order). The 48-bit Unix millisecond
 * timestamp is in the last 6 bytes and an 18-bit counter in the 14 bits after the variant plus the
 * high nibble of byte 7; the rest is random. The counter works like {@link monotonicUuidv7}'s
 * but has its own state.
 */
export function sqlServerUuid(): string {
  const { ms, seq } = nextSequence(sqlServerState);
  const b = random16();
  b[6] = ((b[6] as number) & 0x0f) | 0x80;
  b[7] = ((seq & 0x0f) << 4) | ((b[7] as number) & 0x0f);
  b[8] = 0x80 | (seq >>> 12);
  b[9] = (seq >>> 4) & 0xff;
  writeMs(b, 10, ms);
  return hex(b);
}

/** Byte order of the 16 bytes behind a base64url UUID. */
export type UuidByteOrder = 'guid' | 'rfc';

/** Options of {@link uuidToBase64Url} and {@link uuidFromBase64Url}. */
export interface UuidBase64UrlOptions {
  /**
   * `'guid'` (default): the Microsoft GUID byte layout, where bytes 0-3, 4-5 and 6-7 are
   * reversed. `'rfc'`: the bytes in the order the hex string shows them.
   */
  readonly byteOrder?: UuidByteOrder;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reverses bytes 0-3, 4-5 and 6-7 in place; its own inverse. */
function swapGuid(b: Uint8Array): void {
  b.subarray(0, 4).reverse();
  b.subarray(4, 6).reverse();
  b.subarray(6, 8).reverse();
}

/**
 * The 22-character unpadded base64url form of the 16 bytes of `uuid`. `uuid` must be the
 * hyphenated 36-character form (any case); anything else throws `TypeError`.
 */
export function uuidToBase64Url(uuid: string, options?: UuidBase64UrlOptions): string {
  if (typeof uuid !== 'string' || !UUID.test(uuid)) {
    throw new TypeError('uuidToBase64Url: not a hyphenated UUID');
  }
  const digits = uuid.replace(/-/g, '');
  const b = new Uint8Array(16);
  for (let i = 0; i < 16; i++) b[i] = Number.parseInt(digits.slice(i * 2, i * 2 + 2), 16);
  if (options?.byteOrder !== 'rfc') swapGuid(b);
  return toBase64Url(b);
}

/**
 * The lowercase hyphenated UUID behind a 22-character base64url string made by
 * {@link uuidToBase64Url} with the same `byteOrder`. The 4 unused low bits of the last
 * character are ignored. Anything else is a Validation failure `'Uuid.InvalidBase64Url'`.
 */
export function uuidFromBase64Url(text: string, options?: UuidBase64UrlOptions): Result<string> {
  const b = typeof text === 'string' && text.length === 22 ? fromBase64Url(text) : undefined;
  if (b === undefined) {
    return Object.freeze({
      ok: false,
      errors: Object.freeze([
        Err.validation('Uuid.InvalidBase64Url', 'Expected a 22-character base64url UUID.'),
      ]),
    });
  }
  if (options?.byteOrder !== 'rfc') swapGuid(b);
  return Object.freeze({ ok: true, value: hex(b) });
}
