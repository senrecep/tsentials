import { throwIfAborted } from '../result/index.js';
import { sha256Hex } from './encoding.js';
import {
  assertNonEmpty,
  assertPositive,
  type IdempotencyRecordKey,
  type IdempotencyReservation,
  type IdempotencyStore,
  idempotencyStorageKey,
  type TokenFactory,
} from './store.js';

/** What a query returns: the rows, and for drivers that report it, the number of rows changed. */
export interface SqlQueryResult {
  readonly rows: readonly unknown[];
  readonly rowCount?: number | null | undefined;
}

/**
 * The one database call {@link SqlIdempotencyStore} needs. Every statement that changes rows has a
 * `RETURNING` clause, so `rows` is enough. A `pg` Pool or client fits as is; for `node:sqlite`:
 *
 * ```ts
 * const exec: SqlExecutor = { query: (sql, params) => ({ rows: db.prepare(sql).all(...(params as SQLInputValue[])) }) };
 * ```
 *
 * The store passes no abort signal: a running query is not cancelled when the caller aborts. Bound
 * slow queries on the database side (for example `statement_timeout` on PostgreSQL).
 */
export interface SqlExecutor {
  query(sql: string, params: readonly unknown[]): SqlQueryResult | Promise<SqlQueryResult>;
}

/** Databases {@link SqlIdempotencyStore} has statements for. */
export type SqlIdempotencyDialect = 'postgres' | 'sqlite';

/** The statements of {@link SqlIdempotencyStore} for one dialect and table. */
export interface SqlIdempotencyStatements {
  /** `CREATE TABLE` and `CREATE INDEX`, both `IF NOT EXISTS`. Run them one at a time. */
  readonly createTable: readonly string[];
  /** Params: keyHash, token, fingerprint, leaseMs. Returns a row when the key was reserved. */
  readonly reserve: string;
  /** Params: keyHash. Returns `fingerprint` and `payload` of the live record, if any. */
  readonly read: string;
  /** Params: keyHash, token, fingerprint, payload, retentionMs. Returns a row when stored. */
  readonly complete: string;
  /** Params: keyHash, token. Returns a row when the reservation was deleted. */
  readonly release: string;
  /** Params: keyHash, token, leaseMs. Returns a row when the lease was extended. */
  readonly extend: string;
  /** No params. Deletes expired records and returns one row per deleted record. */
  readonly purgeExpired: string;
}

/** Default table of {@link SqlIdempotencyStore}. */
export const DEFAULT_IDEMPOTENCY_TABLE = 'tsentials_idempotency';

// At most 48 characters, so `<table>_expires_at_idx` fits the 63-character PostgreSQL limit.
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,47}$/;

const dialects = {
  postgres: {
    now: '(extract(epoch from clock_timestamp()) * 1000)::bigint',
    param: (n: number) => `$${n}`,
    ms: (n: number) => `$${n}::bigint`,
    text: 'text',
    integer: 'bigint',
  },
  sqlite: {
    now: "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)",
    param: (n: number) => `?${n}`,
    ms: (n: number) => `?${n}`,
    text: 'TEXT',
    integer: 'INTEGER',
  },
} as const;

/**
 * The statements of {@link SqlIdempotencyStore} for a dialect and table. Time is read from the
 * database clock (`clock_timestamp()` on PostgreSQL, `julianday('now')` on SQLite), so servers
 * with skewed clocks agree on when a lease ends. The table name is quoted, so reserved words work
 * and the name is case-sensitive on PostgreSQL. Throws `TypeError` for an unknown dialect and when
 * `table` is not a plain identifier (letters, digits and `_`, at most 48 characters).
 */
