import {
  type AppError,
  type DomainKindError,
  Err,
  errorTypeToHttpStatus,
  type NotFoundError,
} from '../../src/errors/app-error.js';
import { ErrorMetadata } from '../../src/errors/error-metadata.js';
import { ErrorType } from '../../src/errors/error-type.js';

describe('Err factory', () => {
  it('creates failure error with defaults', () => {
    const err = Err.failure();
    expect(err.code).toBe('Failure');
    expect(err.type).toBe(ErrorType.Failure);
    expect(err.metadata).toBeUndefined();
  });

  it('creates validation error with custom code and description', () => {
    const err = Err.validation('User.Email', 'Email is invalid');
    expect(err.code).toBe('User.Email');
    expect(err.description).toBe('Email is invalid');
    expect(err.type).toBe(ErrorType.Validation);
  });

  it('creates notFound error', () => {
    const err = Err.notFound('User.NotFound', 'User not found');
    expect(err.type).toBe(ErrorType.NotFound);
    expect(err.code).toBe('User.NotFound');
  });

  it('creates unauthorized error', () => {
    const err = Err.unauthorized();
    expect(err.type).toBe(ErrorType.Unauthorized);
    expect(err.code).toBe('Unauthorized');
    expect(err.description).toBe("An 'Unauthorized' error has occurred.");
  });

  it('creates forbidden error', () => {
    const err = Err.forbidden();
    expect(err.type).toBe(ErrorType.Forbidden);
    expect(err.code).toBe('Forbidden');
  });

  it('creates conflict error', () => {
    const err = Err.conflict('User.EmailTaken', 'Email already in use');
    expect(err.type).toBe(ErrorType.Conflict);
    expect(err.code).toBe('User.EmailTaken');
  });

  it('creates unexpected error', () => {
    const err = Err.unexpected();
    expect(err.type).toBe(ErrorType.Unexpected);
    expect(err.code).toBe('Unexpected');
  });

  it('creates error with metadata', () => {
    const meta = ErrorMetadata.fromRecord({ key: 'value' });
    const err = Err.validation('Test', 'Message', meta);
    expect(err.metadata).toBe(meta);
  });

  it('creates error from exception', () => {
    const nativeErr = new Error('Connection refused');
    const err = Err.fromException(nativeErr);
    expect(err.description).toBe('Connection refused');
    expect(err.type).toBe(ErrorType.Unexpected);
    expect(err.metadata).toBeDefined();
  });

  it('creates error from exception with custom type', () => {
    const err = Err.fromException(new Error('boom'), ErrorType.Validation);
    expect(err.type).toBe(ErrorType.Validation);
  });

  it('creates error from exception with custom code', () => {
    const err = Err.fromException(new Error('boom'), ErrorType.Unexpected, 'Custom.Code');
    expect(err.code).toBe('Custom.Code');
  });

  it('creates error from exception with custom metadata', () => {
    const extra = ErrorMetadata.fromRecord({ extra: true });
    const err = Err.fromException(new Error('boom'), ErrorType.Unexpected, undefined, extra);
    expect(err.metadata).toBeDefined();
    expect(ErrorMetadata.toRecord(err.metadata!)['extra']).toBe(true);
  });

  it('creates error from string exception', () => {
    const err = Err.fromException('plain string error');
    expect(err.description).toBe('plain string error');
    expect(err.code).toBe('Error');
  });

  it('creates error from null exception', () => {
    const err = Err.fromException(null);
    expect(err.description).toBe('null');
  });

  it('is immutable (Object.freeze)', () => {
    const err = Err.validation('X', 'Y');
    expect(Object.isFrozen(err)).toBe(true);
  });

  it('combines multiple errors', () => {
    const e1 = Err.validation('A', 'First');
    const e2 = Err.validation('B', 'Second');
    const combined = Err.combine(e1, e2);
    expect(combined).toHaveLength(2);
    expect(combined[0]).toBe(e1);
    expect(combined[1]).toBe(e2);
  });

  it('compares errors structurally with equals()', () => {
    const a = Err.validation('User.Email', 'Invalid');
    const b = Err.validation('User.Email', 'Invalid');
    const c = Err.validation('User.Phone', 'Invalid');
    expect(Err.equals(a, b)).toBe(true);
    expect(Err.equals(a, c)).toBe(false);
  });

  it('equals returns false when types differ', () => {
    const a = Err.validation('Code', 'Desc');
    const b = Err.notFound('Code', 'Desc');
    expect(Err.equals(a, b)).toBe(false);
  });

  it('equals returns false when descriptions differ', () => {
    const a = Err.validation('Code', 'First');
    const b = Err.validation('Code', 'Second');
    expect(Err.equals(a, b)).toBe(false);
  });

  it('equals returns false when codes differ', () => {
    const a = Err.validation('A', 'Desc');
    const b = Err.validation('B', 'Desc');
    expect(Err.equals(a, b)).toBe(false);
  });
});

