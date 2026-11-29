import { ErrorType } from '../../src/errors/error-type.js';
import {
  ConditionalErrorCodes,
  ConditionalErrors,
  checkIfMatch,
  computeETag,
  etagFromVersion,
  ifMatches,
  ifMatchVersion,
  notModified,
  withValidators,
} from '../../src/http/conditional.js';
import { Result } from '../../src/result/result.js';

const req = (method: string, headers: Record<string, string> = {}) =>
  new Request('https://api.example.com/items/1', { method, headers });

describe('ConditionalErrors', () => {
  it('has the codes and types', () => {
    expect(ConditionalErrors.preconditionFailed).toMatchObject({
      code: ConditionalErrorCodes.PreconditionFailed,
      type: ErrorType.Conflict,
    });
    expect(ConditionalErrors.preconditionRequired.type).toBe(ErrorType.Validation);
    expect(ConditionalErrors.invalidIfMatch.code).toBe(ConditionalErrorCodes.InvalidIfMatch);
  });
});

describe('ifMatches', () => {
  it('returns a VoidResult', () => {
    expect(ifMatches(req('GET', { 'if-match': '"2"' }), { etag: '"1"' })).toEqual(Result.ok());
    expect(ifMatches(req('PUT', { 'if-match': '"1"' }), { etag: '"1"' }).ok).toBe(true);
    expect(ifMatches(req('PUT'), { etag: '"1"' }, { required: true })).toEqual(
      Result.failure(ConditionalErrors.preconditionRequired),
    );
    expect(ifMatches(req('PUT', { 'if-match': 'x' }), { etag: '"1"' })).toEqual(
      Result.failure(ConditionalErrors.invalidIfMatch),
    );
    expect(ifMatches(req('PUT', { 'if-match': '"2"' }), { etag: '"1"' })).toEqual(
      Result.failure(ConditionalErrors.preconditionFailed),
    );
  });
});

describe('checkIfMatch problem body', () => {
  it('has title, status, detail, code and errorCodes; type on 412 and 400; errors on 428 and 400', async () => {
    const res = checkIfMatch(req('PUT', { 'if-match': '"2"' }), { etag: '"1"' });
    expect(await res?.json()).toEqual({
      type: 'https://tools.ietf.org/html/rfc9110#section-15.5.13',
      title: 'Precondition Failed',
      status: 412,
      detail: ConditionalErrors.preconditionFailed.description,
      code: ConditionalErrorCodes.PreconditionFailed,
      errorCodes: [ConditionalErrorCodes.PreconditionFailed],
    });
    const invalid = checkIfMatch(req('PUT', { 'if-match': 'x' }), {});
    expect(await invalid?.json()).toMatchObject({
      type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
      status: 400,
      title: 'Invalid If-Match header',
      errors: [{ code: ConditionalErrorCodes.InvalidIfMatch }],
    });
    const required = await checkIfMatch(req('PUT'), {}, { required: true })?.json();
    expect(required).not.toHaveProperty('type');
    expect(required).toMatchObject({
      status: 428,
      code: ConditionalErrorCodes.PreconditionRequired,
      errors: [{ code: ConditionalErrorCodes.PreconditionRequired }],
    });
  });
});

describe('etagFromVersion', () => {
  it('formats opaque values and hashes the rest', async () => {
    expect(await etagFromVersion(7)).toBe('"7"');
    expect(await etagFromVersion(7n, { weak: true })).toBe('W/"7"');
    expect(await etagFromVersion('a b')).toBe(await computeETag('a b'));
    expect(await etagFromVersion('a b', { weak: true })).toBe(
      await computeETag('a b', { weak: true }),
    );
    expect(await etagFromVersion(null)).toBeUndefined();
    expect(await etagFromVersion(undefined)).toBeUndefined();
    expect(await etagFromVersion('')).toBeUndefined();
  });
});

describe('ifMatchVersion', () => {
  it('reads exactly one strong tag', () => {
    expect(ifMatchVersion(req('PUT', { 'if-match': ' "7" ' }))).toBe('7');
    expect(ifMatchVersion(req('PUT', { 'if-match': '""' }))).toBe('');
    expect(ifMatchVersion(req('PUT'))).toBeUndefined();
    expect(ifMatchVersion(req('PUT', { 'if-match': '*' }))).toBeUndefined();
    expect(ifMatchVersion(req('PUT', { 'if-match': 'W/"7"' }))).toBeUndefined();
    expect(ifMatchVersion(req('PUT', { 'if-match': '"7", "8"' }))).toBeUndefined();
    expect(ifMatchVersion(req('PUT', { 'if-match': 'bad' }))).toBeUndefined();
  });

  it('returns the hash, not the version, for a version that etagFromVersion hashes', async () => {
    const etag = (await etagFromVersion('v 1')) as string;
    const request = req('PUT', { 'if-match': etag });
    expect(ifMatchVersion(request)).toBe(etag.slice(1, -1));
    expect(ifMatchVersion(request)).not.toBe('v 1');
    expect(ifMatches(request, { etag }).ok).toBe(true);
  });
});

describe('withValidators', () => {
  it('copies the response and sets ETag and Last-Modified', async () => {
    const original = Response.json(
      { id: 1 },
      { status: 200, statusText: 'OK', headers: { 'x-a': '1' } },
    );
    const at = new Date('2024-06-01T00:00:00.900Z');
    const res = withValidators(original, { etag: '"7"', lastModified: at });
    expect(res.headers.get('etag')).toBe('"7"');
    expect(res.headers.get('last-modified')).toBe('Sat, 01 Jun 2024 00:00:00 GMT');
    expect(res.headers.get('x-a')).toBe('1');
    expect(res.statusText).toBe('OK');
    expect(await res.json()).toEqual({ id: 1 });
    expect(withValidators(new Response('x'), {}).headers.has('etag')).toBe(false);
  });

  it('pairs with notModified', () => {
    const current = { etag: '"7"' };
    const fresh = notModified(req('GET'), current) ?? withValidators(new Response('x'), current);
    expect(fresh.status).toBe(200);
    expect(fresh.headers.get('etag')).toBe('"7"');
  });
});