export function sqlIdempotencyStatements(
  dialect: SqlIdempotencyDialect,
  table: string = DEFAULT_IDEMPOTENCY_TABLE,
): SqlIdempotencyStatements {
  // The table name is written into the SQL, so only plain identifiers are accepted.
  if (typeof table !== 'string' || !IDENTIFIER.test(table)) {
    throw new TypeError(`SqlIdempotencyStore: '${String(table)}' is not a plain table name`);
  }
  if (!Object.hasOwn(dialects, dialect)) {
    throw new TypeError(`SqlIdempotencyStore: unknown dialect '${String(dialect)}'`);
  }
  const d = dialects[dialect];
  const p = d.param;
  const t = `"${table}"`;
  const index = `"${table}_expires_at_idx"`;
  return {
    createTable: [
      `CREATE TABLE IF NOT EXISTS ${t} (
  key_hash ${d.text} NOT NULL PRIMARY KEY,
  token ${d.text} NOT NULL,
  fingerprint ${d.text} NOT NULL,
  payload ${d.text} NULL,
  expires_at ${d.integer} NOT NULL
)`,
      `CREATE INDEX IF NOT EXISTS ${index} ON ${t} (expires_at)`,
    ],
    reserve: `INSERT INTO ${t} AS r (key_hash, token, fingerprint, payload, expires_at)
VALUES (${p(1)}, ${p(2)}, ${p(3)}, NULL, ${d.now} + ${d.ms(4)})
ON CONFLICT (key_hash) DO UPDATE
  SET token = excluded.token, fingerprint = excluded.fingerprint, payload = NULL, expires_at = excluded.expires_at
  WHERE r.expires_at <= ${d.now}
RETURNING 1 AS ok`,
    read: `SELECT fingerprint, payload FROM ${t} WHERE key_hash = ${p(1)} AND expires_at > ${d.now}`,
    complete: `INSERT INTO ${t} AS r (key_hash, token, fingerprint, payload, expires_at)
VALUES (${p(1)}, ${p(2)}, ${p(3)}, ${p(4)}, ${d.now} + ${d.ms(5)})
ON CONFLICT (key_hash) DO UPDATE
  SET fingerprint = excluded.fingerprint, payload = excluded.payload, expires_at = excluded.expires_at
  WHERE r.token = ${p(2)} AND r.payload IS NULL
RETURNING 1 AS ok`,
    release: `DELETE FROM ${t} WHERE key_hash = ${p(1)} AND token = ${p(2)} AND payload IS NULL RETURNING 1 AS ok`,
    extend: `UPDATE ${t} SET expires_at = ${d.now} + ${d.ms(3)}
WHERE key_hash = ${p(1)} AND token = ${p(2)} AND payload IS NULL AND expires_at > ${d.now}
RETURNING 1 AS ok`,
    purgeExpired: `DELETE FROM ${t} WHERE expires_at <= ${d.now} RETURNING 1 AS ok`,
  };
}

/** {@link sqlIdempotencyStatements} for the default table `tsentials_idempotency`. */
export const SqlIdempotencyScripts: Readonly<
  Record<SqlIdempotencyDialect, SqlIdempotencyStatements>
> = {
  postgres: sqlIdempotencyStatements('postgres'),
  sqlite: sqlIdempotencyStatements('sqlite'),
};

/** Options of {@link SqlIdempotencyStore}. */
export interface SqlIdempotencyStoreOptions {
  /** Default: `'postgres'`. */
  readonly dialect?: SqlIdempotencyDialect | undefined;
  /**
   * Default: `tsentials_idempotency`. A plain identifier of at most 48 characters, quoted in the
   * SQL (case-sensitive on PostgreSQL); set the schema through the connection.
   */
  readonly table?: string | undefined;
  /** Default: `crypto.randomUUID()`. */
  readonly tokenFactory?: TokenFactory | undefined;
}

/**
 * Shared store on a SQL database (PostgreSQL or SQLite). One row per record, keyed by the hex
 * SHA-256 of {@link idempotencyStorageKey}: a fixed 64-character key, so namespace, scope and key
 * compare byte for byte under any collation. Create the table with
 * `SqlIdempotencyScripts[dialect].createTable`.
 *
 * - `reserve` is one `INSERT ... ON CONFLICT DO UPDATE ... WHERE expired`, so parallel reserves have
 *   one winner; a conflict is classified by reading the live row.
 * - Every lease and retention check uses the database clock.
 * - Each statement autocommits, unless the executor is a client inside your transaction: then the
 *   record commits or rolls back with the business work.
 * - Expired rows are ignored and replaced; `purgeExpired()` deletes them to reclaim space.
 */
