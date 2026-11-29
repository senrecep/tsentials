---
name: tsentials-uuid
description: Use when generating ids. uuidv7(at?) makes RFC 9562 time-ordered UUIDv7 strings, monotonicUuidv7() keeps strict order within one millisecond, uuidv5()/createUuidv5() make deterministic name-based UUIDv5, sqlServerUuid() makes version 8 ids ordered for SQL Server uniqueidentifier keys, and uuidToBase64Url/uuidFromBase64Url convert to and from 22-character base64url. Uses Web Crypto, no dependencies.
---

# tsentials/uuid

Use it for ids that sort by creation time (primary keys, event ids) or for ids derived from a name. Import from `tsentials/uuid`; the root `tsentials` entry does not export it.

```ts
import {
  createUuidv5,
  monotonicUuidv7,
  sqlServerUuid,
  uuidFromBase64Url,
  uuidToBase64Url,
  uuidv5,
  uuidv7,
  UuidNamespaces,
} from 'tsentials/uuid';
```

## uuidv7

Returns a lowercase, hyphenated UUIDv7. The first 48 bits are the Unix milliseconds of `Date.now()` or of `at`. The other 74 bits are random.

```ts
import { uuidv7 } from 'tsentials/uuid';

const id = uuidv7();
console.log(id.length, id[14]); // 36 7

// at: a Date, Unix milliseconds, or any { utcNowMs(): number } such as a DateTimeProvider
const fixed = uuidv7(new Date('2025-01-01T00:00:00Z'));
console.log(fixed.slice(0, 13)); // 01941f29-7c00

// Read the creation time back
console.log(new Date(Number.parseInt(fixed.replace(/-/g, '').slice(0, 12), 16)).toISOString());
// 2025-01-01T00:00:00.000Z
```

## monotonicUuidv7

Each id sorts after every earlier `monotonicUuidv7()` id from the same process. It takes no `at`.

```ts
import { monotonicUuidv7 } from 'tsentials/uuid';

const ids = Array.from({ length: 1000 }, () => monotonicUuidv7());
console.log(ids.every((id, i) => i === 0 || (ids[i - 1] as string) < id)); // true
```

## uuidv5 and createUuidv5

`uuidv5(namespace, name)` hashes with Web Crypto SHA-1 and returns a `Promise<string>`. `createUuidv5(sha1)` builds a synchronous version from any SHA-1 function. `UuidNamespaces` has `dns`, `url`, `oid` and `x500`.

```ts
import { createHash } from 'node:crypto';
import { createUuidv5, uuidv5, UuidNamespaces } from 'tsentials/uuid';

console.log(await uuidv5(UuidNamespaces.dns, 'python.org')); // 886313e1-3b8a-5372-9b90-0c9aee199e5d

const uuidv5Sync = createUuidv5((data) => createHash('sha1').update(data).digest());
console.log(uuidv5Sync(UuidNamespaces.dns, 'python.org')); // 886313e1-3b8a-5372-9b90-0c9aee199e5d
```

## sqlServerUuid

Returns a version 8 id for a SQL Server `uniqueidentifier` key. SQL Server compares the last 6 bytes first, so the 48-bit millisecond timestamp is there. An 18-bit counter, like the one in `monotonicUuidv7` but with its own state, follows the variant. Each id sorts after the previous one in SQL Server order, not in string order.

```ts
import { sqlServerUuid } from 'tsentials/uuid';

const id = sqlServerUuid();
console.log(id[14]); // 8
console.log(id.length); // 36
```

## uuidToBase64Url and uuidFromBase64Url

`uuidToBase64Url(uuid, { byteOrder? })` writes the 16 bytes as 22 base64url characters without padding. `uuidFromBase64Url(text, { byteOrder? })` reads them back and returns `Result<string>`.

`byteOrder` is `'guid'` by default: the Microsoft GUID byte layout, with bytes 0-3, 4-5 and 6-7 reversed. `'rfc'` keeps the bytes in hex string order. Use the same order to write and to read.

```ts
import { uuidFromBase64Url, uuidToBase64Url } from 'tsentials/uuid';

const uuid = '0198c5a1-2f3b-7c4d-8e5f-6a7b8c9d0e1f';
const short = uuidToBase64Url(uuid);
console.log(short); // ocWYATsvTXyOX2p7jJ0OHw
console.log(uuidToBase64Url(uuid, { byteOrder: 'rfc' })); // AZjFoS87fE2OX2p7jJ0OHw

const back = uuidFromBase64Url(short);
if (back.ok) console.log(back.value); // 0198c5a1-2f3b-7c4d-8e5f-6a7b8c9d0e1f

const bad = uuidFromBase64Url('AZjFoS87fE2OX2p7jJ0OHw==');
if (!bad.ok) console.log(bad.errors[0]?.code); // Uuid.InvalidBase64Url
```

## Gotchas

- `uuidToBase64Url` takes only the hyphenated 36-character form, in any case. Anything else throws `TypeError`.
- `uuidFromBase64Url` takes exactly 22 base64url characters (no padding, no `+` or `/`) and returns a lowercase id. Anything else is a Validation failure `Uuid.InvalidBase64Url`. The 4 unused low bits of the last character are ignored.
- Reading a `'guid'` string with `'rfc'` (or the other way) gives a different, valid id. Nothing can detect the mix-up.
- `sqlServerUuid()` ids are not in string order. Sort them in SQL Server, not with `<` in JavaScript.
- `uuidv7()` ids made in the same millisecond have no defined order. Use `monotonicUuidv7()` when order matters.
- `monotonicUuidv7()` stores an 18-bit counter in `rand_a` (12 bits) and the 6 bits after the variant. The counter restarts at 0 when the clock moves to a new millisecond. If the clock stays put or goes back, the counter keeps rising on the last timestamp. On overflow the timestamp moves 1 ms ahead, so ids never repeat or go out of order.
- Order holds within one process (one module instance). Ids from several processes are ordered only by millisecond.
- `uuidv7(at)` floors the milliseconds. It throws `RangeError` for NaN (an Invalid Date too), a negative value, or more than `2^48 - 1`. It does not change the monotonic state.
- A string name is hashed as UTF-8. A `Uint8Array` name is hashed as is.
- An invalid namespace or a string with a lone surrogate gives a `TypeError`: `uuidv5` rejects and the `createUuidv5` function throws. A `sha1` that does not return at least 16 bytes synchronously also throws `TypeError`.
- Never use these ids as secrets or bearer tokens. A v7 timestamp is readable and its counter is guessable. A v5 id is deterministic: anyone who knows the namespace and name can compute it. Use `crypto.randomUUID()` instead.

## Related

- `tsentials-time`: a `DateTimeProvider` can be passed as `at`.
- `tsentials-idempotency`: builds keys with UUIDv5.