describe('Err default codes', () => {
  it.each([
    ['Failure', Err.failure(), 'A failure has occurred.'],
    ['Unexpected', Err.unexpected(), 'An unexpected error has occurred.'],
    ['Validation', Err.validation(), 'A validation error has occurred.'],
    ['Conflict', Err.conflict(), 'A conflict error has occurred.'],
    ['NotFound', Err.notFound(), "A 'Not Found' error has occurred."],
    ['Unauthorized', Err.unauthorized(), "An 'Unauthorized' error has occurred."],
    ['Forbidden', Err.forbidden(), "A 'Forbidden' error has occurred."],
    ['Unknown', Err.unknown(), 'An unknown error has occurred.'],
    ['Domain', Err.domain(), 'A domain rule rejected the operation.'],
  ])('%s() uses the bare type name as code', (code, err, description) => {
    expect(err.code).toBe(code);
    expect(err.type).toBe(code);
    expect(err.description).toBe(description);
  });

  it('keeps the default code when only the description is given', () => {
    expect(Err.notFound(undefined, 'Missing').code).toBe('NotFound');
  });
});

describe('Err.unknown', () => {
  it('creates an Unknown error with defaults', () => {
    const err = Err.unknown();
    expect(err.code).toBe('Unknown');
    expect(err.description).toBe('An unknown error has occurred.');
    expect(err.type).toBe(ErrorType.Unknown);
    expect(err.metadata).toBeUndefined();
  });

  it('accepts code, description and metadata', () => {
    const meta = ErrorMetadata.fromRecord({ k: 'v' });
    const err = Err.unknown('X.Unknown', 'Something', meta);
    expect(err).toEqual({
      code: 'X.Unknown',
      description: 'Something',
      type: 'Unknown',
      metadata: meta,
    });
  });
});

describe('Err.fromException — exception details', () => {
  it('defaults to Unexpected with the constructor name as code', () => {
    class DbError extends Error {}
    const err = Err.fromException(new DbError('db down'));
    expect(err.type).toBe(ErrorType.Unexpected);
    expect(err.code).toBe('DbError');
    expect(err.description).toBe('db down');
  });

  it('stores exceptionStackTrace and innerException from cause', () => {
    const err = Err.fromException(new Error('top', { cause: new TypeError('inner') }));
    expect(typeof err.metadata?.get('exceptionStackTrace')).toBe('string');
    const inner = err.metadata?.get('innerException') as ErrorMetadata;
    expect(inner.get('exceptionType')).toBe('TypeError');
  });

  it('keeps exception details over supplied metadata on key collision', () => {
    const extra = ErrorMetadata.fromRecord({ exceptionMessage: 'overridden?', traceId: 'abc' });
    const err = Err.fromException(new Error('real'), ErrorType.Unexpected, undefined, extra);
    expect(err.metadata?.get('exceptionMessage')).toBe('real');
    expect(err.metadata?.get('traceId')).toBe('abc');
  });
});

