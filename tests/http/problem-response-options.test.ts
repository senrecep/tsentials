import { Err, errorTypeToHttpStatus } from '../../src/errors/app-error.js';
import { ErrorMetadata } from '../../src/errors/error-metadata.js';
import {
  defaultErrorStatus,
  resultToCreated,
  resultToNoContent,
  resultToResponse,
  toProblemDetails,
  toProblemResponse,
} from '../../src/http/index.js';
import { idempotencyErrors } from '../../src/idempotency/errors.js';
import { Result } from '../../src/result/result.js';

const TRACE = '0af7651916cd43dd8448eb211c80319c';

describe('defaultErrorStatus', () => {
  it('maps the known codes', () => {
    expect(defaultErrorStatus(Err.conflict('Http.PreconditionFailed', 'x'))).toBe(412);
    expect(defaultErrorStatus(Err.failure('Http.PreconditionFailed', 'x'))).toBe(500);
    expect(defaultErrorStatus(Err.validation('Http.PreconditionRequired', 'x'))).toBe(428);
    expect(defaultErrorStatus(Err.validation('Http.UnsupportedMediaType', 'x'))).toBe(415);
    expect(defaultErrorStatus(Err.validation('Http.PayloadTooLarge', 'x'))).toBe(413);
    expect(defaultErrorStatus(idempotencyErrors.keyReused())).toBe(422);
    expect(defaultErrorStatus(idempotencyErrors.inFlight())).toBe(409);
    expect(defaultErrorStatus(idempotencyErrors.keyMissing())).toBe(400);
    expect(defaultErrorStatus(idempotencyErrors.keyInvalid())).toBe(400);
    expect(defaultErrorStatus(idempotencyErrors.scopeRequired())).toBe(400);
  });

  it('falls back to the type status, ignoring prototype keys', () => {
    expect(defaultErrorStatus(Err.notFound('User.NotFound', 'x'))).toBe(404);
    expect(defaultErrorStatus(Err.validation('constructor', 'x'))).toBe(400);
  });
});

describe('statusOf', () => {
  it('picks the primary error and keeps the type title only for the type status', () => {
    const errors = [
      Err.validation('Name.Empty', 'name'),
      Err.conflict('Http.PreconditionFailed', 'stale'),
    ];
    expect(toProblemDetails(errors)).toMatchObject({
      status: 412,
      title: 'Precondition Failed',
      detail: 'stale',
    });
    expect(
      toProblemDetails(errors, { statusOf: (e) => errorTypeToHttpStatus(e.type) }),
    ).toMatchObject({ status: 409, title: 'Conflict', detail: 'stale' });
    expect(toProblemDetails([idempotencyErrors.keyReused()])).toMatchObject({
      status: 422,
      title: 'Unprocessable Entity',
    });
  });

  it('replaces the detail', () => {
    expect(toProblemDetails([Err.notFound('A', 'a')], { detail: 'other' }).detail).toBe('other');
  });
});

describe('idempotency codes', () => {
  it('writes a top-level code and retry-after for InFlight', async () => {
    const res = toProblemResponse([idempotencyErrors.inFlight(1500)], {
      statusOf: defaultErrorStatus,
    });
    expect(res.status).toBe(409);
    expect(res.headers.get('retry-after')).toBe('2');
    expect(await res.json()).toMatchObject({ code: 'Idempotency.InFlight' });
    expect(toProblemResponse([idempotencyErrors.inFlight(10)]).headers.get('retry-after')).toBe(
      '1',
    );
  });

  it('lets headers and extensions win and skips retry-after without metadata', async () => {
    const res = toProblemResponse([idempotencyErrors.inFlight(5000)], {
      headers: { 'retry-after': '9' },
      extensions: { code: 'Mine' },
    });
    expect(res.headers.get('retry-after')).toBe('9');
    expect(((await res.json()) as { code: string }).code).toBe('Mine');
    expect(toProblemResponse([idempotencyErrors.inFlight()]).headers.has('retry-after')).toBe(
      false,
    );
    const bad = Err.conflict(
      'Idempotency.InFlight',
      'x',
      ErrorMetadata.fromRecord({ retryAfterMs: '5' }),
    );
    expect(toProblemResponse([bad]).headers.has('retry-after')).toBe(false);
    for (const retryAfterMs of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      const error = Err.conflict(
        'Idempotency.InFlight',
        'x',
        ErrorMetadata.fromRecord({ retryAfterMs }),
      );
      expect(toProblemResponse([error]).headers.has('retry-after')).toBe(false);
    }
  });

  it('writes no retry-after for other codes', () => {
    const error = Err.conflict('Other', 'x', ErrorMetadata.fromRecord({ retryAfterMs: 5000 }));
    expect(toProblemResponse([error]).headers.has('retry-after')).toBe(false);
    expect(toProblemDetails([idempotencyErrors.keyMissing()])['code']).toBe(
      'Idempotency.KeyMissing',
    );
    expect(toProblemDetails([Err.notFound('A', 'a')])).not.toHaveProperty('code');
  });
});

