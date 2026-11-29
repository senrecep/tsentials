import { uuidFromBase64Url, uuidToBase64Url } from '../../src/uuid/index.js';

const UUID = '0198c5a1-2f3b-7c4d-8e5f-6a7b8c9d0e1f';

const bytesOf = (text: string) => Array.from(Buffer.from(text, 'base64url'));
const hexBytes = (hex: string) => Array.from(Buffer.from(hex, 'hex'));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('uuidToBase64Url / uuidFromBase64Url', () => {
  it('writes the bytes in hex order for rfc', () => {
    const text = uuidToBase64Url(UUID, { byteOrder: 'rfc' });
    expect(text).toBe('AZjFoS87fE2OX2p7jJ0OHw');
    expect(bytesOf(text)).toEqual(hexBytes('0198c5a12f3b7c4d8e5f6a7b8c9d0e1f'));
  });

  it('reverses bytes 0-3, 4-5 and 6-7 for guid, the default', () => {
    const text = uuidToBase64Url(UUID);
    expect(text).toBe('ocWYATsvTXyOX2p7jJ0OHw');
    expect(uuidToBase64Url(UUID, { byteOrder: 'guid' })).toBe(text);
    // 0198c5a1 → a1c59801, 2f3b → 3b2f, 7c4d → 4d7c, the last 8 bytes unchanged.
    expect(bytesOf(text)).toEqual([
      0xa1, 0xc5, 0x98, 0x01, 0x3b, 0x2f, 0x4d, 0x7c, 0x8e, 0x5f, 0x6a, 0x7b, 0x8c, 0x9d, 0x0e,
      0x1f,
    ]);
  });

  it.each(['guid', 'rfc'] as const)('round-trips in %s order', (byteOrder) => {
    const text = uuidToBase64Url(UUID, { byteOrder });
    expect(text).toHaveLength(22);
    expect(uuidFromBase64Url(text, { byteOrder })).toEqual({ ok: true, value: UUID });
  });

  it('accepts upper case and returns lower case', () => {
    const text = uuidToBase64Url(UUID.toUpperCase());
    expect(uuidFromBase64Url(text)).toEqual({ ok: true, value: UUID });
  });

  it('reads the other order as a different uuid', () => {
    const r = uuidFromBase64Url(uuidToBase64Url(UUID, { byteOrder: 'rfc' }));
    expect(r).toEqual({ ok: true, value: 'a1c59801-3b2f-4d7c-8e5f-6a7b8c9d0e1f' });
  });

  it('ignores the 4 unused low bits of the last character', () => {
    // 'w' is 110000 and 'z' is 110011: only the top 2 bits are data.
    expect(uuidFromBase64Url('AZjFoS87fE2OX2p7jJ0OHz', { byteOrder: 'rfc' })).toEqual({
      ok: true,
      value: UUID,
    });
  });

  it.each([
    ['too short', 'AZjFoS87fE2OX2p7jJ0OH'],
    ['too long', 'AZjFoS87fE2OX2p7jJ0OHww'],
    ['padded', 'AZjFoS87fE2OX2p7jJ0OHw=='],
    ['standard base64 characters', 'AZjFoS87fE2OX2p7jJ0O+/'],
    ['empty', ''],
    ['not a string', 42 as unknown as string],
  ])('fails with Uuid.InvalidBase64Url when %s', (_, text) => {
    const r = uuidFromBase64Url(text);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors).toHaveLength(1);
      expect(r.errors[0]?.code).toBe('Uuid.InvalidBase64Url');
      expect(r.errors[0]?.type).toBe('Validation');
    }
  });

  it.each([
    ['no hyphens', '0198c5a12f3b7c4d8e5f6a7b8c9d0e1f'],
    ['braces', `{${UUID}}`],
    ['a non-hex digit', '0198c5a1-2f3b-7c4d-8e5f-6a7b8c9d0e1g'],
    ['an empty string', ''],
    ['not a string', 42 as unknown as string],
  ])('uuidToBase64Url throws TypeError for %s', (_, uuid) => {
    expect(() => uuidToBase64Url(uuid)).toThrow(TypeError);
  });
});

