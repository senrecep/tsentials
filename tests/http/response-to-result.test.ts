import { ErrorType } from '../../src/errors/error-type.js';
import { responseToResult } from '../../src/http/fetch-result.js';
import { HttpErrorMetadataKeys } from '../../src/http/response-metadata.js';

const json = (body: unknown, status = 200, type = 'application/json'): Response =>
  new Response(body === undefined ? '' : JSON.stringify(body), {
    status,
    headers: { 'content-type': type },
  });

describe('responseToResult', () => {
  it('parses a 2xx JSON body', async () => {
    const r = await responseToResult<{ id: number }>(json({ id: 7 }));
    expect(r).toEqual({ ok: true, value: { id: 7 } });
  });

  it('maps an error status and reads ProblemDetails like fetchResult', async () => {
    const res = json(
      { title: 'Not Found', detail: 'User 7 was not found.', errorCodes: ['User.NotFound'] },
      404,
      'application/problem+json',
    );
    const r = await responseToResult(res);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]?.code).toBe('User.NotFound');
    expect(r.errors[0]?.type).toBe(ErrorType.NotFound);
    expect(r.errors[0]?.description).toBe('User 7 was not found.');
    expect(r.errors[0]?.metadata?.get(HttpErrorMetadataKeys.HttpStatus)).toBe(404);
  });

  it('treats an empty JSON body as NotFound unless allowEmptyBody', async () => {
    const empty = await responseToResult(json(undefined));
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.errors[0]?.code).toBe('NotFound');
    const allowed = await responseToResult(json(undefined), { allowEmptyBody: true });
    expect(allowed).toEqual({ ok: true, value: undefined });
  });

  it('reads the body as text with responseType', async () => {
    const r = await responseToResult<string>(new Response('a,b'), { responseType: 'text' });
    expect(r).toEqual({ ok: true, value: 'a,b' });
  });

  it('turns a malformed JSON body into a Validation failure', async () => {
    const res = new Response('{oops', { headers: { 'content-type': 'application/json' } });
    const r = await responseToResult(res);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.type).toBe(ErrorType.Validation);
  });

  it('rejects when the body read fails after the signal is aborted', async () => {
    const controller = new AbortController();
    const res = new Response(
      new ReadableStream({
        start(c) {
          controller.abort();
          c.error(new DOMException('aborted', 'AbortError'));
        },
      }),
      { headers: { 'content-type': 'application/json' } },
    );
    await expect(responseToResult(res, { signal: controller.signal })).rejects.toThrow('aborted');
  });
});
