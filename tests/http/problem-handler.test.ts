import { Err } from '../../src/errors/app-error.js';
import { DomainError } from '../../src/errors/domain-error.js';
import { CLIENT_CLOSED_REQUEST, withProblemDetails } from '../../src/http/index.js';
import { Result } from '../../src/result/result.js';

const URL_ = 'https://api.example.com/items/1';
const body = (res: Response) => res.json() as Promise<Record<string, unknown>>;

describe('withProblemDetails', () => {
  it('passes a Response through and converts a Result', async () => {
    const res = new Response('x', { status: 202 });
    expect(await withProblemDetails(() => res)(new Request(URL_))).toBe(res);
    const ok = await withProblemDetails(async () => Result.success({ id: 1 }))(new Request(URL_));
    expect(await ok.json()).toEqual({ id: 1 });
    const failed = await withProblemDetails(() =>
      Result.failure(Err.notFound('Item.NotFound', 'gone')),
    )(new Request(URL_));
    expect(failed.status).toBe(404);
    expect(await body(failed)).toMatchObject({
      instance: '/items/1',
      errorCodes: ['Item.NotFound'],
    });
  });

  it('forwards the rest arguments', async () => {
    const handler = withProblemDetails((_req: Request, ctx: { id: number }) =>
      Response.json(ctx.id),
    );
    expect(await (await handler(new Request(URL_), { id: 3 })).json()).toBe(3);
  });

  it('answers 499 for the request abort without calling onError', async () => {
    const controller = new AbortController();
    const onError = vi.fn();
    const handler = withProblemDetails(
      () => {
        controller.abort();
        throw controller.signal.reason;
      },
      { onError },
    );
    const res = await handler(new Request(URL_, { signal: controller.signal }));
    expect(res.status).toBe(CLIENT_CLOSED_REQUEST);
    expect(await body(res)).toMatchObject({
      title: 'Client Closed Request',
      errorCodes: ['Http.ClientClosedRequest'],
    });
    expect(onError).not.toHaveBeenCalled();
  });

  it('uses the first mapper that answers', async () => {
    const onError = vi.fn(() => {
      throw new Error('hook');
    });
    const handler = withProblemDetails(
      () => {
        throw new RangeError('bad page');
      },
      {
        onError,
        mappers: [
          () => undefined,
          (e) =>
            e instanceof RangeError
              ? { status: 400, title: 'Bad page', detail: e.message }
              : undefined,
        ],
      },
    );
    const res = await handler(new Request(URL_));
    expect(onError).toHaveBeenCalledOnce();
    expect(res.status).toBe(400);
    expect(await body(res)).toMatchObject({
      title: 'Bad page',
      detail: 'bad page',
      errorCodes: ['Http.400'],
    });
  });

  it('maps a problem with errors or with defaults', async () => {
    const withErrors = withProblemDetails(
      () => {
        throw new Error('x');
      },
      { mappers: [() => ({ errors: [Err.conflict('Item.Locked', 'locked')] })] },
    );
    const res = await withErrors(new Request(URL_));
    expect(res.status).toBe(409);
    expect(await body(res)).toMatchObject({ detail: 'locked' });
    const empty = withProblemDetails(
      () => {
        throw new Error('x');
      },
      { mappers: [() => ({ errors: [] })] },
    );
    const fallback = await empty(new Request(URL_));
    expect(fallback.status).toBe(500);
    expect(await body(fallback)).toMatchObject({
      detail: 'An unexpected error occurred.',
      errorCodes: ['Http.500'],
    });
  });

  it('answers the errors of a DomainError', async () => {
    const handler = withProblemDetails(() => {
      throw new DomainError([Err.validation('Name.Empty', 'Name is required')]);
    });
    const res = await handler(new Request(URL_));
    expect(res.status).toBe(400);
    expect(await body(res)).toMatchObject({
      errors: [{ code: 'Name.Empty', description: 'Name is required' }],
    });
  });

  it('answers 500 without the thrown message, also for an empty DomainError and a throwing mapper', async () => {
    for (const handler of [
      withProblemDetails(() => {
        throw new Error('secret');
      }),
      withProblemDetails(() => {
        throw new DomainError([]);
      }),
      withProblemDetails(
        () => {
          throw new Error('secret');
        },
        {
          mappers: [
            () => {
              throw new Error('mapper');
            },
          ],
        },
      ),
    ]) {
      const res = await handler(new Request(URL_));
      expect(res.status).toBe(500);
      const text = await res.text();
      expect(text).toContain('An unexpected error occurred.');
      expect(text).not.toContain('secret');
    }
  });
});
