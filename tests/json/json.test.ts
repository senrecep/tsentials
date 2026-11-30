import { vi } from 'vitest';
import * as jsonGuards from '../../src/json/json-guards.js';
import { isJson, isJsonArray, isJsonObject, isJsonPrimitive } from '../../src/json/json-guards.js';
import { parseAndValidate, safeJsonParse, safeJsonStringify } from '../../src/json/json-utils.js';
import { Result } from '../../src/result/result.js';
import type { StandardSchemaV1 } from '../../src/validation/standard-schema.js';

// ─── Type Guards ──────────────────────────────────────────────────────────────

describe('isJsonPrimitive', () => {
  it('accepts string', () => expect(isJsonPrimitive('hello')).toBe(true));
  it('accepts number', () => expect(isJsonPrimitive(42)).toBe(true));
  it('accepts boolean', () => expect(isJsonPrimitive(true)).toBe(true));
  it('accepts null', () => expect(isJsonPrimitive(null)).toBe(true));
  it('rejects undefined', () => expect(isJsonPrimitive(undefined)).toBe(false));
  it('rejects object', () => expect(isJsonPrimitive({})).toBe(false));
  it('rejects array', () => expect(isJsonPrimitive([])).toBe(false));
});

describe('isJsonArray', () => {
  it('accepts empty array', () => expect(isJsonArray([])).toBe(true));
  it('accepts array of primitives', () => expect(isJsonArray([1, 'a', true, null])).toBe(true));
  it('rejects object', () => expect(isJsonArray({})).toBe(false));
  it('rejects null', () => expect(isJsonArray(null)).toBe(false));
  it('rejects string', () => expect(isJsonArray('[]')).toBe(false));
});

describe('isJsonObject', () => {
  it('accepts plain object', () => expect(isJsonObject({ a: 1 })).toBe(true));
  it('accepts null-prototype object', () => expect(isJsonObject(Object.create(null))).toBe(true));
  it('rejects array', () => expect(isJsonObject([])).toBe(false));
  it('rejects null', () => expect(isJsonObject(null)).toBe(false));
  it('rejects class instance', () => expect(isJsonObject(new Date())).toBe(false));
  it('rejects RegExp', () => expect(isJsonObject(/regex/)).toBe(false));
});

describe('isJson', () => {
  it('accepts primitive', () => expect(isJson(42)).toBe(true));
  it('accepts nested object', () => expect(isJson({ a: { b: [1, 2, null] } })).toBe(true));
  it('accepts deeply nested array', () => expect(isJson([{ x: true }, [1, 'two']])).toBe(true));
  it('rejects undefined', () => expect(isJson(undefined)).toBe(false));
  it('rejects object with function value', () => expect(isJson({ fn: () => {} })).toBe(false));
  it('rejects object with undefined value', () => expect(isJson({ key: undefined })).toBe(false));
  it('rejects Date instance', () => expect(isJson(new Date())).toBe(false));
});

// ─── safeJsonParse ────────────────────────────────────────────────────────────

describe('safeJsonParse', () => {
  it('parses valid JSON string', () => {
    const result = safeJsonParse('"hello"');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe('hello');
  });

  it('parses valid JSON object', () => {
    const result = safeJsonParse('{"key":"value","num":1}');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual({ key: 'value', num: 1 });
  });

  it('parses valid JSON array', () => {
    const result = safeJsonParse('[1,2,3]');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual([1, 2, 3]);
  });

  it('fails on malformed JSON with SyntaxError code', () => {
    const result = safeJsonParse('{invalid}');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.code).toBe('Json.SyntaxError');
    }
  });

  it('fails on empty string', () => {
    const result = safeJsonParse('');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe('Json.SyntaxError');
  });
});

// ─── safeJsonStringify ────────────────────────────────────────────────────────

describe('safeJsonStringify', () => {
  it('stringifies a plain object', () => {
    const result = safeJsonStringify({ a: 1 });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe('{"a":1}');
  });

  it('stringifies null', () => {
    const result = safeJsonStringify(null);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe('null');
  });

  it('stringifies a string primitive', () => {
    const result = safeJsonStringify('hello');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe('"hello"');
  });

  it('stringifies an array', () => {
    const result = safeJsonStringify([1, true, null]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBe('[1,true,null]');
  });
});

// ─── parseAndValidate ─────────────────────────────────────────────────────────

interface User {
  name: string;
  age: number;
}

function isUser(value: unknown): value is User {
  return (
    isJsonObject(value) && typeof value['name'] === 'string' && typeof value['age'] === 'number'
  );
}

describe('parseAndValidate', () => {
  it('returns typed value on success', () => {
    const result = parseAndValidate<User>('{"name":"Alice","age":30}', isUser);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe('Alice');
      expect(result.value.age).toBe(30);
    }
  });

  it('fails with SyntaxError on malformed JSON', () => {
    const result = parseAndValidate<User>('{bad}', isUser);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe('Json.SyntaxError');
  });

  it('fails with TypeValidationError when guard returns false', () => {
    const result = parseAndValidate<User>('{"name":"Alice"}', isUser);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe('Json.TypeValidationError');
  });

  it('fails with TypeValidationError for wrong types', () => {
    const result = parseAndValidate<User>('{"name":123,"age":"old"}', isUser);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe('Json.TypeValidationError');
  });

  it('parseAndValidate failure uses TypeValidationError code distinct from parse error', () => {
    const isNumber = (v: unknown): v is number => typeof v === 'number';
    const parseError = safeJsonParse('invalid json');
    const validateError = parseAndValidate<number>('"not-a-number"', isNumber);

    expect(Result.isFailure(parseError)).toBe(true);
    expect(Result.isFailure(validateError)).toBe(true);
    expect(Result.firstError(parseError)?.code).toBe('Json.SyntaxError');
    expect(Result.firstError(validateError)?.code).toBe('Json.TypeValidationError');
  });
});

