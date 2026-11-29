import { ErrorType } from '../../src/errors/error-type.js';
import type { StandardSchemaV1, StandardSchemaV1Issue } from '../../src/validation/index.js';
import { fromStandardSchema, fromStandardSchemaAsync } from '../../src/validation/index.js';
import { standardIssuesToErrors } from '../../src/validation/standard-schema.js';

type User = { name: string };

/** Hand-written schema: `name` must be a non-empty string. */
const userSchema: StandardSchemaV1<unknown, User> = {
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: (value) => {
      const name = (value as { name?: unknown } | null)?.name;
      return typeof name === 'string' && name !== ''
        ? { value: { name } }
        : { issues: [{ message: 'Name is required.', path: ['name'] }] };
    },
  },
};

const asyncSchema = (issues?: StandardSchemaV1Issue[]): StandardSchemaV1<unknown, number> => ({
  '~standard': {
    version: 1,
    vendor: 'test',
    validate: async (value) => (issues ? { issues } : { value: Number(value) }),
  },
});

describe('standardIssuesToErrors', () => {
  it('formats paths like Validator', () => {
    const errors = standardIssuesToErrors([
      { message: 'a', path: ['address', 'city'] },
      { message: 'b', path: ['items', 0, { key: 'sku' }] },
      { message: 'c', path: [{ key: 1 }, 'x'] },
      { message: 'd', path: [] },
      { message: 'e' },
      { message: 'f', path: [Symbol('s')] },
    ]);
    expect(errors.map((e) => e.code)).toEqual([
      'address.city.Invalid',
      'items[0].sku.Invalid',
      '[1].x.Invalid',
      'Invalid',
      'Invalid',
      'Symbol(s).Invalid',
    ]);
    expect(errors[0]?.description).toBe('a');
    expect(errors.every((e) => e.type === ErrorType.Validation)).toBe(true);
  });

  it('gives one Invalid error for an empty issue list', () => {
    const errors = standardIssuesToErrors([]);
    expect(errors.map((e) => e.code)).toEqual(['Invalid']);
  });
});

describe('fromStandardSchema', () => {
  it('returns the schema output on success', () => {
    const r = fromStandardSchema(userSchema, { name: 'Ada' });
    expect(r).toEqual({ ok: true, value: { name: 'Ada' } });
  });

  it('maps issues to validation errors', () => {
    const r = fromStandardSchema(userSchema, {});
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors[0]?.code).toBe('name.Invalid');
      expect(r.errors[0]?.description).toBe('Name is required.');
    }
  });

  it('throws a TypeError for an async schema', () => {
    expect(() => fromStandardSchema(asyncSchema(), '1')).toThrow(TypeError);
  });

  it('lets an exception thrown by the schema propagate', () => {
    const throwing: StandardSchemaV1 = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: () => {
          throw new Error('boom');
        },
      },
    };
    expect(() => fromStandardSchema(throwing, 1)).toThrow('boom');
  });

  it('observes a rejected async outcome so it is not an unhandled rejection', async () => {
    const rejecting: StandardSchemaV1 = {
      '~standard': { version: 1, vendor: 'test', validate: () => Promise.reject(new Error('x')) },
    };
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      expect(() => fromStandardSchema(rejecting, 1)).toThrow(TypeError);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('treats a result that has issues as a failure even with a value', () => {
    const both = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: () => ({ value: 1, issues: [{ message: 'bad' }] }),
      },
    } as unknown as StandardSchemaV1<unknown, number>;
    const r = fromStandardSchema(both, 1);
    expect(r.ok ? [] : r.errors.map((e) => e.code)).toEqual(['Invalid']);
  });
});

describe('fromStandardSchemaAsync', () => {
  it('accepts async and sync schemas', async () => {
    expect(await fromStandardSchemaAsync(asyncSchema(), '2')).toEqual({ ok: true, value: 2 });
    expect((await fromStandardSchemaAsync(userSchema, {})).ok).toBe(false);
  });

  it('maps async issues', async () => {
    const r = await fromStandardSchemaAsync(asyncSchema([{ message: 'bad', path: [0] }]), 'x');
    expect(r.ok ? [] : r.errors.map((e) => e.code)).toEqual(['[0].Invalid']);
  });

  it('rejects with the reason of an already aborted signal', async () => {
    const reason = new Error('stop');
    await expect(
      fromStandardSchemaAsync(asyncSchema(), '1', { signal: AbortSignal.abort(reason) }),
    ).rejects.toBe(reason);
  });

  it('rejects when the caller aborts while validating', async () => {
    const ctrl = new AbortController();
    const slow: StandardSchemaV1<unknown, number> = {
      '~standard': { version: 1, vendor: 'test', validate: () => new Promise(() => undefined) },
    };
    const pending = fromStandardSchemaAsync(slow, 1, { signal: ctrl.signal });
    ctrl.abort(new Error('cancel'));
    await expect(pending).rejects.toThrow('cancel');
  });

  it('rejects when the schema throws', async () => {
    const throwing: StandardSchemaV1 = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: () => {
          throw new Error('boom');
        },
      },
    };
    await expect(fromStandardSchemaAsync(throwing, 1)).rejects.toThrow('boom');
  });
});
