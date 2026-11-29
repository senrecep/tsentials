---
name: tsentials-pagination
description: Use when paging collections. paginate() does in-memory offset paging (pageNumber/pageSize/search, totalPages, hasNextPage); keysetOrdering + keysetPaginate do stable cursor paging; planKeysetPage, createKeysetPageResponse, keysetPredicate and keysetPredicateToSql run keyset paging against a database; encodeCursor/decodeCursor and CursorProtector handle cursors.
---

# tsentials/pagination

Offset paging and keyset (cursor) paging. Import from `tsentials/pagination`; the root `tsentials` entry does not export it.

## When to use

- Offset paging (`pageNumber`, `pageSize`): admin tables and small lists where users jump to page N.
- Keyset paging (`after` / `before` cursors): feeds and large tables. Pages stay stable while rows are inserted.

## Import

```ts no-run
import { paginate, keysetOrdering, keysetPaginate } from 'tsentials/pagination';
import { planKeysetPage, createKeysetPageResponse, keysetPredicate, keysetPredicateToSql } from 'tsentials/pagination';
import { encodeCursor, decodeCursor, normalizePaginationRequest, skipCount, createPaginationResponse } from 'tsentials/pagination';
import type { PaginationResponse, KeysetPaginationResponse, CursorProtector } from 'tsentials/pagination';
```

## Offset paging (in memory)

```ts
import { paginate } from 'tsentials/pagination';

const users = ['Ann', 'Bob', 'Cid', 'Dan', 'Eve'].map((name, i) => ({ id: i + 1, name }));

const page = paginate(users, { pageNumber: 2, pageSize: 2 });
console.log(page.items.map((u) => u.name), page.totalCount, page.totalPages); // [ 'Cid', 'Dan' ] 5 3
console.log(page.hasPreviousPage, page.hasNextPage); // true true

const found = paginate(users, { pageNumber: 1, pageSize: 10, search: ' an ' }, {
  search: (term) => (u) => u.name.toLowerCase().includes(term.toLowerCase()),
  includeTotalCount: false, // totalCount becomes -1
});
console.log(found.items.map((u) => u.name), found.totalCount); // [ 'Ann', 'Dan' ] -1
```

- Options: `search`, `includeTotalCount` and `maxPageSize` (default 100). `pageNumber` is clamped to at least 1, and `pageSize` to `[1, maxPageSize]`. Offset helpers never throw on out-of-range input.
- `search` is trimmed; the filter runs only when the term is not empty.
- For database queries use `normalizePaginationRequest(request, max?)`, `skipCount(request)` (the OFFSET) and `createPaginationResponse(items, pageNumber, pageSize, totalCount)`. `normalizeCursorRequest`, `CursorPaginationRequest` and `NormalizedCursorPaginationRequest` are deprecated and will be removed in 5.0: use keyset paging (`KeysetPaginationRequest` with `planKeysetPage` or `keysetPaginate`), which validates the cursor.

## Keyset paging (in memory)

```ts
import { keysetOrdering, keysetPaginate } from 'tsentials/pagination';

type Order = { id: number; createdAt: Date };
const orders: Order[] = [1, 2, 3, 4, 5].map((id) => ({ id, createdAt: new Date(Date.UTC(2024, 0, id)) }));

const byNewest = keysetOrdering<Order>('Order')
  .descending('createdAt', 'date')
  .ascending('id', 'number'); // the last key must be unique

const first = keysetPaginate(orders, { limit: 2 }, byNewest);
if (first.ok) {
  console.log(first.value.items.map((o) => o.id), first.value.hasNext); // [ 5, 4 ] true

  const next = keysetPaginate(orders, { limit: 2, after: first.value.nextCursor }, byNewest);
  if (next.ok) console.log(next.value.items.map((o) => o.id)); // [ 3, 2 ]
}

const bad = keysetPaginate(orders, { after: 'not-a-cursor' }, byNewest);
console.log(!bad.ok && bad.errors[0]?.code); // KeysetPagination.InvalidCursor
```

- Key kinds: `'number' | 'string' | 'date' | 'bigint'`. A third argument to `ascending` / `descending` is a custom accessor for values that are not a plain property.
- A response has `items`, `nextCursor`, `previousCursor`, `hasNext` and `hasPrevious`. Pass `{ before: previousCursor }` to page backwards.
- `limit` defaults to 10 and is clamped to `[1, maxLimit]` (default 100). Options: `{ maxLimit, maxCursorLength, protector }`.

