import { Err, ErrorType } from '../../src/errors/index.js';
import { toProblemResponse } from '../../src/http/index.js';
import { Maybe } from '../../src/maybe/index.js';
import { Result } from '../../src/result/index.js';
import {
  expectError,
  expectFailure,
  expectNone,
  expectProblem,
  expectSome,
  expectSuccess,
  expectValidationProblem,
  formatErrors,
  ResultAssertionError,
} from '../../src/testing/index.js';

const nameEmpty = Err.validation('name.NotEmpty', 'Name is required');
const notFound = Err.notFound('User.NotFound', 'No user 42');

const thrown = (fn: () => unknown): ResultAssertionError => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ResultAssertionError);
    return e as ResultAssertionError;
  }
  throw new Error('expected a throw');
};

const rejected = async (p: Promise<unknown>): Promise<ResultAssertionError> => {
  const e = await p.then(
    () => undefined,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(ResultAssertionError);
  return e as ResultAssertionError;
};

const json = (body: string, status: number) =>
  new Response(body, { status, headers: { 'content-type': 'application/problem+json' } });

describe('ResultAssertionError', () => {
  it('is an Error named ResultAssertionError', () => {
    const e = new ResultAssertionError('boom');
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe('ResultAssertionError');
    expect(e.message).toBe('boom');
  });
});

describe('formatErrors', () => {
  it('writes one line per error', () => {
    expect(formatErrors([nameEmpty, notFound])).toBe(
      '[0] Validation name.NotEmpty: Name is required\n[1] NotFound User.NotFound: No user 42',
    );
  });
});

describe('expectSuccess / expectFailure', () => {
  it('returns the value of a success', () => {
    expect(expectSuccess(Result.success(5))).toBe(5);
  });

  it('lists the errors of a failure', () => {
    expect(thrown(() => expectSuccess(Result.failure(nameEmpty))).message).toBe(
      'Expected a success, got a failure:\n[0] Validation name.NotEmpty: Name is required',
    );
  });

  it('returns the errors of a failure', () => {
    expect(expectFailure(Result.failure(nameEmpty, notFound))).toEqual([nameEmpty, notFound]);
  });

  it('shows the value of an unexpected success', () => {
    expect(thrown(() => expectFailure(Result.success({ id: 1 }))).message).toBe(
      'Expected a failure, got a success: {"id":1}',
    );
    expect(thrown(() => expectFailure(Result.ok())).message).toBe(
      'Expected a failure, got a success: undefined',
    );
  });

  it('falls back to String for a value JSON cannot write', () => {
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(thrown(() => expectFailure(Result.success(cyclic))).message).toBe(
      'Expected a failure, got a success: [object Object]',
    );
  });
});

describe('expectError', () => {
  const r = Result.failure<number>(nameEmpty, notFound);

  it('matches a code', () => {
    expect(expectError(r, 'User.NotFound')).toBe(notFound);
  });

  it('matches an ErrorType by type', () => {
    expect(expectError(r, ErrorType.NotFound)).toBe(notFound);
    expect(expectError(r, ErrorType.Validation)).toBe(nameEmpty);
  });

  it('matches a predicate and returns the first match', () => {
    expect(expectError(r, (e) => e.description.length > 0)).toBe(nameEmpty);
  });

  it('throws when nothing matches', () => {
    expect(thrown(() => expectError(r, 'Other')).message).toBe(
      "Expected an error matching 'Other', got:\n[0] Validation name.NotEmpty: Name is required\n[1] NotFound User.NotFound: No user 42",
    );
    expect(thrown(() => expectError(r, ErrorType.Conflict)).message).toContain("'Conflict'");
    expect(thrown(() => expectError(r, () => false)).message).toContain('matching the predicate');
  });

  it('throws on a success', () => {
    expect(thrown(() => expectError(Result.success(1), 'X')).message).toBe(
      'Expected a failure, got a success: 1',
    );
  });
});

describe('expectSome / expectNone', () => {
  it('returns the value of a Some', () => {
    expect(expectSome(Maybe.some('a'))).toBe('a');
  });

  it('throws on a None', () => {
    expect(thrown(() => expectSome(Maybe.none())).message).toBe('Expected a Some, got a None');
  });

  it('passes on a None', () => {
    expect(expectNone(Maybe.none())).toBeUndefined();
  });

  it('throws on a Some', () => {
    expect(thrown(() => expectNone(Maybe.some('a'))).message).toBe(
      'Expected a None, got a Some: "a"',
    );
  });
});

describe('expectProblem', () => {
  it('returns the body and leaves the response unread', async () => {
    const res = toProblemResponse([notFound]);
    const body = await expectProblem(res, { status: 404, code: 'User.NotFound' });
    expect(body['detail']).toBe('No user 42');
    expect(res.bodyUsed).toBe(false);
    expect(await expectProblem(res)).toEqual(body);
  });

  it('throws on a response whose body was already read', async () => {
    const res = toProblemResponse([notFound]);
    await res.text();
    const e = await rejected(expectProblem(res));
    expect(e.message).toBe('Expected an unread response body');
  });

  it('throws on a success status', async () => {
    const e = await rejected(expectProblem(new Response('{}', { status: 200 })));
    expect(e.message).toBe('Expected an error status, got 200');
  });

  it('throws on a body that is not JSON', async () => {
    const e = await rejected(expectProblem(json('oops', 500)));
    expect(e.message).toBe('Expected a JSON problem body, got: oops');
  });

  it('throws on JSON that is not an object', async () => {
    for (const text of ['[1]', 'null', '"x"']) {
      const e = await rejected(expectProblem(json(text, 500)));
      expect(e.message).toBe(`Expected a JSON object problem body, got: ${text}`);
    }
  });

  it('throws on another status', async () => {
    const e = await rejected(expectProblem(toProblemResponse([notFound]), { status: 400 }));
    expect(e.message).toMatch(/^Expected status 400, got 404: \{/);
  });

  it('throws when the code is missing', async () => {
    const e = await rejected(expectProblem(toProblemResponse([notFound]), { code: 'Other' }));
    expect(e.message).toBe(
      "Expected error code 'Other', got:\n[0] NotFound User.NotFound: No user 42",
    );
  });
});

describe('expectValidationProblem', () => {
  const emailBad = Err.validation('email.EmailAddress', 'Bad email');

  it('matches codes and the paths in front of them', async () => {
    const res = toProblemResponse([nameEmpty, emailBad]);
    const body = await expectValidationProblem(res, 'name', 'email.EmailAddress');
    expect(body['status']).toBe(400);
    expect(await expectValidationProblem(res)).toEqual(body);
  });

  it('reads a dictionary errors body', async () => {
    const res = json(JSON.stringify({ status: 400, errors: { name: ['Required'] } }), 400);
    await expect(expectValidationProblem(res, 'name')).resolves.toBeDefined();
  });

  it('does not match a code that only starts with the key', async () => {
    const res = toProblemResponse([nameEmpty]);
    const e = await rejected(expectValidationProblem(res, 'nam', 'email'));
    expect(e.message).toBe(
      'Expected validation errors for nam, email, got:\n[0] Validation name.NotEmpty: Name is required',
    );
  });

  it('throws when there are no validation errors', async () => {
    const e = await rejected(expectValidationProblem(toProblemResponse([notFound]), 'name'));
    expect(e.message).toBe(
      'Expected validation errors, got:\n[0] NotFound User.NotFound: No user 42',
    );
  });

  it('does not count the error made from the status of a body without errors', async () => {
    const e = await rejected(expectValidationProblem(json('{"title":"Bad"}', 400)));
    expect(e.message).toBe('Expected validation errors, got:\n[0] Validation Http.400: Bad');
  });

  it('throws on a response that is not a problem', async () => {
    await rejected(expectValidationProblem(new Response('{}', { status: 201 })));
  });
});
