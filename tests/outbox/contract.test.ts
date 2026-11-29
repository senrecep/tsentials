import {
  describeOutboxStoreContract,
  InMemoryOutboxStore,
  type OutboxMessage,
  type OutboxStore,
} from '../../src/outbox/index.js';

describeOutboxStoreContract('InMemoryOutboxStore', () => new InMemoryOutboxStore(), {
  describe,
  it,
});

interface Case {
  name: string;
  body: () => Promise<void>;
}

function collect(factory: () => OutboxStore, parallelism?: number): Case[] {
  const cases: Case[] = [];
  describeOutboxStoreContract(
    'Broken',
    factory,
    { describe: (_name, body) => body(), it: (name, body) => cases.push({ name, body }) },
    parallelism === undefined ? {} : { parallelism },
  );
  return cases;
}

async function failures(factory: () => OutboxStore): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const c of collect(factory)) {
    try {
      await c.body();
    } catch (error) {
      expect((error as Error).name).toBe('ContractAssertionError');
      out[c.name] = (error as Error).message;
    }
  }
  return out;
}

const nullStore = (): OutboxStore => ({
  add: async () => undefined,
  claim: async () => [],
  complete: async () => false,
  retry: async () => false,
  deadLetter: async () => false,
  release: async () => 0,
});

describe('describeOutboxStoreContract', () => {
  it('registers every scenario under one describe', () => {
    const names: string[] = [];
    describeOutboxStoreContract('X', () => new InMemoryOutboxStore(), {
      describe: (name, body) => {
        names.push(name);
        body();
      },
      it: () => undefined,
    });
    expect(names).toEqual(['X (outbox store contract)']);
    expect(collect(() => new InMemoryOutboxStore()).length).toBe(16);
  });

  it('passes the in-memory store with a custom parallelism', async () => {
    for (const c of collect(() => new InMemoryOutboxStore(), 3)) await c.body();
  });

  it('fails a store that stores nothing', async () => {
    const result = await failures(nullStore);
    expect(result['claims added messages with the token, lease and first attempt']).toContain(
      'expected one claimed message',
    );
    expect(result['rejects a duplicate id']).toContain('expected the call to reject');
    expect(result['keeps a leased message until the lease ends']).toContain('did not take over');
    expect(result['retry stores the error and the next attempt time']).toContain(
      'retry returned false',
    );
    expect(result['refuses calls with another token']).toBeUndefined();
    expect(result['adds nothing for an empty list']).toBeUndefined();
  });

  it('fails a store that claims everything and accepts every token', async () => {
    const result = await failures(() => {
      const inner = new InMemoryOutboxStore();
      return {
        add: (m, o) => inner.add(m, o),
        claim: async () => {
          const all = inner.messages().filter((m) => !m.processedAt);
          return all.map((m): OutboxMessage => ({ ...m, attempts: 7 }));
        },
        complete: async () => true,
        retry: async () => true,
        deadLetter: async () => true,
        release: async (ids) => ids.length,
      };
    });
    expect(result['claims added messages with the token, lease and first attempt']).toContain(
      'expected attempts 1',
    );
    expect(result['refuses calls with another token']).toContain('another token');
    expect(result['fences the old token after a take over']).toContain('stale complete');
    expect(result['gives parallel claims disjoint messages']).toContain('same message');
  });

  it('fails a store that loses fields or order', async () => {
    const result = await failures(() => {
      const inner = new InMemoryOutboxStore();
      return {
        add: (m, o) => inner.add(m, o),
        claim: async (req, signal) =>
          (await inner.claim(req, signal)).reverse().map(
            ({ leaseUntil: _l, claimToken: _c, error: _e, ...m }): OutboxMessage => ({
              ...m,
              content: 'x',
              occurredAt: new Date(0),
            }),
          ),
        complete: (...a) => inner.complete(...a),
        retry: (...a) => inner.retry(...a),
        deadLetter: (...a) => inner.deadLetter(...a),
        release: (...a) => inner.release(...a),
      };
    });
    expect(result['claims added messages with the token, lease and first attempt']).toContain(
      'changed the content',
    );
    expect(result['orders by occurredAt, then id']).toContain('wrong order');
    expect(result['retry stores the error and the next attempt time']).toContain(
      'did not store the error',
    );
  });
});