describe('request context', () => {
  const request = (headers: Record<string, string> = {}) =>
    new Request('https://api.example.com/items/7?token=secret', { method: 'PUT', headers });

  it('writes instance (path by default) and a valid trace id', () => {
    const body = toProblemDetails([Err.notFound('A', 'a')], {
      request: request({ traceparent: `00-${TRACE}-b7ad6b7169203331-01` }),
    });
    expect(body.instance).toBe('/items/7');
    expect(body['traceId']).toBe(TRACE);
    expect(Object.keys(body)).toEqual([
      'type',
      'title',
      'status',
      'detail',
      'instance',
      'traceId',
      'errorCodes',
    ]);
  });

  it('supports methodAndPath, none and extension overrides', () => {
    const errors = [Err.notFound('A', 'a')];
    const traced = request({ traceparent: `00-${TRACE}-b7ad6b7169203331-01` });
    expect(toProblemDetails(errors, { request: traced, instance: 'methodAndPath' }).instance).toBe(
      'PUT /items/7',
    );
    const none = toProblemDetails(errors, { request: traced, instance: 'none', traceId: 'none' });
    expect(none).not.toHaveProperty('instance');
    expect(none).not.toHaveProperty('traceId');
    const over = toProblemDetails(errors, {
      request: traced,
      extensions: { instance: 'x', traceId: 'y' },
    });
    expect(over.instance).toBe('x');
    expect(over['traceId']).toBe('y');
  });

  it('skips an invalid traceparent', () => {
    const errors = [Err.notFound('A', 'a')];
    for (const traceparent of [
      'nope',
      `ff-${TRACE}-b7ad6b7169203331-01`,
      `00-${'0'.repeat(32)}-b7ad6b7169203331-01`,
      `00-${TRACE.toUpperCase()}-b7ad6b7169203331-01`,
    ]) {
      expect(toProblemDetails(errors, { request: request({ traceparent }) })).not.toHaveProperty(
        'traceId',
      );
    }
    expect(toProblemDetails(errors, { request: request() })).not.toHaveProperty('traceId');
  });

  it('is unchanged without a request', () => {
    expect(toProblemDetails([Err.notFound('A', 'a')])).not.toHaveProperty('instance');
  });
});

describe('success options', () => {
  it('replaces the status and adds headers', async () => {
    const res = resultToResponse(Result.success({ id: 1 }), {
      success: { status: 202, headers: (v) => ({ 'x-id': String(v.id) }) },
    });
    expect(res.status).toBe(202);
    expect(res.headers.get('x-id')).toBe('1');
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.json()).toEqual({ id: 1 });
    const typed = resultToResponse(Result.success('a'), {
      success: { headers: { 'content-type': 'application/vnd.x+json' } },
    });
    expect(typed.headers.get('content-type')).toBe('application/vnd.x+json');
  });

  it('sends no body for 204, 205 and 304', () => {
    for (const status of [204, 205, 304]) {
      expect(resultToResponse(Result.success(1), { success: { status } }).body).toBeNull();
    }
    expect(resultToResponse(Result.ok(), { success: { status: 200 } }).body).toBeNull();
  });

  it('resultToCreated adds Location and keeps other headers', async () => {
    const res = resultToCreated(Result.success({ id: 7 }), (v) => `/items/${v.id}`, {
      success: { headers: { 'x-a': '1' } },
    });
    expect(res.status).toBe(201);
    expect(res.headers.get('location')).toBe('/items/7');
    expect(res.headers.get('x-a')).toBe('1');
    expect(await res.json()).toEqual({ id: 7 });
    const fn = resultToCreated(Result.success(1), () => undefined, {
      success: { status: 200, headers: () => ({ 'x-b': '2' }) },
    });
    expect(fn.status).toBe(200);
    expect(fn.headers.has('location')).toBe(false);
    expect(fn.headers.get('x-b')).toBe('2');
    expect(resultToCreated(Result.failure<number>(Err.notFound('A', 'a')), () => '/x').status).toBe(
      404,
    );
    expect(
      resultToCreated(Result.success(1), () => '/x', { success: { status: undefined } }).status,
    ).toBe(201);
  });

  it('resultToResponse throws for a value JSON cannot write', () => {
    expect(() => resultToResponse(Result.success(() => 1))).toThrow(TypeError);
    expect(() => resultToResponse(Result.success(Symbol('s')))).toThrow(TypeError);
  });

  it('resultToNoContent answers 204 for every success', () => {
    const res = resultToNoContent(Result.success({ id: 1 }), {
      success: { headers: { 'x-a': '1' } },
    });
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
    expect(res.headers.get('x-a')).toBe('1');
    expect(resultToNoContent(Result.success(1)).status).toBe(204);
    expect(resultToNoContent(Result.failure(Err.conflict('A', 'a'))).status).toBe(409);
  });
});