export class SqlIdempotencyStore implements IdempotencyStore {
  readonly #exec: SqlExecutor;
  readonly #sql: SqlIdempotencyStatements;
  readonly #tokenFactory: TokenFactory;

  /** Throws `TypeError` for an unknown dialect or a table name that is not a plain identifier. */
  constructor(exec: SqlExecutor, options: SqlIdempotencyStoreOptions = {}) {
    this.#exec = exec;
    this.#sql = sqlIdempotencyStatements(options.dialect ?? 'postgres', options.table);
    this.#tokenFactory = options.tokenFactory ?? (() => globalThis.crypto.randomUUID());
  }

  async reserve(
    key: IdempotencyRecordKey,
    fingerprint: string,
    leaseMs: number,
    signal?: AbortSignal,
  ): Promise<IdempotencyReservation> {
    assertNonEmpty('fingerprint', fingerprint);
    assertPositive('leaseMs', leaseMs);
    const hash = await keyHash(key);
    const token = this.#tokenFactory();
    for (let attempt = 0; attempt < 3; attempt++) {
      throwIfAborted(signal);
      const inserted = await this.#exec.query(this.#sql.reserve, [
        hash,
        token,
        fingerprint,
        Math.ceil(leaseMs),
      ]);
      if (inserted.rows.length > 0) return { status: 'reserved', token };
      const live = await this.#exec.query(this.#sql.read, [hash]);
      const row = live.rows[0] as { fingerprint?: unknown; payload?: unknown } | undefined;
      // The record expired or was released between the two statements: try again.
      if (row === undefined) continue;
      if (row.fingerprint !== fingerprint) return { status: 'mismatch' };
      return typeof row.payload === 'string'
        ? { status: 'completed', payload: row.payload }
        : { status: 'inFlight' };
    }
    throw new Error('SqlIdempotencyStore: could not reserve the key, the record kept changing');
  }

  async complete(
    key: IdempotencyRecordKey,
    token: string,
    fingerprint: string,
    payload: string,
    retentionMs: number,
  ): Promise<boolean> {
    assertNonEmpty('token', token);
    assertNonEmpty('fingerprint', fingerprint);
    assertPositive('retentionMs', retentionMs);
    const result = await this.#exec.query(this.#sql.complete, [
      await keyHash(key),
      token,
      fingerprint,
      payload,
      Math.ceil(retentionMs),
    ]);
    return result.rows.length > 0;
  }

  async release(key: IdempotencyRecordKey, token: string): Promise<boolean> {
    assertNonEmpty('token', token);
    const result = await this.#exec.query(this.#sql.release, [await keyHash(key), token]);
    return result.rows.length > 0;
  }

  async extend(
    key: IdempotencyRecordKey,
    token: string,
    leaseMs: number,
    signal?: AbortSignal,
  ): Promise<boolean> {
    throwIfAborted(signal);
    assertNonEmpty('token', token);
    assertPositive('leaseMs', leaseMs);
    const result = await this.#exec.query(this.#sql.extend, [
      await keyHash(key),
      token,
      Math.ceil(leaseMs),
    ]);
    return result.rows.length > 0;
  }

  /**
   * Deletes every expired record (by the database clock) and returns how many were deleted. Run
   * it on a schedule; the store works without it.
   */
  async purgeExpired(signal?: AbortSignal): Promise<number> {
    throwIfAborted(signal);
    // shortcut: RETURNING sends one row per deleted record; batch the delete if a run removes millions.
    const result = await this.#exec.query(this.#sql.purgeExpired, []);
    return result.rowCount ?? result.rows.length;
  }
}

function keyHash(key: IdempotencyRecordKey): Promise<string> {
  return sha256Hex(idempotencyStorageKey(key));
}
