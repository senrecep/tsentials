// Golden wire vectors: fixed inputs and the exact outputs other systems read. A failing test here
// is a wire-format change. See tests/vectors/README.md.
import { readFileSync } from 'node:fs';
import { defineEnum, type EnumMemberOptions } from '../../src/enums/index.js';
import {
  type AppError,
  Err,
  ErrorMetadata,
  ErrorType,
  errorTypeToHttpStatus,
} from '../../src/errors/index.js';
import {
  httpStatusToErrorType,
  parseRetryAfter,
  responseToResult,
  toProblemDetails,
} from '../../src/http/index.js';
import { idempotencyKeys, idempotencyStorageKey } from '../../src/idempotency/index.js';
import { UuidNamespaces, uuidv5 } from '../../src/uuid/index.js';

const load = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')) as T;

interface ErrorInput {
  code: string;
  description: string;
  type: ErrorType;
  metadata?: Record<string, unknown>;
}

const factories: Record<
  ErrorType,
  (code: string, description: string, m?: ErrorMetadata) => AppError
> = {
  Failure: Err.failure,
  Unexpected: Err.unexpected,
  Validation: Err.validation,
  Conflict: Err.conflict,
  NotFound: Err.notFound,
  Unauthorized: Err.unauthorized,
  Forbidden: Err.forbidden,
  Unknown: Err.unknown,
  Domain: Err.domain,
};

const toError = (e: ErrorInput): AppError =>
  factories[e.type](
    e.code,
    e.description,
    e.metadata === undefined ? undefined : ErrorMetadata.fromRecord(e.metadata),
  );

// What goes on the wire: undefined members dropped, toJSON applied.
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe('error types', () => {
  const v = load<{
    types: { type: ErrorType; numericType: number }[];
    toJSON: { error: ErrorInput; json: unknown }[];
    fromJSON: { name: string; json: unknown; error: unknown }[];
  }>('error-types.json');

  it('lists every ErrorType in order', () => {
    expect(v.types.map((t) => t.type)).toEqual(Object.values(ErrorType));
  });

  it.each(v.types)(
    '$type is $numericType and reads back from either form',
    ({ type, numericType }) => {
      const json = Err.toJSON(factories[type]('C', 'd'));
      expect(json.type).toBe(type);
      expect(json.numericType).toBe(numericType);
      for (const input of [
        { code: 'C', description: 'd', type },
        { code: 'C', description: 'd', type: numericType },
      ]) {
        const read = Err.fromJSON(input);
        expect(read.ok && read.value.type).toBe(type);
      }
    },
  );

  it.each(v.toJSON)('writes $error.code', ({ error, json }) => {
    expect(Err.toJSON(toError(error))).toEqual(json);
    expect(wire(toError(error))).toEqual(json);
  });

  it.each(v.fromJSON)('reads $name', ({ json, error }) => {
    const read = Err.fromJSON(json);
    expect(read.ok && Err.toJSON(read.value)).toEqual(error);
  });
});

describe('HTTP status', () => {
  const v = load<{
    errorTypeToHttpStatus: Record<ErrorType, number>;
    httpStatusToErrorType: Record<string, ErrorType>;
  }>('http-status.json');

  it('maps every ErrorType to its status', () => {
    expect(Object.keys(v.errorTypeToHttpStatus)).toEqual(Object.values(ErrorType));
    for (const [type, status] of Object.entries(v.errorTypeToHttpStatus)) {
      expect(errorTypeToHttpStatus(type as ErrorType), type).toBe(status);
    }
  });

  it('maps each status to its ErrorType', () => {
    for (const [status, type] of Object.entries(v.httpStatusToErrorType)) {
      expect(httpStatusToErrorType(Number(status)), status).toBe(type);
    }
  });
});

describe('Retry-After', () => {
  const v = load<{ now: string; cases: { header: string; retryAfterMs: number | null }[] }>(
    'retry-after.json',
  );
  const now = Date.parse(v.now);

  it.each(v.cases)('parses "$header"', ({ header, retryAfterMs }) => {
    expect(parseRetryAfter(header, now) ?? null).toBe(retryAfterMs);
  });

  it.each(v.cases)(
    'sets retryAfterMs on a response with "$header"',
    async ({ header, retryAfterMs }) => {
      const response = new Response(null, {
        status: 503,
        headers: { 'retry-after': header, date: v.now },
      });
      const result = await responseToResult(response);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.errors[0]?.metadata?.get('retryAfterMs') ?? null).toBe(retryAfterMs);
    },
  );
});

describe('enum wire names', () => {
  const v = load<{
    name: string;
    definition: Record<string, EnumMemberOptions | string>;
    members: { name: string; wireName: string; value: number }[];
  }>('enums.json');
  const definition = defineEnum(v.name, v.definition);

  it('gives each member its wire name and value', () => {
    expect(
      definition.members.map(({ name, wireName, value }) => ({ name, wireName, value })),
    ).toEqual(v.members);
  });

  it.each(v.members)('formats and parses $name', ({ name, wireName, value }) => {
    expect(definition.format(name)).toBe(wireName);
    expect(definition.parse(wireName, { mode: 'data' })).toEqual({ ok: true, value: name });
    expect(definition.parseNumber(value, { mode: 'data' })).toEqual({ ok: true, value: name });
  });
});

describe('uuidv5', () => {
  const v = load<{
    namespaces: Record<keyof typeof UuidNamespaces, string>;
    cases: { namespace: keyof typeof UuidNamespaces; name: string; uuid: string }[];
  }>('uuidv5.json');

  it('has the standard namespaces', () => {
    expect({ ...UuidNamespaces }).toEqual(v.namespaces);
  });

  it.each(v.cases)('$namespace $name', async ({ namespace, name, uuid }) => {
    expect(await uuidv5(UuidNamespaces[namespace], name)).toBe(uuid);
  });
});

describe('idempotency keys', () => {
  const v = load<{
    for: { operation: string; ids: string[]; key: string }[];
    fromMessage: { messageId: string; consumer: string; key: string }[];
    storageKeys: { namespace: string; scope: string; key: string; storageKey: string }[];
  }>('idempotency-keys.json');

  it.each(v.for)('for $operation $ids', async ({ operation, ids, key }) => {
    expect(await idempotencyKeys.for(operation, ...ids)).toBe(key);
  });

  it.each(v.fromMessage)(
    'fromMessage $messageId $consumer',
    async ({ messageId, consumer, key }) => {
      expect(await idempotencyKeys.fromMessage(messageId, consumer)).toBe(key);
    },
  );

  it.each(v.storageKeys)('storage key $storageKey', ({ storageKey, ...key }) => {
    expect(idempotencyStorageKey(key)).toBe(storageKey);
  });
});

describe('problem+json', () => {
  const v = load<{ cases: { name: string; errors: ErrorInput[]; body: unknown }[] }>(
    'problem-details.json',
  );

  it.each(v.cases)('$name', ({ errors, body }) => {
    expect(wire(toProblemDetails(errors.map(toError)))).toEqual(body);
  });
});
