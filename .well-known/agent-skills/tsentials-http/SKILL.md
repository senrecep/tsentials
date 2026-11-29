---
name: tsentials-http
description: Use when making HTTP calls that return Result<T> instead of throwing, or answering HTTP requests on the server with tsentials. Client side covers fetchResult (get/post/put/patch/delete/send), RequestBuilder (headers, query, route placeholders, json/raw body, timeout, signal, responseType, idempotencyKey, send<T>()), status-to-AppError mapping (httpStatusToError, httpStatusToErrorType, problemDetailsToErrors, extractErrorDescription), retry metadata and idempotentRetryClassifier. Server side covers problem+json responses (toProblemDetails, toProblemResponse, resultToResponse), conditional requests (computeETag, formatETag, notModified for 304, checkIfMatch for 412/428), isBlockedAddress for SSRF checks, and HttpCodes constants.
---

# tsentials/http

A `fetch` wrapper that returns `Result<T>`, plus server helpers that turn `AppError` values into problem+json responses.

## When to use

- Call an HTTP API and get a failure `Result` for network errors, error statuses and bad bodies.
- Build a request with headers, query parameters, route placeholders and a body.
- Retry an HTTP call safely, with or without an idempotency key.
- Answer a server request with problem+json, a 304, or a 412/428 precondition response.
- Reject private and loopback IP addresses before an outbound request.

## Import

```ts
import { fetchResult, RequestBuilder, HttpCodes } from 'tsentials/http';
import { httpStatusToError, httpStatusToErrorType, problemDetailsToErrors, extractErrorDescription } from 'tsentials/http';
import { HttpErrorMetadataKeys, parseRetryAfter, idempotentRetryClassifier, withIdempotencyKey } from 'tsentials/http';
import { toProblemDetails, toProblemResponse, resultToResponse, rfc9110TypeUri } from 'tsentials/http';
import { computeETag, formatETag, notModified, checkIfMatch, parseETagList, compareETags, ConditionalErrorCodes } from 'tsentials/http';
import { isBlockedAddress } from 'tsentials/http';
```

## fetchResult

`fetchResult` is an object with one function per method. It is not callable itself.

```ts ignore
fetchResult.get<T>(url: string | URL, init?: FetchResultInit): Promise<Result<T>>
fetchResult.post<T>(url, body: unknown, init?): Promise<Result<T>>   // also put, patch
fetchResult.delete<T = void>(url, init?): Promise<Result<T>>
fetchResult.send<T>(url, init: FetchResultInit): Promise<Result<T>>  // sends init as is (raw body)
// FetchResultInit = RequestInit & { timeout?: number; responseType?: 'json' | 'text' | 'blob' | 'arrayBuffer' }
```

```ts no-run
import { fetchResult } from 'tsentials/http';

interface User {
  id: number;
  name: string;
}

const user = await fetchResult.get<User>('https://api.example.com/users/42', { timeout: 5_000 });
if (user.ok) console.log(user.value.name);
else console.log(user.errors[0]?.code, user.errors[0]?.description); // e.g. User.NotFound No user with id 42.

const created = await fetchResult.post<User>('https://api.example.com/users', { name: 'Ada' });
const removed = await fetchResult.delete('https://api.example.com/users/42'); // Result<void>
const csv = await fetchResult.get<string>('https://api.example.com/export.csv', { responseType: 'text' });
console.log(created.ok, removed.ok, csv.ok);
```

How a response becomes a `Result`:

