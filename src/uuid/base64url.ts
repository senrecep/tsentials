/** Base64url (RFC 4648 section 5) without padding, shared by uuid, idempotency, http and pagination. */

/** Base64url without padding. */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** Bytes of an unpadded base64url string, or `undefined` when it is empty or not base64url. */
export function fromBase64Url(value: string): Uint8Array | undefined {
  if (value.length === 0 || value.length % 4 === 1 || !BASE64URL.test(value)) return undefined;
  const padded =
    value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  // The checks above leave only valid, correctly padded base64, which `atob` never rejects.
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
