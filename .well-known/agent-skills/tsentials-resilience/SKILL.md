---
name: tsentials-resilience
description: Use when an operation that returns Result<T> needs retry, timeout or fallback. Covers the immutable ResiliencePolicy (withRetry, withTimeout, withFallback, run with execute(signal => ...)) and retryIfFailed for one-off retries. There is no built-in circuit breaker; use cockatiel. Failures never throw; only the caller's abort rejects.
---

# tsentials/resilience

Retry, timeout and fallback for operations that return `Result<T>`. Import from `tsentials/resilience`; the root `tsentials` entry does not export it.

## When to use

- A call to a network service or database can fail for a short time and should be retried.
- A failing dependency should be cut off for a while: use the circuit breaker of cockatiel. tsentials has none (`withCircuitBreaker` was removed in 5.0).
- An attempt must not run longer than a limit, or a failure should fall back to a default value.

## Import

```ts no-run
import { ResiliencePolicy, retryIfFailed, isRetryable, ResilienceErrorCode } from 'tsentials/resilience';
import type { RetryOptions, RetryIfFailedOptions } from 'tsentials/resilience';
```

## ResiliencePolicy

```ts
import { Err } from 'tsentials/errors';
import { ResiliencePolicy } from 'tsentials/resilience';
import { Result } from 'tsentials/result';

let calls = 0;
const flaky = async (_signal: AbortSignal) =>
  ++calls < 3 ? Result.failure<string>(Err.unexpected('Net.Down', 'Try again')) : Result.success('data');

const policy = ResiliencePolicy.create()
  .withRetry({ maxRetries: 3, delay: 10 })
  .withTimeout(1_000);

const result = await policy.execute(flaky);
console.log(result.ok && result.value, calls); // data 3
```

- Each `with…` call returns a new policy. The new strategy goes inside the earlier ones: the first one added is the outermost. `withFallback` is always outermost.
- `execute(action, { signal })` passes an `AbortSignal` to the action. The caller's signal and the timeout both abort it, so pass it on to the I/O.
- `execute` returns a `ResultAsync`; `await` gives a `Result`. It never rejects except with the caller's abort reason. A thrown action becomes an `Unexpected` failure.
- `executeValue(fn)` runs a function that returns a plain value and wraps it as a success.

### Options and defaults

| Method | Options |
|--------|---------|
| `withRetry(options?)` | `maxRetries` (retries, default 3; `maxAttempts` is its deprecated name, setting both throws `TypeError`), `delay` (default 1000 ms), `backoff`: `'constant' \| 'linear' \| 'exponential'` (default exponential: 1 s, 2 s, 4 s), `exponentialBackoff` (deprecated boolean; use `backoff`), `jitter` (×0.75 to ×1.25, default off; `useJitter` is its deprecated name, setting both throws `TypeError`), `maxDelay` (caps the backoff after jitter, not the `retryAfterMs` wait), `shouldRetry(error)` (replaces the retryable check; a throw stops retrying), `maxRetryAfterMs` (default 30 s) |
| `withTimeout(ms \| { timeout })` | per attempt when added after `withRetry`; 10 ms to 1 day; `{}` means 30 000 ms |
| `withFallback(signal => value)` / `withFallbackResult(action)` | value or `Result` used when the call fails or throws |

Invalid option values make the `with…` call throw `RangeError`. A failure whose first error has `retryAfterMs` metadata (set by `fetchResult` from `Retry-After`) waits at least that long, capped at `maxRetryAfterMs`.

### Timeout

```ts
import { ResilienceErrorCode, ResiliencePolicy } from 'tsentials/resilience';
import { Result } from 'tsentials/result';

const slow = (signal: AbortSignal) =>
  new Promise<Result<string>>((resolve, reject) => {
    const timer = setTimeout(() => resolve(Result.success('late')), 1_000);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

const timedOut = await ResiliencePolicy.create().withTimeout(20).execute(slow);
console.log(!timedOut.ok && timedOut.errors[0]?.code === ResilienceErrorCode.Timeout); // true
```

| Code | When | Type |
|------|------|------|
| `Resilience.Timeout` | the timeout aborted an attempt | `Failure` |
| `Resilience.CircuitBroken` | never produced by tsentials; map a circuit-breaker library's open-circuit error to it | `Failure` |

Compare with `ResilienceErrorCode.Timeout` and `ResilienceErrorCode.CircuitBroken`. The timeout is cooperative: an action that ignores its signal keeps running.

### Circuit breaker

`withCircuitBreaker`, `CircuitBreakerOptions` and the `circuitBreaker` option of `create` were removed in 5.0. Use cockatiel's `circuitBreaker`. Inside `breaker.execute`, throw on a retryable failure so the breaker counts it, then turn that error back into the failure. Map cockatiel's `BrokenCircuitError` to `Err.failure(ResilienceErrorCode.CircuitBroken, ...)` so callers keep the same code. The README section "Circuit breaker" has the full example.

### Fallback

```ts
import { Err } from 'tsentials/errors';
import { ResiliencePolicy } from 'tsentials/resilience';
import { Result } from 'tsentials/result';

const cached = await ResiliencePolicy.create<string>()
  .withTimeout(10_000)
  .withFallback(() => 'cached')
  .execute(async () => Result.failure<string>(Err.failure('X', 'down')));
console.log(cached.ok && cached.value); // cached
```

The fallback replaces any failure, Validation included, and any thrown value except the caller's abort. If the fallback throws, the result is an `Unexpected` failure.

## retryIfFailed

One-off retry without building a policy. It takes the `withRetry` options plus `signal`. Invalid options reject the returned promise.

```ts
import { Err } from 'tsentials/errors';
import { retryIfFailed } from 'tsentials/resilience';
import { Result } from 'tsentials/result';

let attempts = 0;
const result = await retryIfFailed(
  async () => (++attempts < 2 ? Result.failure<number>(Err.conflict('Row.Locked', 'Busy')) : Result.success(42)),
  { maxRetries: 2, delay: 10 },
);
console.log(result.ok && result.value, attempts); // 42 2
```

## What is retryable

A failure is retryable unless its first error is `Validation`, `Domain`, `NotFound`, `Unauthorized` or `Forbidden`. Thrown values are retryable, except the caller's abort. `isRetryable(result)` applies this rule.

## Gotchas

- `maxRetries` counts retries: the action runs at most `maxRetries + 1` times. The deprecated `maxAttempts` means the same; setting both throws `TypeError`.
- The caller's abort rejects with `signal.reason` and is never retried. Any other error, a timeout included, becomes a failure.
- Order matters. `.withRetry().withTimeout()` limits each attempt; `.withTimeout().withRetry()` limits the whole retry sequence.
- There is no public constructor. Use `ResiliencePolicy.create(options?)`. `create({ retry, timeout })` adds them in that order.

## Related skills

- `tsentials-result`: the `Result` and `ResultAsync` types.
- `tsentials-http`: `fetchResult` sets `retryAfterMs`; `idempotentRetryClassifier` for `shouldRetry`.
- `tsentials-idempotency`: make retried writes safe.
