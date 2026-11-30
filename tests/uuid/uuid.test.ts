import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { createFakeDateTimeProvider } from '../../src/time/index.js';
import {
  createUuidv5,
  monotonicUuidv7,
  UuidNamespaces,
  uuidv5,
  uuidv7,
} from '../../src/uuid/index.js';

const PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const timestampOf = (id: string) => Number.parseInt(id.replace(/-/g, '').slice(0, 12), 16);
const counterOf = (id: string) => {
  const hex = id.replace(/-/g, '');
  return (
    (Number.parseInt(hex.slice(13, 16), 16) << 6) | (Number.parseInt(hex.slice(16, 18), 16) & 0x3f)
  );
};

afterEach(() => {
  vi.restoreAllMocks();
});

// The monotonic generator keeps per-process state, so each of its tests gets a fresh module.
async function freshMonotonic() {
  vi.resetModules();
  return (await import('../../src/uuid/index.js')).monotonicUuidv7;
}

describe.each([
  ['uuidv7', uuidv7],
  ['monotonicUuidv7', monotonicUuidv7],
])('%s', (_, generate) => {
  it('sets the version 7 and RFC variant bits', () => {
    for (let i = 0; i < 100; i++) expect(generate()).toMatch(PATTERN);
  });

  it('encodes the current Unix millisecond timestamp', () => {
    const ms = 0xfedcba987654; // 48 bits, so the high bytes need more than 32-bit arithmetic
    vi.spyOn(Date, 'now').mockReturnValue(ms);
    expect(timestampOf(generate())).toBe(ms);
  });
});

describe('uuidv7', () => {
  it('returns distinct ids within one millisecond', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    expect(new Set(Array.from({ length: 1000 }, uuidv7)).size).toBe(1000);
  });
});

describe('monotonicUuidv7', () => {
  it('orders 10k ids generated within one millisecond', async () => {
    const monotonicUuidv7 = await freshMonotonic();
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const ids = Array.from({ length: 10_000 }, monotonicUuidv7);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
    expect(ids.every((id) => timestampOf(id) === 1_800_000_000_000)).toBe(true);
    expect(counterOf(ids[0] as string)).toBe(0);
    expect(counterOf(ids[9_999] as string)).toBe(9_999);
  });

  it('restarts the counter at zero on a new millisecond', async () => {
    const monotonicUuidv7 = await freshMonotonic();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_900_000_000_000);
    monotonicUuidv7();
    monotonicUuidv7();
    now.mockReturnValue(1_900_000_000_001);
    const id = monotonicUuidv7();
    expect(timestampOf(id)).toBe(1_900_000_000_001);
    expect(counterOf(id)).toBe(0);
  });

  it('stays ordered when the clock goes back', async () => {
    const monotonicUuidv7 = await freshMonotonic();
    const now = vi.spyOn(Date, 'now').mockReturnValue(2_000_000_000_000);
    const first = monotonicUuidv7();
    now.mockReturnValue(1_999_999_999_000);
    const second = monotonicUuidv7();
    expect(second > first).toBe(true);
    expect(timestampOf(second)).toBe(2_000_000_000_000);
  });

  it('carries counter overflow into the timestamp', async () => {
    const monotonicUuidv7 = await freshMonotonic();
    vi.spyOn(Date, 'now').mockReturnValue(2_100_000_000_000);
    let previous = monotonicUuidv7();
    for (let i = 0; i < 0x3ffff; i++) previous = monotonicUuidv7();
    expect(counterOf(previous)).toBe(0x3ffff);
    const next = monotonicUuidv7();
    expect(next > previous).toBe(true);
    expect(timestampOf(next)).toBe(2_100_000_000_001);
    expect(counterOf(next)).toBe(0);
  });
});

describe('uuidv7(at)', () => {
  it('encodes a Date, a number (floored) and a clock', () => {
    expect(timestampOf(uuidv7(new Date(1_700_000_000_123)))).toBe(1_700_000_000_123);
    expect(timestampOf(uuidv7(runInNewContext('new Date(1700000000123)')))).toBe(1_700_000_000_123);
    expect(timestampOf(uuidv7(1_700_000_000_456.9))).toBe(1_700_000_000_456);
    expect(timestampOf(uuidv7(createFakeDateTimeProvider(new Date(42))))).toBe(42);
    expect(uuidv7(0)).toMatch(PATTERN);
    expect(timestampOf(uuidv7(2 ** 48 - 1))).toBe(2 ** 48 - 1);
  });

  it.each([
    ['NaN', Number.NaN],
    ['an Invalid Date', new Date(Number.NaN)],
    ['a negative value', -1],
    ['2^48', 2 ** 48],
    ['Infinity', Number.POSITIVE_INFINITY],
  ])('throws RangeError for %s', (_, at) => {
    expect(() => uuidv7(at)).toThrow(RangeError);
  });

  it('leaves the monotonic order untouched', async () => {
    vi.resetModules();
    const mod = await import('../../src/uuid/index.js');
    vi.spyOn(Date, 'now').mockReturnValue(2_000_000_000_000);
    const first = mod.monotonicUuidv7();
    mod.uuidv7(2_500_000_000_000);
    const second = mod.monotonicUuidv7();
    expect(timestampOf(second)).toBe(2_000_000_000_000);
    expect(counterOf(second)).toBe(counterOf(first) + 1);
  });
});

describe('uuidv5', () => {
  const sha1 = (d: Uint8Array) => createHash('sha1').update(d).digest();
  const PYTHON_ORG = '886313e1-3b8a-5372-9b90-0c9aee199e5d';

  it('matches the RFC namespace vector', async () => {
    expect(await uuidv5(UuidNamespaces.dns, 'python.org')).toBe(PYTHON_ORG);
    expect(createUuidv5(sha1)(UuidNamespaces.dns, 'python.org')).toBe(PYTHON_ORG);
  });

  it('hashes a string as UTF-8 and accepts raw bytes', async () => {
    const bytes = new TextEncoder().encode('ğüş');
    expect(await uuidv5(UuidNamespaces.url, bytes)).toBe(await uuidv5(UuidNamespaces.url, 'ğüş'));
    expect(createUuidv5((d) => new Uint8Array(sha1(d)).buffer)(UuidNamespaces.oid, bytes)).toBe(
      await uuidv5(UuidNamespaces.oid, bytes),
    );
  });

  it('rejects (async) or throws (sync) TypeError for a bad namespace or a lone surrogate', async () => {
    await expect(uuidv5('nope', 'x')).rejects.toThrow(TypeError);
    await expect(uuidv5(UuidNamespaces.dns, '\uD83D')).rejects.toThrow(TypeError);
    expect(() => createUuidv5(sha1)(UuidNamespaces.x500, '\uD83D')).toThrow(TypeError);
  });

  it('throws TypeError when the injected sha1 returns fewer than 16 bytes', () => {
    expect(() => createUuidv5(() => new Uint8Array(8))(UuidNamespaces.dns, 'x')).toThrow(TypeError);
  });
});