- `post`, `put` and `patch` serialize `body` with `JSON.stringify` and set `Content-Type: application/json` unless you set one.
- A 2xx JSON response gives the parsed value.
- 204, 205 and a 2xx response with a non-JSON content type give a success with `undefined`.
- A 2xx JSON response with an empty or `null` body is a `NotFound` failure with code `NotFound`. `fetchResult.delete` is the exception: it succeeds with `undefined`.
- A 2xx JSON body that does not parse is a `Validation` failure with code `SyntaxError`, so a retry does not repeat it.
- A request body that `JSON.stringify` rejects (a cycle, a BigInt) is a `Validation` failure with code `TypeError`. No request is sent.
- `responseType: 'text' | 'blob' | 'arrayBuffer'` reads any 2xx body as a `string`, `Blob` or `ArrayBuffer`. An empty body or 204/205 gives an empty value, not `NotFound`. A body that cannot be read is an `Unexpected` failure with `httpStatus` metadata. Error responses still go through problem+json parsing.
- A network error is an `Unexpected` failure whose code is the thrown error's class name, such as `TypeError`.
- An error status is a failure built from the status and the problem+json body. See [Status mapping](#status-mapping).
- Bodies that are not read are cancelled, so the connection is released.

## Timeout and cancellation

- The default timeout is 30 s and covers reading the body. `timeout: 0` or `Infinity` disables it. On expiry the result is an `Unexpected` failure with code `Http.Timeout`.
- A negative, `NaN` or too large timeout (over 2^31 - 1 ms) rejects with `RangeError`.
- When the caller's `signal` aborts, the promise rejects with `signal.reason`. A caller abort never becomes a failure `Result`.

```ts no-run
import { fetchResult } from 'tsentials/http';

const ctrl = new AbortController();
setTimeout(() => ctrl.abort(new Error('user left')), 100);

try {
  await fetchResult.get('https://api.example.com/slow', { signal: ctrl.signal, timeout: 5_000 });
} catch (e) {
  console.log((e as Error).message); // user left
}
```

## RequestBuilder

`RequestBuilder.get | post | put | patch | delete(url)` start a builder. `.send<T>()` sends it and returns `Promise<Result<T>>`. Relative URLs stay relative.

| Method | Effect |
|--------|--------|
| `.header(name, value)` | adds a value; the same name again adds another value. `Content-Type` is replaced instead |
| `.headers(record)` | `.header()` for each entry |
| `.query(name, value)` / `.query(record)` | appends parameters. An array repeats the key (`tag=a&tag=b`), a `Date` is sent as ISO 8601, `null`/`undefined` record values are skipped |
| `.route(name, value)` / `.route(record)` | replaces every `{name}` in the URL with the URL-encoded value |
| `.json(value)` | JSON body and `Content-Type: application/json`; serialized once, in `send()` |
| `.body(raw)` | raw `BodyInit` (string, `Blob`, `FormData`, ...), sent untouched. Removes the JSON content type that `.json()` added |
| `.timeout(ms)` / `.signal(signal)` | same rules as `fetchResult` |
| `.responseType(type)` | same as the `responseType` option |
| `.idempotencyKey(key?, { idempotencyKeyGenerator }?)` | sets `Idempotency-Key`. Without a key, a random UUID (or your generator's value) is made once, so every `send()` of this builder reuses it. Throws `TypeError` for an invalid key |

`.json()` and `.body()` replace each other: the last call wins.

`send<T>()` always expects a value. On every method, DELETE included, an empty or `null` JSON body is a `NotFound` failure. Use `fetchResult.delete` for a DELETE that may answer with an empty body.

```ts no-run
import { RequestBuilder } from 'tsentials/http';

interface Post {
  id: number;
  title: string;
}

const posts = await RequestBuilder.get('https://api.example.com/users/{id}/posts')
  .route('id', 42)
  .header('Authorization', 'Bearer token')
  .query({ tag: ['news', 'tech'], since: new Date('2026-01-01'), q: undefined })
  .timeout(5_000)
  .send<Post[]>();
// GET .../users/42/posts?tag=news&tag=tech&since=2026-01-01T00%3A00%3A00.000Z

const created = await RequestBuilder.post('https://api.example.com/posts')
  .idempotencyKey()
  .json({ title: 'Hello' })
  .send<Post>();
console.log(posts.ok, created.ok);
```

Some failures happen before any request is sent:

- A `.route()` name with no `{name}` placeholder gives `RequestBuilder.RouteParameterNotFound`.
- A `null` or `undefined` route value gives `RequestBuilder.RouteValueRequired`.
- A `.json()` value that cannot be serialized gives `TypeError`.

All three are `Validation` failures. Pass the URL as a string when you use placeholders: a `URL` object percent-encodes the braces, so `.route()` cannot find them.

```ts
import { RequestBuilder } from 'tsentials/http';

const noPlaceholder = await RequestBuilder.get('/users/{id}').route('userId', 7).send();
if (!noPlaceholder.ok) console.log(noPlaceholder.errors[0]?.code); // RequestBuilder.RouteParameterNotFound

const cyclic: { self?: unknown } = {};
cyclic.self = cyclic;
const notSent = await RequestBuilder.post('/users').json(cyclic).send();
if (!notSent.ok) console.log(notSent.errors[0]?.code, notSent.errors[0]?.type); // TypeError Validation
```

## Status mapping

`httpStatusToErrorType(status)` maps a status to an `ErrorType`:

| Status | ErrorType |
|--------|-----------|
| 400, 411, 413, 414, 415, 416, 417, 422 | `Validation` |
| 401, 407 | `Unauthorized` |
| 403 | `Forbidden` |
| 404, 410 | `NotFound` |
| 409, 412, 429 | `Conflict` |
| 408 and any status of 500 or more | `Unexpected` |
| anything else (402, 405, 406, ...) | `Failure` |

`httpStatusToError(status, description?)` builds an error with code `Http.{status}` and that type.

`problemDetailsToErrors(status, body)` reads a problem+json (RFC 9457) body. `fetchResult` uses it for every error response:

- An `errors` list `[{ code, description, type? }]` gives one error per entry. `type` is an `ErrorType` name in any case or an ordinal. An entry with a missing or unknown type is `Validation`.
- An `errors` dictionary `{ field: string | string[] }` gives one `Validation` error per message, with the field as the code.
- An `errorCodes` string list sets the codes and their order. A code with entries in `errors` gives those entries. A code without entries gives an error with that code, the status type, and `detail` (else `title`) as the description. Entries whose code is not in `errorCodes` follow the listed ones.
- With neither, the result is the single `httpStatusToError` error, described by `detail` or `title`.

```ts
import { httpStatusToError, problemDetailsToErrors } from 'tsentials/http';

const plain = httpStatusToError(404, 'User not found');
console.log(plain.code, plain.type); // Http.404 NotFound

const [err] = problemDetailsToErrors(404, {
  title: 'Not Found',
  status: 404,
  detail: 'No user with id 42.',
  errorCodes: ['User.NotFound'],
});
console.log(err?.code, err?.type, err?.description); // User.NotFound NotFound No user with id 42.

const fields = problemDetailsToErrors(400, { errors: { email: ['Email is required.'] } });
console.log(fields.map((e) => `${e.type} ${e.code}: ${e.description}`)); // [ 'Validation email: Email is required.' ]
```

`extractErrorDescription(response)` is async. `await extractErrorDescription(response)` resolves to `detail`, else `title`, from a JSON or problem+json `Response`. It resolves to `undefined` for other bodies and never rejects.

## Response metadata and retries

`fetchResult` adds metadata to the first error of a failed response. The keys are in `HttpErrorMetadataKeys`:

- `httpStatus`: the status. It is always present when the server answered.
- `retryAfterMs`: the `Retry-After` header in ms. An HTTP-date is measured from the response `Date` header, or the local clock when that is missing. `parseRetryAfter(value, now?)` parses one header value.
- `idempotencyReplayed`: `true` when the response had `Idempotency-Replayed: true`.
- `problemCode`: the top-level `code` of the problem body.

`idempotentRetryClassifier(method, hasIdempotencyKey)` returns a `shouldRetry` predicate for `withRetry` or `retryIfFailed` in `tsentials/resilience`. GET, HEAD, PUT, DELETE and OPTIONS are safe; every other method is unsafe. The rules, in order:

1. An unsafe method without a key is never retried.
2. A replayed response is not retried.
3. No response (network error or timeout, no `httpStatus`) is retried when the error is `Unexpected`.
4. A 409 `Idempotency.InFlight` is retried only with a key. Any other 409 is not.
5. 408, 429, 503 and 504 are retried.
6. Any other 5xx is retried for a safe method only. Everything else is not.

`withIdempotencyKey(init, key?, options?)` returns a copy of `init` with an `Idempotency-Key` header. Reuse that init for every retry of one operation.

```ts
import { Err, ErrorMetadata } from 'tsentials/errors';
import { idempotentRetryClassifier } from 'tsentials/http';

const status = (code: number) => Err.unexpected('Http.' + code, 'x', ErrorMetadata.fromRecord({ httpStatus: code }));

// An unsafe method without a key is never retried.
const post = idempotentRetryClassifier('POST', false);
console.log(post(status(503))); // false

const keyedPost = idempotentRetryClassifier('POST', true);
console.log(keyedPost(status(503)), keyedPost(status(500))); // true false

const get = idempotentRetryClassifier('GET', false);
console.log(get(status(500)), get(Err.unexpected('TypeError', 'fetch failed'))); // true true
```

```ts no-run
import { fetchResult, idempotentRetryClassifier, withIdempotencyKey } from 'tsentials/http';
import { ResiliencePolicy } from 'tsentials/resilience';

const init = withIdempotencyKey({ method: 'POST', body: JSON.stringify({ sku: 'A1' }), headers: { 'content-type': 'application/json' } });
const order = await ResiliencePolicy.create()
  .withRetry({ maxAttempts: 3, delay: 200, shouldRetry: idempotentRetryClassifier('POST', true) })
  .execute((signal) => fetchResult.send<{ id: string }>('https://api.example.com/orders', { ...init, signal }));
console.log(order.ok);
```

The server side of idempotency keys is in `tsentials/idempotency`.

## Problem responses (server)

- `toProblemDetails(errors, options?)` builds a plain problem body: `{ type, title, status, detail, ...extensions, errorCodes, errors? }`.
- `toProblemResponse(errors, options?)` wraps it in a `Response` with `content-type: application/problem+json`.
- `resultToResponse(result, options?)` answers a success with 200 and the value as JSON, or 204 for `Result.ok()`. A failure goes to `toProblemResponse`.

How the body is built:

- The primary error is the one with the highest `errorTypeToHttpStatus` status. The first one wins a tie. It gives `status`, `title` (from its type, such as `Not Found` or `Validation Error`) and `detail`.
- `type` is the RFC 9110 section link (`rfc9110TypeUri`). It is left out for a status without one.
- `errorCodes` lists every code once, in order. `errors` lists the `Validation` errors as `{ code, description }` and is left out when there are none.
- Options: `status` and `title` replace the defaults. An overridden `status` without a `title` gets the reason phrase, such as `Service Unavailable`. `typeUri` replaces the link function, `extensions` adds members, and `headers` (responses only) adds headers.
- The status comes from the error type only. For codes that need another status, such as `Idempotency.KeyReused` (422), pass `status`.
- `toProblemDetails([])` throws `TypeError`.
- `fetchResult` and `problemDetailsToErrors` read the body back with the same codes, order and types. A non-validation error that is not the primary one comes back with the primary error's description and the type of the status.

```ts
import { Err } from 'tsentials/errors';
import { Result } from 'tsentials/result';
import { resultToResponse, toProblemDetails, toProblemResponse } from 'tsentials/http';

const errors = [Err.validation('Email.Required', 'Email is required.'), Err.conflict('User.Exists', 'User already exists.')];
console.log(toProblemDetails(errors));
// {
//   type: 'https://tools.ietf.org/html/rfc9110#section-15.5.10',
//   title: 'Conflict',
//   status: 409,
//   detail: 'User already exists.',
//   errorCodes: [ 'Email.Required', 'User.Exists' ],
//   errors: [ { code: 'Email.Required', description: 'Email is required.' } ]
// }

const res = toProblemResponse([Err.notFound('User.NotFound', 'User 7 was not found.')], {
  extensions: { traceId: 'abc' },
  headers: { 'cache-control': 'no-store' },
});
console.log(res.status, res.headers.get('content-type')); // 404 application/problem+json
const body = (await res.json()) as { traceId: string; errorCodes: string[] };
console.log(body.traceId, body.errorCodes); // abc [ 'User.NotFound' ]

console.log(resultToResponse(Result.ok()).status, resultToResponse(Result.success({ id: 1 })).status); // 204 200
```

## Conditional requests (server)

- `formatETag(value, { weak }?)` quotes an opaque value, such as a version number: `formatETag(7)` is `"7"`. It throws `RangeError` for a space, quote, control or non-ASCII character.
- `computeETag(content, { weak }?)` returns a promise of the base64url SHA-256 of a string or bytes (Web Crypto). Both helpers give strong tags unless you pass `weak: true`.
- `notModified(request, { etag, lastModified }, headers?)` returns a 304 `Response` or `undefined` (send the full response). It only answers `GET` and `HEAD`. `If-None-Match` uses weak comparison and `*` matches. Without `If-None-Match`, `If-Modified-Since` is compared with second precision. The 304 carries `ETag`, `Last-Modified` and your `headers`.
- `checkIfMatch(request, current, { required }?)` returns a problem+json `Response` to send instead of the write, or `undefined` to go on. It only checks `POST`, `PUT`, `PATCH` and `DELETE`. Pass `null` or `undefined` as `current` when the resource does not exist. It uses strong comparison, so weak tags never match, and `*` passes for any existing resource.

| `checkIfMatch` outcome | Status | `code` in the body (`ConditionalErrorCodes`) |
|---------|--------|------|
| no `If-Match` and `required: true` | 428 | `Http.PreconditionRequired` |
| malformed header, or `*` mixed with tags | 400 | `Http.InvalidIfMatch` |
| no tag matches, or the resource is missing | 412 | `Http.PreconditionFailed` |

```ts
import { checkIfMatch, formatETag, notModified } from 'tsentials/http';

const item = { version: 7, updatedAt: new Date('2026-01-01T00:00:00Z') };
const etag = formatETag(item.version);
console.log(etag); // "7"

const get = new Request('https://example.com/items/1', { headers: { 'if-none-match': 'W/"7"' } });
const cached = notModified(get, { etag, lastModified: item.updatedAt }, { 'cache-control': 'max-age=60' });
console.log(cached?.status, cached?.headers.get('etag')); // 304 "7"

const put = (ifMatch?: string) =>
  new Request('https://example.com/items/1', { method: 'PUT', ...(ifMatch && { headers: { 'if-match': ifMatch } }) });
console.log(checkIfMatch(put('"7"'), { etag })); // undefined
console.log(checkIfMatch(put('"6"'), { etag })?.status); // 412
console.log(checkIfMatch(put(), { etag }, { required: true })?.status); // 428
console.log(checkIfMatch(put('W/"7"'), { etag })?.status); // 412
```

`parseETagList(header)` returns `'*'`, the tags as written, `[]` for a missing header, or `undefined` when malformed. `compareETags(a, b, 'strong' | 'weak')` follows RFC 9110 section 8.8.3.2.

The `If-Match` check is not atomic with the write: also pass the version as a concurrency token to the update. `If-Unmodified-Since`, and `If-None-Match` on unsafe methods, are not evaluated.

## Blocked addresses (SSRF checks)

`isBlockedAddress(address)` returns `true` for an IP literal that a server must not call on behalf of a user-supplied URL. Blocked ranges:

- unspecified, loopback, private (RFC 1918) and CGNAT (`100.64.0.0/10`)
- link-local, including the `169.254.169.254` metadata endpoint, and unique local (`fc00::/7`)
- multicast, broadcast and reserved ranges
- documentation and benchmark ranges

An IPv4 address inside IPv6 (`::ffff:127.0.0.1`, `64:ff9b::a9fe:a9fe`, `2002:c0a8:101::`) is checked as IPv4 too.

Parsing is strict. Anything that is not a plain IP literal returns `true`. That includes host names, `127.1`, `0177.0.0.1`, `0x7f000001`, zone ids (`fe80::1%eth0`) and surrounding spaces. IPv6 in brackets, as `URL.hostname` gives it, is accepted.

```ts
import { isBlockedAddress } from 'tsentials/http';

console.log(isBlockedAddress('93.184.215.14')); // false
console.log(isBlockedAddress('10.0.0.5'), isBlockedAddress('169.254.169.254')); // true true
console.log(isBlockedAddress('::ffff:127.0.0.1'), isBlockedAddress('[::1]')); // true true
console.log(isBlockedAddress('example.com'), isBlockedAddress('127.1')); // true true
```

Resolve the host first and check every address the lookup returns:

```ts no-run
import { lookup } from 'node:dns/promises';
import { fetchResult, isBlockedAddress } from 'tsentials/http';

async function assertPublicHost(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = await lookup(host, { all: true }); // an IP literal comes back as is
  if (addresses.length === 0 || addresses.some((a) => isBlockedAddress(a.address))) {
    throw new Error(`Blocked outbound host ${url.hostname}`);
  }
}

const target = new URL('https://example.com/data');
await assertPublicHost(target);
const data = await fetchResult.get<unknown>(target, { redirect: 'manual' });
console.log(data.ok);
```

This is a pure check, not a full SSRF defence. `fetch` resolves the host again, so a DNS rebinding answer can still reach a blocked address. Pin the checked address in the connection to prevent that. `fetch` follows redirects by default: pass `redirect: 'manual'` and check each `Location` yourself.

## HttpCodes

`HttpCodes` holds named status constants (`HttpCodes.Ok` is 200, `HttpCodes.NotFound` is 404, `HttpCodes.TooManyRequests` is 429, ...). `HttpCode` is the union of their values.

```ts
import { HttpCodes } from 'tsentials/http';

console.log(HttpCodes.Created, HttpCodes.Conflict, HttpCodes.ServiceUnavailable); // 201 409 503
```

## Gotchas

- Call `fetchResult.get<T>(url)`, not `fetchResult<T>(url)`.
- The `RequestBuilder` terminal method is `.send<T>()`.
- `RequestBuilder.delete(...).send()` fails with `NotFound` on an empty JSON body. `fetchResult.delete` succeeds.
- A caller abort rejects the promise. A timeout is a failure (`Http.Timeout`).
- Pass the type argument (`get<User>`). The body is not validated at runtime; check it with `tsentials/json` or `tsentials/validation` when it matters.
- Works wherever global `fetch` exists (Node.js 22 or later, browsers).

## Related skills

- `tsentials-errors`: the `AppError` values and `errorTypeToHttpStatus`.
- `tsentials-result`: chain the returned `Result` (`fromAsync(...).andThen(...)`).
- `tsentials-resilience`: retries, circuit breaker and timeouts around HTTP calls.
- `tsentials-idempotency`: the server side of `Idempotency-Key`.
