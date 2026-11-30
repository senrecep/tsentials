import { type AppError, Err } from '../../src/errors/app-error.js';
import { ErrorMetadata } from '../../src/errors/error-metadata.js';
import { ErrorType } from '../../src/errors/error-type.js';
import {
  type ProblemDetails,
  type ProblemDetailsOptions,
  type ProblemErrorEntry,
  problemDetailsToErrors,
  SERVER_ERROR_DETAIL,
  toProblemDetails,
  toProblemResponse,
  withProblemDetails,
} from '../../src/http/index.js';
import { toCamelCase } from '../../src/string/index.js';

const at = (field: string, code: string, description: string) =>
  Err.validation(code, description, ErrorMetadata.forField(field));

const roundTrip = async (
  errors: Parameters<typeof toProblemDetails>[0],
  options?: ProblemDetailsOptions,
) => {
  const response = toProblemResponse(errors, options);
  return problemDetailsToErrors(response.status, await response.json());
};

const view = (errors: readonly AppError[]) =>
  errors.map((e) => [e.code, e.type, e.description, ErrorMetadata.getField(e.metadata)]);

describe('5xx detail hiding', () => {
  const exception = {
    exception: 'TypeError',
    exceptionType: 'TypeError',
    exceptionMessage: 'secret',
    exceptionStackTrace: 'at x',
    innerException: { exceptionMessage: 'inner' },
    innerExceptions: { 0: 'a' },
    stackTrace: 'at y',
    tenant: 'acme',
  };

  it('hides the detail and the exception members of a 5xx body', () => {
    const body = toProblemDetails([Err.unexpected('Db.Down', 'connection string x')], {
      detail: 'explicit',
      extensions: exception,
    });
    expect(body).toEqual({
      type: 'https://tools.ietf.org/html/rfc9110#section-15.6.1',
      title: 'Unexpected Error',
      status: 500,
      detail: SERVER_ERROR_DETAIL,
      tenant: 'acme',
      errorCodes: ['Db.Down'],
    });
  });

  it('decides after the status option and keeps everything with exposeExceptionDetails', () => {
    const notFound = Err.notFound('User.NotFound', 'gone');
    expect(toProblemDetails([notFound], { status: 503 }).detail).toBe(SERVER_ERROR_DETAIL);
    expect(toProblemDetails([Err.unexpected('X', 'x')], { status: 400 }).detail).toBe('x');
    const exposed = toProblemDetails([Err.unexpected('X', 'x')], {
      exposeExceptionDetails: true,
      extensions: exception,
    });
    expect(exposed).toMatchObject({ detail: 'x', ...exception });
    expect(toProblemDetails([Err.failure('F', 'f')]).detail).toBe(SERVER_ERROR_DETAIL);
  });

  it('keeps the Validation errors of a 5xx body', () => {
    const body = toProblemDetails([Err.validation('Name', 'name'), Err.unexpected('X', 'x')]);
    expect(body.errors).toEqual([{ code: 'Name', description: 'name' }]);
  });

  it('hides the primary error in messages and allErrors under a 5xx status override', () => {
    const conflict = Err.conflict('Upstream', 'token=abc', ErrorMetadata.fromRecord({ id: 1 }));
    const body = toProblemDetails([conflict], {
      status: 503,
      errorFields: { messages: true, allErrors: true },
    });
    expect(body.messages).toEqual([SERVER_ERROR_DETAIL]);
    expect(body.errors).toEqual([
      { code: 'Upstream', description: SERVER_ERROR_DETAIL, type: 'Conflict', numericType: 3 },
    ]);
    const exposed = toProblemDetails([conflict], {
      status: 503,
      exposeExceptionDetails: true,
      errorFields: { messages: true },
    });
    expect(exposed.messages).toEqual(['token=abc']);
  });

  it('hides the primary error of a withProblemDetails mapper with a 5xx status', async () => {
    const handler = withProblemDetails(
      () => {
        throw new Error('boom');
      },
      {
        errorFields: { allErrors: true },
        mappers: [() => ({ status: 502, errors: [Err.conflict('Upstream', 'upstream text')] })],
      },
    );
    const body = await (await handler(new Request('https://x.test/'))).json();
    expect(JSON.stringify(body)).not.toContain('upstream text');
  });

  it('hides the mapper detail of withProblemDetails for a 5xx status', async () => {
    const handler = withProblemDetails(
      () => {
        throw new Error('boom');
      },
      { mappers: [() => ({ status: 502, detail: 'upstream said secret' })] },
    );
    const body = await (await handler(new Request('https://x.test/'))).json();
    expect(body).toMatchObject({ status: 502, detail: SERVER_ERROR_DETAIL });
  });
});