describe('Err.combine — flattening', () => {
  it('flattens errors and error arrays preserving order', () => {
    const [e1, e2, e3, e4] = ['A', 'B', 'C', 'D'].map((c) => Err.validation(c, c)) as [
      ReturnType<typeof Err.validation>,
      ReturnType<typeof Err.validation>,
      ReturnType<typeof Err.validation>,
      ReturnType<typeof Err.validation>,
    ];
    expect(Err.combine(e1, [e2, e3], e4)).toEqual([e1, e2, e3, e4]);
  });

  it('returns a new array and handles empty input', () => {
    const list = [Err.failure()];
    const combined = Err.combine(list);
    expect(combined).toEqual(list);
    expect(combined).not.toBe(list);
    expect(Err.combine()).toEqual([]);
    expect(Err.combine([], [])).toEqual([]);
  });
});

describe('Err.equals — metadata', () => {
  const meta = (r: Record<string, unknown>) => ErrorMetadata.fromRecord(r);

  it('is true when both have no metadata', () => {
    expect(Err.equals(Err.failure('A', 'a'), Err.failure('A', 'a'))).toBe(true);
  });

  it('is false when only one has metadata (even if empty)', () => {
    expect(Err.equals(Err.failure('A', 'a'), Err.failure('A', 'a', ErrorMetadata.empty()))).toBe(
      false,
    );
  });

  it('is true for distinct maps with the same entries', () => {
    expect(
      Err.equals(
        Err.failure('A', 'a', meta({ x: 1, y: 'z' })),
        Err.failure('A', 'a', meta({ y: 'z', x: 1 })),
      ),
    ).toBe(true);
  });

  it('is false when a value differs', () => {
    expect(
      Err.equals(Err.failure('A', 'a', meta({ x: 1 })), Err.failure('A', 'a', meta({ x: 2 }))),
    ).toBe(false);
  });

  it('is false when sizes differ', () => {
    expect(
      Err.equals(
        Err.failure('A', 'a', meta({ x: 1 })),
        Err.failure('A', 'a', meta({ x: 1, y: 2 })),
      ),
    ).toBe(false);
  });

  it('is false when keys differ with the same size', () => {
    expect(
      Err.equals(
        Err.failure('A', 'a', meta({ x: undefined })),
        Err.failure('A', 'a', meta({ y: undefined })),
      ),
    ).toBe(false);
  });

  it('compares values by reference (Object.is)', () => {
    expect(
      Err.equals(
        Err.failure('A', 'a', meta({ o: { n: 1 } })),
        Err.failure('A', 'a', meta({ o: { n: 1 } })),
      ),
    ).toBe(false);
    expect(
      Err.equals(
        Err.failure('A', 'a', meta({ n: Number.NaN })),
        Err.failure('A', 'a', meta({ n: Number.NaN })),
      ),
    ).toBe(true);
  });
});

describe('Err.equals — nested metadata', () => {
  const meta = (r: Record<string, unknown>) => ErrorMetadata.fromRecord(r);

  it('compares nested metadata maps by value', () => {
    const a = Err.failure('A', 'a', meta({ inner: meta({ x: 1, deep: meta({ y: 2 }) }) }));
    const b = Err.failure('A', 'a', meta({ inner: meta({ x: 1, deep: meta({ y: 2 }) }) }));
    const c = Err.failure('A', 'a', meta({ inner: meta({ x: 1, deep: meta({ y: 3 }) }) }));
    expect(Err.equals(a, b)).toBe(true);
    expect(Err.equals(a, c)).toBe(false);
  });

  it('compares a nested AppError cause chain by value', () => {
    const chain = (leaf: string) =>
      Err.failure(
        'Outer',
        'o',
        meta({ cause: Err.unexpected('Mid', 'm', meta({ cause: Err.notFound('Leaf', leaf) })) }),
      );
    expect(Err.equals(chain('l'), chain('l'))).toBe(true);
    expect(Err.equals(chain('l'), chain('other'))).toBe(false);
  });

  it('compares fromException metadata with an innerException chain by value', () => {
    const inner = new Error('inner');
    const outer = new Error('outer', { cause: inner });
    expect(Err.equals(Err.fromException(outer), Err.fromException(outer))).toBe(true);
  });

  it('does not treat a map and an error as equal', () => {
    const e = Err.failure('X', 'x');
    expect(
      Err.equals(
        Err.failure('A', 'a', meta({ v: e })),
        Err.failure('A', 'a', meta({ v: meta({}) })),
      ),
    ).toBe(false);
  });

  it('terminates on cyclic metadata', () => {
    const cyclic = () => {
      const m = new Map<string, unknown>([['x', 1]]);
      m.set('self', m);
      return m;
    };
    expect(Err.equals(Err.failure('A', 'a', cyclic()), Err.failure('A', 'a', cyclic()))).toBe(true);
    const other = new Map<string, unknown>([['x', 2]]);
    other.set('self', other);
    expect(Err.equals(Err.failure('A', 'a', cyclic()), Err.failure('A', 'a', other))).toBe(false);
  });
});

