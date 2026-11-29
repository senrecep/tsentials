import { InMemoryOutboxStore, type NewOutboxMessage } from '../../src/outbox/index.js';

const at = new Date('2026-01-01T00:00:00Z');
const message = (id: string): NewOutboxMessage => ({
  id,
  type: 'T',
  content: '',
  occurredAt: at,
  nextAttemptAt: at,
});

describe('InMemoryOutboxStore', () => {
  it('orders messages of the same time by id, in any insertion order', async () => {
    const store = new InMemoryOutboxStore();
    await store.add([message('a'), message('c'), message('b')]);
    const claimed = await store.claim({ token: 't', batchSize: 10, now: at, leaseUntil: at });
    expect(claimed.map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });

  it('returns copies that callers cannot use to change stored dates', async () => {
    const store = new InMemoryOutboxStore();
    await store.add([message('a')]);
    const [claimed] = await store.claim({ token: 't', batchSize: 1, now: at, leaseUntil: at });
    claimed?.occurredAt.setTime(0);
    claimed?.leaseUntil?.setTime(0);
    const [stored] = store.messages();
    expect(stored?.occurredAt).toEqual(at);
    expect(stored?.leaseUntil).toEqual(at);
  });

  it('rejects a duplicate id within one add and adds nothing', async () => {
    const store = new InMemoryOutboxStore();
    await expect(store.add([message('a'), message('a')])).rejects.toThrow(
      "Outbox message 'a' already exists.",
    );
    expect(store.messages()).toEqual([]);
  });
});