// SQL Server compares uniqueidentifier storage bytes (the GUID byte layout) in the order
// 10-15, 8-9, 6-7, 4-5, 0-3. Storage bytes 0-3, 4-5 and 6-7 are the hex bytes reversed, so in
// hex byte positions the order is 10-15, 8, 9, 7, 6, 5, 4, 3, 2, 1, 0.
const SQL_SERVER_ORDER = [10, 11, 12, 13, 14, 15, 8, 9, 7, 6, 5, 4, 3, 2, 1, 0];
const sqlServerCompare = (a: string, b: string): number => {
  const x = hexBytes(a.replace(/-/g, ''));
  const y = hexBytes(b.replace(/-/g, ''));
  for (const i of SQL_SERVER_ORDER) {
    const d = (x[i] as number) - (y[i] as number);
    if (d !== 0) return d;
  }
  return 0;
};
const msOf = (id: string) => Number.parseInt(id.replace(/-/g, '').slice(20), 16);
const counterOf = (id: string) => {
  const hex = id.replace(/-/g, '');
  return (
    ((Number.parseInt(hex.slice(16, 18), 16) & 0x3f) << 12) |
    (Number.parseInt(hex.slice(18, 20), 16) << 4) |
    Number.parseInt(hex.slice(14, 15), 16)
  );
};

async function freshSqlServerUuid() {
  vi.resetModules();
  return (await import('../../src/uuid/index.js')).sqlServerUuid;
}

describe('sqlServerUuid', () => {
  it('sets the version 8 and RFC variant bits', async () => {
    const sqlServerUuid = await freshSqlServerUuid();
    const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    for (let i = 0; i < 100; i++) expect(sqlServerUuid()).toMatch(pattern);
  });

  it('puts the millisecond timestamp in the last 6 bytes', async () => {
    const sqlServerUuid = await freshSqlServerUuid();
    vi.spyOn(Date, 'now').mockReturnValue(0xfedcba987654);
    const id = sqlServerUuid();
    expect(id.slice(24)).toBe('fedcba987654');
    expect(counterOf(id)).toBe(0);
  });

  it('keeps generation order in SQL Server order, within and across milliseconds', async () => {
    const sqlServerUuid = await freshSqlServerUuid();
    const now = vi.spyOn(Date, 'now');
    const ids: string[] = [];
    for (let ms = 0; ms < 5; ms++) {
      now.mockReturnValue(1_700_000_000_000 + ms * 7);
      for (let i = 0; i < 2_000; i++) ids.push(sqlServerUuid());
    }
    const shuffled = [...ids].sort(() => Math.random() - 0.5);
    expect(shuffled.sort(sqlServerCompare)).toEqual(ids);
    expect(counterOf(ids[1_999] as string)).toBe(1_999);
    expect(counterOf(ids[2_000] as string)).toBe(0);
  });

  it('does not keep generation order in string order', async () => {
    const sqlServerUuid = await freshSqlServerUuid();
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const ids = Array.from({ length: 200 }, () => sqlServerUuid());
    expect([...ids].sort()).not.toEqual(ids);
  });

  it('stays ordered when the clock goes back and carries overflow into the timestamp', async () => {
    const sqlServerUuid = await freshSqlServerUuid();
    const now = vi.spyOn(Date, 'now').mockReturnValue(2_000_000_000_000);
    let previous = sqlServerUuid();
    now.mockReturnValue(1_999_999_999_000);
    for (let i = 0; i < 0x3ffff; i++) {
      const id = sqlServerUuid();
      if (sqlServerCompare(previous, id) >= 0) throw new Error(`out of order at ${i}`);
      previous = id;
    }
    expect(msOf(previous)).toBe(2_000_000_000_000);
    expect(counterOf(previous)).toBe(0x3ffff);
    const next = sqlServerUuid();
    expect(sqlServerCompare(previous, next)).toBeLessThan(0);
    expect(msOf(next)).toBe(2_000_000_000_001);
    expect(counterOf(next)).toBe(0);
  });

  it('has its own counter, separate from monotonicUuidv7', async () => {
    vi.resetModules();
    const mod = await import('../../src/uuid/index.js');
    vi.spyOn(Date, 'now').mockReturnValue(2_200_000_000_000);
    mod.monotonicUuidv7();
    mod.monotonicUuidv7();
    expect(counterOf(mod.sqlServerUuid())).toBe(0);
  });
});