describe('errorFields', () => {
  const errors = [
    at('name', 'Name.Empty', 'Name is required.'),
    Err.unexpected('Db.Down', 'secret', ErrorMetadata.fromRecord({ host: 'db1' })),
    Err.conflict('User.Exists', 'taken', ErrorMetadata.fromRecord({ id: 7 })),
  ];

  it('writes every error with allErrors, hiding 5xx errors', () => {
    const body = toProblemDetails(errors, { errorFields: { allErrors: true, messages: true } });
    expect(body.errors).toEqual([
      {
        code: 'Name.Empty',
        description: 'Name is required.',
        type: 'Validation',
        numericType: 2,
        metadata: { field: 'name' },
      },
      { code: 'Db.Down', description: SERVER_ERROR_DETAIL, type: 'Unexpected', numericType: 1 },
      {
        code: 'User.Exists',
        description: 'taken',
        type: 'Conflict',
        numericType: 3,
        metadata: { id: 7 },
      },
    ]);
    expect(body.messages).toEqual(['Name is required.', SERVER_ERROR_DETAIL, 'taken']);
  });

  it('keeps 5xx errors with exposeExceptionDetails', () => {
    const body = toProblemDetails(errors, {
      exposeExceptionDetails: true,
      errorFields: { allErrors: true, messages: true },
    });
    expect(body.messages).toEqual(['Name is required.', 'secret', 'taken']);
    expect(body.errors).toContainEqual({
      code: 'Db.Down',
      description: 'secret',
      type: 'Unexpected',
      numericType: 1,
      metadata: { host: 'db1' },
    });
  });

  it('leaves out errorCodes and errors when asked', () => {
    const body = toProblemDetails(errors, {
      errorFields: { codes: false, validationErrors: false },
    });
    expect(body).not.toHaveProperty('errorCodes');
    expect(body).not.toHaveProperty('errors');
    expect(body).not.toHaveProperty('messages');
  });
});

