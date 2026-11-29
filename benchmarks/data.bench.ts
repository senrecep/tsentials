import { deepClone } from 'tsentials/clone';
import { Err } from 'tsentials/errors';
import { toProblemDetails } from 'tsentials/http';
import { safeJsonParse } from 'tsentials/json';
import { keysetOrdering, keysetPaginate } from 'tsentials/pagination';
import { monotonicUuidv7, uuidv7 } from 'tsentials/uuid';
import { test } from 'vitest';

const record = {
  id: 'o-1',
  createdAt: new Date(0),
  tags: ['a', 'b', 'c'],
  customer: { name: 'Ada', address: { city: 'London', lines: ['1 Main St', 'Flat 2'] } },
  items: Array.from({ length: 20 }, (_, i) => ({ sku: `sku-${i}`, quantity: i, price: i * 1.5 })),
};
const json = JSON.stringify(record);

test('deepClone', async ({ bench }) => {
  await bench('nested record with 20 items', () => {
    deepClone(record);
  }).run();
});

test('safeJsonParse', async ({ bench }) => {
  await bench.compare(
    bench('safeJsonParse', () => {
      safeJsonParse(json);
    }),
    bench('JSON.parse', () => {
      JSON.parse(json);
    }),
  );
});

test('uuidv7', async ({ bench }) => {
  await bench.compare(
    bench('uuidv7', () => {
      uuidv7();
    }),
    bench('monotonicUuidv7', () => {
      monotonicUuidv7();
    }),
  );
});

interface Order {
  id: number;
  createdAt: Date;
}
const orders: Order[] = Array.from({ length: 10_000 }, (_, i) => ({
  id: i + 1,
  createdAt: new Date(1_700_000_000_000 + (i % 500) * 1000),
}));
const byNewest = keysetOrdering<Order>('Order')
  .descending('createdAt', 'date')
  .ascending('id', 'number');
const firstPage = keysetPaginate(orders, { limit: 50 }, byNewest);
const after = firstPage.ok ? firstPage.value.nextCursor : undefined;
if (after === undefined) throw new Error('The first page has no next cursor.');

test('keysetPaginate (10 000 items, 50 per page)', async ({ bench }) => {
  await bench.compare(
    bench('first page', () => {
      keysetPaginate(orders, { limit: 50 }, byNewest);
    }),
    bench('page after a cursor', () => {
      keysetPaginate(orders, { limit: 50, after }, byNewest);
    }),
  );
});

const errors = [
  Err.validation('name.NotEmpty', 'Name must not be empty.'),
  Err.validation('email.Invalid', 'Email is not valid.'),
  Err.conflict('User.Exists', 'The user already exists.'),
];

test('toProblemDetails', async ({ bench }) => {
  await bench('three errors', () => {
    toProblemDetails(errors);
  }).run();
});
