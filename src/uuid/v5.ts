/** RFC 9562 UUID version 5 (SHA-1 name-based) and the byte helpers it shares with idempotency. */

const encoder = new TextEncoder();

/** UTF-8 bytes of a string. */
export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(text);
}

/** Lowercase hex of the bytes. */
export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

/** SHA-1 through the global Web Crypto API (used only for UUIDv5). */
export async function sha1(data: BufferSource): Promise<Uint8Array> {
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-1', data));
}

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** True when the string has no lone surrogate, so its UTF-8 form is well defined. */
export function isWellFormed(text: string): boolean {
  return !LONE_SURROGATE.test(text);
}

/** RFC 9562 namespace ids for {@link uuidv5}. */
export const UuidNamespaces = {
  dns: '6ba7b810-9dad-11d1-80b4-00c04fd430c8',
  url: '6ba7b811-9dad-11d1-80b4-00c04fd430c8',
  oid: '6ba7b812-9dad-11d1-80b4-00c04fd430c8',
  x500: '6ba7b814-9dad-11d1-80b4-00c04fd430c8',
} as const;

function uuidV5Bytes(hash: Uint8Array): string {
  if (!(hash.length >= 16)) throw new TypeError('sha1 must return at least 16 bytes synchronously');
  const bytes = hash.slice(0, 16);
  // biome-ignore lint/style/noNonNullAssertion: a SHA-1 digest is 20 bytes long
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  // biome-ignore lint/style/noNonNullAssertion: a SHA-1 digest is 20 bytes long
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = toHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function uuidInput(namespace: string, name: string | Uint8Array): Uint8Array<ArrayBuffer> {
  const hex = namespace.replace(/-/g, '');
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) throw new TypeError(`Invalid UUID namespace: ${namespace}`);
  if (typeof name === 'string' && !isWellFormed(name)) {
    throw new TypeError('UUIDv5 name must be well-formed UTF-16');
  }
  const nameBytes = typeof name === 'string' ? utf8(name) : name;
  const input = new Uint8Array(16 + nameBytes.length);
  for (let i = 0; i < 16; i++) input[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  input.set(nameBytes, 16);
  return input;
}

/** Builds a UUIDv5 (RFC 9562) of `name` in `namespace` with an injected SHA-1. */
export function uuidV5With<R>(
  sha1Fn: (data: Uint8Array<ArrayBuffer>) => R,
  namespace: string,
  name: string | Uint8Array,
): R extends Promise<unknown> ? Promise<string> : string {
  const hash = sha1Fn(uuidInput(namespace, name));
  return (
    hash instanceof Promise ? hash.then(uuidV5Bytes) : uuidV5Bytes(hash as Uint8Array)
  ) as R extends Promise<unknown> ? Promise<string> : string;
}

/**
 * UUIDv5 of `name` (UTF-8 bytes for a string) in `namespace`, hashed with the global Web Crypto
 * SHA-1. Rejects with `TypeError` for an invalid namespace or a string with a lone surrogate.
 *
 * ```ts
 * await uuidv5(UuidNamespaces.dns, 'python.org'); // '886313e1-3b8a-5372-9b90-0c9aee199e5d'
 * ```
 */
export async function uuidv5(namespace: string, name: string | Uint8Array): Promise<string> {
  return uuidV5With(sha1, namespace, name);
}

/**
 * Synchronous {@link uuidv5} with an injected SHA-1, for example `node:crypto`:
 * `createUuidv5((d) => createHash('sha1').update(d).digest())`. Throws `TypeError` for an invalid
 * namespace, a lone surrogate, or a `sha1Fn` that does not return at least 16 bytes synchronously.
 */
export function createUuidv5(
  sha1Fn: (data: Uint8Array) => Uint8Array | ArrayBuffer,
): (namespace: string, name: string | Uint8Array) => string {
  return (namespace, name) =>
    uuidV5With((d: Uint8Array) => new Uint8Array(sha1Fn(d)), namespace, name);
}