Failure codes (all `Validation`):

| Code | Cause |
|------|-------|
| `KeysetPagination.InvalidCursor` | malformed, too long or tampered cursor |
| `KeysetPagination.AfterAndBefore` | both `after` and `before` are set |
| `KeysetPagination.CursorDirectionMismatch` | an `after` cursor passed as `before`, or the reverse |
| `KeysetPagination.CursorKeyMismatch` | the cursor was issued for another ordering |
| `KeysetPagination.UnsupportedCursorVersion` | unknown cursor format version |

## Keyset paging against a database

`planKeysetPage` validates the request and decodes the cursor. Fetch `plan.take` rows (`limit + 1`) strictly beyond `plan.cursor`, sorted by the ordering (inverted when `plan.reverse`), then build the page with `createKeysetPageResponse`. `keysetPredicate` describes the cursor filter as data, and `keysetPredicateToSql` renders it as a parameterised `WHERE` fragment.

```ts
import { createKeysetPageResponse, keysetOrdering, keysetPredicate, keysetPredicateToSql, planKeysetPage } from 'tsentials/pagination';

type Order = { id: number; createdAt: Date };
const byNewest = keysetOrdering<Order>('Order').descending('createdAt', 'date').ascending('id', 'number');

// First page: no cursor. The rows stand in for `SELECT ... ORDER BY created_at DESC, id ASC LIMIT 3`.
const plan = planKeysetPage({ limit: 2 }, byNewest);
if (plan.ok) {
  const rows: Order[] = [5, 4, 3].map((id) => ({ id, createdAt: new Date(Date.UTC(2024, 0, id)) }));
  const page = createKeysetPageResponse(rows, plan.value, byNewest);
  console.log(page.items.map((o) => o.id), page.hasNext); // [ 5, 4 ] true

  // Next page: the cursor becomes a WHERE fragment.
  const nextPlan = planKeysetPage({ limit: 2, after: page.nextCursor }, byNewest);
  if (nextPlan.ok && nextPlan.value.cursor) {
    const where = keysetPredicate(byNewest, nextPlan.value.cursor, nextPlan.value.reverse);
    const { sql, values } = keysetPredicateToSql(where, {
      columns: { createdAt: 'created_at', id: 'id' }, // required; written into the SQL as is
      placeholder: (i) => `$${i}`, // default '?'
    });
    console.log(sql); // created_at <= $1 AND (created_at < $2 OR (created_at = $3 AND id > $4))
    console.log(values.length); // 4
  }
}
```

`keysetPredicate` returns `{ seek, anyOf }`, meaning `seek AND (anyOf[0] OR anyOf[1] OR ...)`. Each `anyOf` entry is an AND of `{ path, operator, value }`. Ascending keys use `>`, descending keys `<`, and `reverse` flips every key. `seek` is a redundant `>=` / `<=` on the first key so the database can use an index led by it; it is `undefined` for a single key. Map the predicate to an ORM query, or render it with `keysetPredicateToSql`.

Cursor protection (for example HMAC signing): implement `CursorProtector` (`protect`, `tryUnprotect`) and pass `{ protector }` in the keyset options. `encodeCursor` and `decodeCursor` are exported for custom flows.

## Gotchas

- Keyset functions return `Result` failures for bad cursors. They throw `TypeError` for an ordering without keys and `RangeError` for invalid options.
- Cursors are bound to the ordering fingerprint. Changing the ordering invalidates existing cursors.
- The last key must be unique (usually `id`), or rows are skipped or repeated.
- Keys are never null, so the SQL has no `IS NULL` branches. A null key value throws. `keysetPredicate` also throws `TypeError` on a cursor of the wrong length. `encodeCursor` returns failure `KeysetPagination.InvalidKeyValue` instead of throwing.
- In-memory string keys compare ordinally (code units), which can differ from a database collation.
- `keysetPredicateToSql` puts only the `columns` identifiers into the SQL text; values go to `values`. A key path missing from `columns` throws `TypeError`. Never build `columns` from user input.

## Related skills

- `tsentials-result`: the `Result` returned by keyset paging.
- `tsentials-http`: return pages from HTTP handlers.