describe('errorsShape', () => {
  const errors = [
    at('Items[0].Sku', 'Sku.Empty', 'Sku is required.'),
    at('Items[0].Sku', 'Sku.Format', 'Sku is malformed.'),
    at('Email', 'Email.Format', 'Email is invalid.'),
    Err.validation('Order.Empty', 'The order has no items.'),
  ];

  it('writes a dictionary keyed by code', () => {
    expect(toProblemDetails(errors, { errorsShape: 'dictionary' }).errors).toEqual({
      'Sku.Empty': ['Sku is required.'],
      'Sku.Format': ['Sku is malformed.'],
      'Email.Format': ['Email is invalid.'],
      'Order.Empty': ['The order has no items.'],
    });
  });

  it('writes byField, renaming segments with fieldName', () => {
    expect(
      toProblemDetails(errors, { errorsShape: 'byField', fieldName: toCamelCase }).errors,
    ).toEqual({
      'items[0].sku': ['Sku is required.', 'Sku is malformed.'],
      email: ['Email is invalid.'],
      'Order.Empty': ['The order has no items.'],
    });
    expect(
      toProblemDetails([Err.notFound('A', 'a')], { errorsShape: 'byField' }),
    ).not.toHaveProperty('errors');
  });

  it('reads back the list shape', async () => {
    expect(view(await roundTrip(errors))).toEqual([
      ['Sku.Empty', ErrorType.Validation, 'Sku is required.', undefined],
      ['Sku.Format', ErrorType.Validation, 'Sku is malformed.', undefined],
      ['Email.Format', ErrorType.Validation, 'Email is invalid.', undefined],
      ['Order.Empty', ErrorType.Validation, 'The order has no items.', undefined],
    ]);
  });

  it('reads back the dictionary shape', async () => {
    expect(view(await roundTrip(errors, { errorsShape: 'dictionary' }))).toEqual([
      ['Sku.Empty', ErrorType.Validation, 'Sku is required.', undefined],
      ['Sku.Format', ErrorType.Validation, 'Sku is malformed.', undefined],
      ['Email.Format', ErrorType.Validation, 'Email is invalid.', undefined],
      ['Order.Empty', ErrorType.Validation, 'The order has no items.', undefined],
    ]);
  });

  it('reads back the byField shape as field errors, without duplicates', async () => {
    expect(view(await roundTrip(errors, { errorsShape: 'byField' }))).toEqual([
      ['Order.Empty', ErrorType.Validation, 'The order has no items.', undefined],
      ['Items[0].Sku', ErrorType.Validation, 'Sku is required.', 'Items[0].Sku'],
      ['Items[0].Sku', ErrorType.Validation, 'Sku is malformed.', 'Items[0].Sku'],
      ['Email', ErrorType.Validation, 'Email is invalid.', 'Email'],
    ]);
  });

  it('reads back the byField shape of a mixed body once per error', async () => {
    const mixed = [
      at('name', 'Name.Empty', 'Name is required.'),
      Err.conflict('User.Exists', 'taken'),
    ];
    const body = toProblemDetails(mixed, { errorsShape: 'byField' });
    expect(body.errorCodes).toEqual(['User.Exists']);
    expect(view(await roundTrip(mixed, { errorsShape: 'byField' }))).toEqual([
      ['User.Exists', ErrorType.Conflict, 'taken', undefined],
      ['name', ErrorType.Validation, 'Name is required.', 'name'],
    ]);
  });

  it('keeps the non-Validation codes of a byField body with a Validation status', async () => {
    const mixed = [at('name', 'Name.Empty', 'Name is required.'), Err.unexpected('X', 'x')];
    expect(view(await roundTrip(mixed, { status: 400, errorsShape: 'byField' }))).toEqual([
      ['X', ErrorType.Validation, 'x', undefined],
      ['name', ErrorType.Validation, 'Name is required.', 'name'],
    ]);
  });

  it('lists a code shared by a field error and a code-keyed error', () => {
    const shared = [
      at('a', 'Req', 'a is required.'),
      Err.validation('Req', 'Something is required.'),
    ];
    const body = toProblemDetails(shared, { errorsShape: 'byField' });
    expect(body.errorCodes).toEqual(['Req']);
    expect(body.errors).toEqual({ a: ['a is required.'], Req: ['Something is required.'] });
    const withoutErrors = toProblemDetails(shared, {
      errorsShape: 'byField',
      errorFields: { validationErrors: false },
    });
    expect(withoutErrors.errorCodes).toEqual(['Req']);
  });

  it('keeps every code in byField when errors is not written or is allErrors', () => {
    const one = [at('name', 'Name.Empty', 'Name is required.')];
    for (const errorFields of [{ validationErrors: false }, { allErrors: true }]) {
      expect(toProblemDetails(one, { errorsShape: 'byField', errorFields }).errorCodes).toEqual([
        'Name.Empty',
      ]);
    }
  });

  it('reads a dictionary without errorCodes back with the codes as fields', async () => {
    const back = await roundTrip([Err.validation('Name.Empty', 'Name is required.')], {
      errorsShape: 'dictionary',
      errorFields: { codes: false },
    });
    expect(view(back)).toEqual([
      ['Name.Empty', ErrorType.Validation, 'Name is required.', 'Name.Empty'],
    ]);
  });

  it('reads back allErrors exactly, metadata included', async () => {
    const all = [...errors, Err.conflict('User.Exists', 'taken')];
    const back = await roundTrip(all, { errorFields: { allErrors: true } });
    expect(back.map((e) => Err.toJSON(e))).toEqual(all.map((e) => Err.toJSON(e)));
  });

  it('reads back messages and no codes as the status error', async () => {
    const back = await roundTrip([Err.notFound('User.NotFound', 'gone')], {
      errorFields: { codes: false, messages: true },
    });
    expect(view(back)).toEqual([['Http.404', ErrorType.NotFound, 'gone', undefined]]);
  });
});

describe('ProblemDetails type', () => {
  it('narrows errors with Array.isArray', () => {
    const body: ProblemDetails = toProblemDetails([Err.validation('A', 'a')]);
    if (Array.isArray(body.errors)) {
      expectTypeOf(body.errors).toEqualTypeOf<ProblemErrorEntry[]>();
      expectTypeOf(body.errors[0]?.code).toEqualTypeOf<string | undefined>();
    } else if (body.errors !== undefined) {
      expectTypeOf(body.errors['A']).toEqualTypeOf<readonly string[] | undefined>();
    }
    expect(Array.isArray(body.errors)).toBe(true);
  });
});
