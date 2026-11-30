---
name: tsentials-uuid
description: Use when generating ids: uuidv7(at?) for RFC 9562 time-ordered UUIDv7 strings, monotonicUuidv7() for ids that keep strict order within one millisecond, and uuidv5()/createUuidv5() for deterministic name-based UUIDv5, using Web Crypto and no dependencies.
---

# tsentials/uuid skill

Use when you need ids that sort by creation time, such as database primary keys or event ids, or deterministic ids derived from a name.

## API

```typescript
import { uuidv7, monotonicUuidv7, uuidv5, createUuidv5, UuidNamespaces } from 'tsentials/uuid';

uuidv7();          // '019a6f3c-8d2e-7b41-9f3a-1c2d3e4f5a6b'
uuidv7(at);        // at: Date | Unix ms | { utcNowMs(): number } (a DateTimeProvider fits)
monotonicUuidv7(); // sorts after every earlier monotonicUuidv7() in this process

await uuidv5(UuidNamespaces.dns, 'python.org');   // '886313e1-3b8a-5372-9b90-0c9aee199e5d'
createUuidv5((d) => createHash('sha1').update(d).digest())(UuidNamespaces.url, name); // sync string
```

The v7 functions return a lowercase, hyphenated string with version `7` and the RFC variant (`8`, `9`, `a` or `b`).

## Patterns

- The first 48 bits are the timestamp (`Date.now()` or `at`) in big-endian order: `parseInt(id.replace(/-/g, '').slice(0, 12), 16)` gives the creation time in milliseconds.
- `uuidv7()` fills the other 74 bits from `crypto.getRandomValues`. Two ids in the same millisecond have no defined order.
- `monotonicUuidv7()` puts an 18-bit counter in `rand_a` (12 bits) and the 6 bits after the variant, like the CSharpEssentials `Guider` version 7 monotonic generator. The counter restarts at 0 on each new millisecond. When it overflows, or the clock goes back, the timestamp moves one millisecond ahead, so ids never repeat or go out of order.
- `uuidv7(at)` floors the milliseconds and throws `RangeError` for NaN (an Invalid Date included), a negative value or more than `2^48 - 1`. It does not touch the monotonic state; `monotonicUuidv7` takes no `at`.
- `uuidv5(namespace, name)` returns a `Promise<string>` (Web Crypto SHA-1); `createUuidv5(sha1)` builds a synchronous variant from any SHA-1 returning `Uint8Array` or `ArrayBuffer`. A string name is hashed as UTF-8; a `Uint8Array` is hashed as is. An invalid namespace or a lone surrogate makes `uuidv5` reject and the `createUuidv5` function throw, both with `TypeError`; so does a `sha1` that returns fewer than 16 bytes synchronously. `UuidNamespaces` has `dns`, `url`, `oid`, `x500`.
- The order holds within one process (one module instance). Ids from several processes are only ordered by millisecond.
- Do not use any of these ids as a secret or bearer token: a v7 timestamp is readable and its counter is guessable, and a v5 id is deterministic, so anyone who knows the namespace and name can compute it. Use `crypto.randomUUID()` for those.