describe('AppError JSON serialization', () => {
  it('JSON.stringify emits code, description, type, numericType and metadata record', () => {
    const err = Err.validation(
      'User.Email',
      'Invalid',
      ErrorMetadata.fromRecord({ field: 'email' }),
    );
    expect(JSON.parse(JSON.stringify(err))).toEqual({
      code: 'User.Email',
      description: 'Invalid',
      type: 'Validation',
      numericType: 2,
      metadata: { field: 'email' },
    });
  });

  it('omits metadata when absent', () => {
    expect(JSON.parse(JSON.stringify(Err.notFound('X', 'Y')))).toEqual({
      code: 'X',
      description: 'Y',
      type: 'NotFound',
      numericType: 4,
    });
  });

  it.each([
    [Err.failure(), 0],
    [Err.unexpected(), 1],
    [Err.validation(), 2],
    [Err.conflict(), 3],
    [Err.notFound(), 4],
    [Err.unauthorized(), 5],
    [Err.forbidden(), 6],
    [Err.unknown(), 7],
  ])('numericType of %o is the ordinal %i', (err, n) => {
    expect(Err.toJSON(err).numericType).toBe(n);
  });

  it('serializes a nested innerException as a plain object', () => {
    const err = Err.fromException(new Error('top', { cause: new Error('inner') }));
    const json = JSON.parse(JSON.stringify(err));
    expect(json.metadata.innerException.exceptionMessage).toBe('inner');
    expect(json.metadata.exceptionMessage).toBe('top');
  });

  it('toJSON is non-enumerable so structural equality is unaffected', () => {
    const err = Err.conflict('C', 'D');
    expect(Object.keys(err)).toEqual(['code', 'description', 'type', 'metadata']);
    expect(err).toEqual({ code: 'C', description: 'D', type: 'Conflict', metadata: undefined });
    expect({ ...err }).not.toHaveProperty('toJSON');
  });

  it('Err.toJSON works on plain AppError objects', () => {
    const plain = { code: 'P', description: 'Plain', type: ErrorType.Forbidden };
    expect(Err.toJSON(plain)).toEqual({
      code: 'P',
      description: 'Plain',
      type: 'Forbidden',
      numericType: 6,
    });
  });
});

describe('errorTypeToHttpStatus — full type table', () => {
  it.each([
    [ErrorType.Failure, 500],
    [ErrorType.Unexpected, 500],
    [ErrorType.Unknown, 500],
    [ErrorType.Validation, 400],
    [ErrorType.Unauthorized, 401],
    [ErrorType.Forbidden, 403],
    [ErrorType.NotFound, 404],
    [ErrorType.Conflict, 409],
    [ErrorType.Domain, 422],
  ])('%s → %i', (type, status) => {
    expect(errorTypeToHttpStatus(type)).toBe(status);
  });
});

describe('Err.fromException with values String() rejects', () => {
  it('a thrown object without a prototype becomes [object Object]', () => {
    const err = Err.fromException(Object.create(null));
    expect(err.code).toBe('Error');
    expect(err.description).toBe('[object Object]');
    expect(err.type).toBe(ErrorType.Unexpected);
  });

  it('a value whose conversion and tag both throw becomes [unserializable]', () => {
    const hostile = {
      [Symbol.toPrimitive]() {
        throw new Error('no primitive');
      },
      get [Symbol.toStringTag](): string {
        throw new Error('no tag');
      },
    };
    expect(Err.fromException(hostile).description).toBe('[unserializable]');
  });

  it('a throwing toString falls back to the object tag', () => {
    const value = {
      toString() {
        throw new Error('no');
      },
    };
    expect(Err.fromException(value).description).toBe('[object Object]');
  });
});

