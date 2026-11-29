# Idempotency on Redis

`contract.test.mjs` runs `describeIdempotencyStoreContract` against a real Redis with `RedisIdempotencyStore` and ioredis, including the `extend` scenarios. The extend script calls `PEXPIRE` only while the hash holds the caller's token and no payload, so an expired (deleted) key is never revived.

```sh
docker run --rm -p 6379:6379 redis:7-alpine
npm install
npm test
```

`REDIS_URL` overrides `redis://localhost:6379`.

`RedisIdempotencyStore` takes any client that implements `RedisLike` (`eval(script, keys, args)`). Adapters for ioredis and node-redis:

```ts no-run
import { RedisIdempotencyStore, type RedisLike } from 'tsentials/idempotency';

// Stand-ins for an ioredis client and a node-redis client.
declare const ioredis: { eval(script: string, numKeys: number, ...args: string[]): Promise<unknown> };
declare const nodeRedis: { eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown> };

const fromIoredis: RedisLike = { eval: (s, keys, args) => ioredis.eval(s, keys.length, ...keys, ...args) };
const fromNodeRedis: RedisLike = { eval: (s, keys, args) => nodeRedis.eval(s, { keys, arguments: args }) };

const store = new RedisIdempotencyStore(fromNodeRedis);
```