// ─── safeJsonParse — ValidationError branch ──────────────────────────────────

describe('safeJsonParse (ValidationError branch)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns Json.ValidationError when isJson returns false for parsed value', () => {
    vi.spyOn(jsonGuards, 'isJson').mockReturnValue(false);
    const result = safeJsonParse('{"key":"value"}');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.code).toBe('Json.ValidationError');
    }
  });

  it('returns Json.ValidationError for a number that overflows to Infinity', () => {
    for (const text of ['1e400', '{"n":[-1e999]}']) {
      const error = Result.firstError(safeJsonParse(text));
      expect(error?.code).toBe('Json.ValidationError');
      expect(error?.description).toBe(
        'The JSON text contains a number too large to represent (it parses to Infinity or -Infinity).',
      );
    }
  });

  it('uses fallback message when JSON.parse throws a non-Error value', () => {
    vi.spyOn(JSON, 'parse').mockImplementation(() => {
      throw 'string error';
    });
    const result = safeJsonParse('anything');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.code).toBe('Json.SyntaxError');
      expect(result.errors[0]?.description).toBe('JSON syntax error');
    }
  });
});

// ─── safeJsonStringify — error branch ────────────────────────────────────────

describe('safeJsonStringify (error branch)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns Json.StringifyFailed on circular reference', () => {
    const circular: Record<string, unknown> = {};
    circular['self'] = circular;
    const result = safeJsonStringify(circular as never);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.code).toBe('Json.StringifyFailed');
    }
  });

  it('uses fallback message when JSON.stringify throws a non-Error value', () => {
    vi.spyOn(JSON, 'stringify').mockImplementation(() => {
      throw 'string error';
    });
    const result = safeJsonStringify({ a: 1 });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.code).toBe('Json.StringifyFailed');
      expect(result.errors[0]?.description).toBe('Failed to stringify JSON value.');
    }
  });
});

// ─── parseAndValidate — non-Error catch branch ───────────────────────────────

describe('parseAndValidate (non-Error catch branch)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses fallback message when JSON.parse throws a non-Error value', () => {
    vi.spyOn(JSON, 'parse').mockImplementation(() => {
      throw 'string error';
    });
    const isNumber = (v: unknown): v is number => typeof v === 'number';
    const result = parseAndValidate<number>('anything', isNumber);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors[0]?.code).toBe('Json.SyntaxError');
      expect(result.errors[0]?.description).toBe('JSON syntax error');
    }
  });
});

describe('isJson edge cases', () => {
  it('rejects NaN and Infinity', () => {
    expect(isJson(Number.NaN)).toBe(false);
    expect(isJson([1, Number.POSITIVE_INFINITY])).toBe(false);
    expect(isJson({ a: Number.NEGATIVE_INFINITY })).toBe(false);
    expect(isJsonPrimitive(Number.NaN)).toBe(false);
  });

  it('returns false for a cycle instead of throwing', () => {
    const obj: Record<string, unknown> = { a: 1 };
    obj['self'] = obj;
    const arr: unknown[] = [1];
    arr.push(arr);
    expect(isJson(obj)).toBe(false);
    expect(isJson(arr)).toBe(false);
  });

  it('accepts a shared reference that is not a cycle', () => {
    const shared = { x: 1 };
    expect(isJson({ a: shared, b: shared, c: [shared, shared] })).toBe(true);
  });
});

describe('parseAndValidate with a Standard Schema', () => {
  const idSchema: StandardSchemaV1<unknown, { id: number }> = {
    '~standard': {
      version: 1,
      vendor: 'test',
      validate: (value) =>
        typeof (value as { id?: unknown }).id === 'number'
          ? { value: value as { id: number } }
          : { issues: [{ message: 'id must be a number', path: ['id'] }] },
    },
  };

  it('returns the schema output', () => {
    const r = parseAndValidate('{"id":1}', idSchema);
    expect(r).toEqual({ ok: true, value: { id: 1 } });
  });

  it('maps issues to <path>.Invalid', () => {
    const r = parseAndValidate('{"id":"x"}', idSchema);
    expect(r.ok ? [] : r.errors.map((e) => [e.code, e.description])).toEqual([
      ['id.Invalid', 'id must be a number'],
    ]);
  });

  it('uses the schema even when it is a callable function', () => {
    const callable = Object.assign(() => true, idSchema);
    expect(parseAndValidate('{"id":"x"}', callable).ok).toBe(false);
  });

  it('throws a TypeError for an async schema', () => {
    const asyncSchema: StandardSchemaV1<unknown, number> = {
      '~standard': { version: 1, vendor: 'test', validate: async () => ({ value: 1 }) },
    };
    expect(() => parseAndValidate('{}', asyncSchema)).toThrow(TypeError);
  });

  it('still reports JSON syntax errors', () => {
    const r = parseAndValidate('{', idSchema);
    expect(r.ok ? '' : r.errors[0]?.code).toBe('Json.SyntaxError');
  });
});