describe('Err.with', () => {
  const base = Err.validation(
    'User.Email',
    'Bad email',
    ErrorMetadata.fromRecord({ field: 'email' }),
  );

  it('replaces fields and keeps the rest', () => {
    const patched = Err.with(base, { code: 'Api.User.Email', type: ErrorType.Conflict });
    expect(patched.code).toBe('Api.User.Email');
    expect(patched.type).toBe(ErrorType.Conflict);
    expect(patched.description).toBe('Bad email');
    expect(patched.metadata).toBe(base.metadata);
    expect(base.code).toBe('User.Email');
  });

  it('returns a frozen error that keeps toJSON', () => {
    const patched = Err.with(base, { description: 'Other' });
    expect(Object.isFrozen(patched)).toBe(true);
    expect(JSON.parse(JSON.stringify(patched))).toEqual({
      code: 'User.Email',
      description: 'Other',
      type: 'Validation',
      numericType: 2,
      metadata: { field: 'email' },
    });
  });

  it('drops metadata when patched with undefined', () => {
    expect(Err.with(base, { metadata: undefined }).metadata).toBeUndefined();
  });
});

describe('Err.fromJSON', () => {
  const invalidPath = (json: unknown): unknown => {
    const r = Err.fromJSON(json);
    if (r.ok) throw new Error('expected failure');
    expect(r.errors[0]?.code).toBe('AppError.InvalidJson');
    expect(r.errors[0]?.type).toBe(ErrorType.Validation);
    return r.errors[0]?.metadata?.get('path');
  };

  it('round-trips the toJSON shape', () => {
    const err = Err.notFound('User.NotFound', 'Missing', ErrorMetadata.fromRecord({ id: 42 }));
    const r = Err.fromJSON(JSON.parse(JSON.stringify(err)));
    expect(r.ok && Err.equals(r.value, err)).toBe(true);
    expect(r.ok && Object.isFrozen(r.value)).toBe(true);
    expect(r.ok && JSON.stringify(r.value)).toBe(JSON.stringify(err));
  });

  it('revives an error without metadata', () => {
    const r = Err.fromJSON({ code: 'A', description: 'a', type: 'Failure' });
    expect(r.ok && r.value.metadata).toBeUndefined();
  });

  it('accepts the PascalCase shape with a numeric type and null metadata', () => {
    const r = Err.fromJSON({
      Code: 'X',
      Description: 'x',
      Type: 2,
      NumericType: 2,
      Metadata: null,
    });
    expect(r).toEqual({ ok: true, value: Err.validation('X', 'x') });
  });

  it('matches type names case-insensitively', () => {
    const r = Err.fromJSON({ code: 'X', description: 'x', type: 'notfound' });
    expect(r.ok && r.value.type).toBe(ErrorType.NotFound);
  });

  it('falls back to numericType when type is not a known name', () => {
    const r = Err.fromJSON({ code: 'X', description: 'x', type: 'not_found', numericType: 4 });
    expect(r.ok && r.value.type).toBe(ErrorType.NotFound);
  });

  it.each([
    { type: 'Bogus' },
    { type: 'Quota', numericType: 'x' },
    { type: 9 },
    { type: -1 },
    { numericType: 42 },
    { type: true, numericType: 9 },
  ])('reads an unrecognised but well-formed type %o as Unknown', (type) => {
    const r = Err.fromJSON({ code: 'X', description: 'x', ...type });
    expect(r).toEqual({ ok: true, value: Err.unknown('X', 'x') });
  });

  it('falls back to numericType when type is not an integer', () => {
    const r = Err.fromJSON({ code: 'X', description: 'x', type: 1.5, numericType: 2 });
    expect(r.ok && r.value.type).toBe(ErrorType.Validation);
  });

  it('describes a missing or wrong-shaped type', () => {
    const r = Err.fromJSON({ code: 'X', description: 'x', type: null });
    expect(!r.ok && r.errors[0]?.description).toBe(
      'error.type must be a string or integer ErrorType.',
    );
  });

  it('rejects bad shapes with the offending path', () => {
    expect(invalidPath(null)).toBe('error');
    expect(invalidPath([])).toBe('error');
    expect(invalidPath({ description: 'x', type: 'Failure' })).toBe('error.code');
    expect(invalidPath({ code: 'X', description: 1, type: 'Failure' })).toBe('error.description');
    expect(invalidPath({ code: 'X', description: 'x' })).toBe('error.type');
    expect(invalidPath({ code: 'X', description: 'x', type: true })).toBe('error.type');
    expect(invalidPath({ code: 'X', description: 'x', type: {} })).toBe('error.type');
    expect(invalidPath({ code: 'X', description: 'x', type: 1.5 })).toBe('error.type');
    expect(invalidPath({ code: 'X', description: 'x', type: '' })).toBe('error.type');
    expect(invalidPath({ code: 'X', description: 'x', numericType: '2' })).toBe('error.type');
    expect(invalidPath({ code: 'X', description: 'x', type: 'Failure', metadata: [1] })).toBe(
      'error.metadata',
    );
  });
});

describe('Err.domain', () => {
  it('creates a Domain error with the given code, description and metadata', () => {
    const metadata = ErrorMetadata.fromRecord({ orderId: 7 });
    const err = Err.domain('Order.Shipped', 'Order is shipped.', metadata);
    expect(err).toEqual({
      code: 'Order.Shipped',
      description: 'Order is shipped.',
      type: ErrorType.Domain,
      metadata,
    });
    expect(Object.isFrozen(err)).toBe(true);
  });

  it('writes numericType 8 and reads it back', () => {
    const err = Err.domain('D', 'd');
    const json = JSON.parse(JSON.stringify(err));
    expect(json).toEqual({ code: 'D', description: 'd', type: 'Domain', numericType: 8 });
    expect(Err.fromJSON(json)).toEqual({ ok: true, value: err });
    expect(Err.fromJSON({ code: 'D', description: 'd', type: 8 })).toEqual({
      ok: true,
      value: err,
    });
  });
});

describe('narrowed error types', () => {
  it('each factory returns its own error type', () => {
    expectTypeOf(Err.notFound()).toEqualTypeOf<NotFoundError>();
    expectTypeOf(Err.domain()).toEqualTypeOf<DomainKindError>();
    expectTypeOf(Err.validation().type).toEqualTypeOf<'Validation'>();
    expectTypeOf(Err.with(Err.notFound(), {})).toEqualTypeOf<AppError>();
    expectTypeOf(Err.combine(Err.notFound(), Err.conflict())).toEqualTypeOf<AppError[]>();
  });

  it('fromException is Unexpected by default and takes the type it is given', () => {
    expectTypeOf(Err.fromException(new Error('x'))).toEqualTypeOf<AppError<'Unexpected'>>();
    const err = Err.fromException(new Error('x'), ErrorType.Conflict);
    expectTypeOf(err).toEqualTypeOf<AppError<'Conflict'>>();
    expect(err.type).toBe(ErrorType.Conflict);
    // @ts-expect-error an explicit type argument needs a matching type value
    expect(Err.fromException<'NotFound'>(new Error('x')).type).toBe(ErrorType.Unexpected);
  });
});

describe('Err.is and Err.isAnyOf', () => {
  const err: AppError = Err.notFound('User.NotFound', 'No user');

  it('Err.is narrows to one type', () => {
    expect(Err.is(err, ErrorType.NotFound)).toBe(true);
    expect(Err.is(err, ErrorType.Conflict)).toBe(false);
    if (Err.is(err, ErrorType.NotFound)) expectTypeOf(err.type).toEqualTypeOf<'NotFound'>();
  });

  it('Err.isAnyOf narrows to a union of types', () => {
    expect(Err.isAnyOf(err, ErrorType.Conflict, ErrorType.NotFound)).toBe(true);
    expect(Err.isAnyOf(err, ErrorType.Validation, ErrorType.Domain)).toBe(false);
    expect(Err.isAnyOf(err)).toBe(false);
    if (Err.isAnyOf(err, ErrorType.Conflict, ErrorType.NotFound)) {
      expectTypeOf(err.type).toEqualTypeOf<'Conflict' | 'NotFound'>();
    }
  });
});
