import type { NewOutboxMessage, OutboxClaimRequest } from '../outbox/types.js';

/** The SQL dialects with `UPDATE ... RETURNING` (or `OUTPUT`) that the outbox SQL supports. */
export type OutboxSqlDialect = 'postgres' | 'sqlServer' | 'sqlite';

/** Column names of the outbox table. Each defaults to the snake_case name shown. */
export interface OutboxSqlColumns {
  /** `id` */
  readonly id: string;
  /** `type` */
  readonly type: string;
  /** `content` */
  readonly content: string;
  /** `occurred_at` */
  readonly occurredAt: string;
  /** `next_attempt_at` */
  readonly nextAttemptAt: string;
  /** `attempts` */
  readonly attempts: string;
  /** `claim_token` */
  readonly claimToken: string;
  /** `lease_until` */
  readonly leaseUntil: string;
  /** `processed_at` */
  readonly processedAt: string;
  /** `dead_lettered_at` */
  readonly deadLetteredAt: string;
  /** `error` */
  readonly error: string;
}

/** Table and column names. Each name is letters, digits and underscores; the table may be `schema.table`. */
export interface OutboxSqlOptions {
  /** Default: `outbox_messages`. */
  readonly table?: string | undefined;
  readonly columns?: Partial<OutboxSqlColumns> | undefined;
}

/**
 * A statement and its parameter values, in placeholder order. Placeholders are `$1, $2, ...`
 * (postgres), `@p1, @p2, ...` (sqlServer) or `?` (sqlite). Dates are `Date` objects, except in
 * sqlite, where they are ISO 8601 text.
 */
export interface SqlQuery {
  readonly sql: string;
  readonly values: unknown[];
}

const DEFAULT_COLUMNS: OutboxSqlColumns = {
  id: 'id',
  type: 'type',
  content: 'content',
  occurredAt: 'occurred_at',
  nextAttemptAt: 'next_attempt_at',
  attempts: 'attempts',
  claimToken: 'claim_token',
  leaseUntil: 'lease_until',
  processedAt: 'processed_at',
  deadLetteredAt: 'dead_lettered_at',
  error: 'error',
};

/** The columns a claim returns, aliased to these keys. */
const CLAIM_KEYS = [
  'id',
  'type',
  'content',
  'occurredAt',
  'nextAttemptAt',
  'attempts',
  'claimToken',
  'leaseUntil',
  'error',
] as const;

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DIALECTS: readonly string[] = ['postgres', 'sqlServer', 'sqlite'];

function identifier(name: string, what: string): string {
  if (!IDENTIFIER.test(name)) {
    throw new TypeError(
      `Invalid outbox ${what} '${name}': use letters, digits and underscores, not starting with a digit.`,
    );
  }
  return name;
}

type Placeholder = (value: unknown) => string;

/** The outbox statements of one dialect and table. */
export interface OutboxStatements {
  claim(request: OutboxClaimRequest): SqlQuery;
  insert(messages: readonly NewOutboxMessage[]): SqlQuery;
  /** Sets the given columns and clears the claim, when `token` holds `id`. Returns the id. */
  finish(
    id: string,
    token: string,
    set: readonly (readonly [keyof OutboxSqlColumns, unknown])[],
  ): SqlQuery;
  release(ids: readonly string[], token: string): SqlQuery;
}

export function outboxStatements(
  dialect: OutboxSqlDialect,
  options: OutboxSqlOptions = {},
): OutboxStatements {
  if (!DIALECTS.includes(dialect)) {
    throw new TypeError(
      `Unknown outbox SQL dialect '${String(dialect)}': use 'postgres', 'sqlServer' or 'sqlite'.`,
    );
  }
  const sqlServer = dialect === 'sqlServer';
  const quote = (name: string) => (sqlServer ? `[${name}]` : `"${name}"`);
  const parts = (options.table ?? 'outbox_messages').split('.');
  if (parts.length > 2) throw new TypeError(`Invalid outbox table name '${options.table}'.`);
  const table = parts.map((part) => quote(identifier(part, 'table name'))).join('.');
  const c = {} as Record<keyof OutboxSqlColumns, string>;
  for (const key of Object.keys(DEFAULT_COLUMNS) as (keyof OutboxSqlColumns)[]) {
    c[key] = quote(identifier(options.columns?.[key] ?? DEFAULT_COLUMNS[key], 'column name'));
  }
  // Quoted names are case-sensitive in postgres only.
  const fold = (name: string) => (dialect === 'postgres' ? name : name.toLowerCase());
  const seen = new Set<string>();
  for (const name of Object.values(c)) {
    if (seen.has(fold(name))) throw new TypeError(`Two outbox fields map to the column ${name}.`);
    seen.add(fold(name));
  }

  const encode = (value: unknown) =>
    dialect === 'sqlite' && value instanceof Date ? value.toISOString() : value;
  const statement = (build: (p: Placeholder) => string): SqlQuery => {
    const values: unknown[] = [];
    const p: Placeholder = (value) => {
      values.push(encode(value));
      if (dialect === 'postgres') return `$${values.length}`;
      return sqlServer ? `@p${values.length}` : '?';
    };
    return { sql: build(p), values };
  };
  // sqlServer returns rows with OUTPUT before WHERE; the others with RETURNING at the end.
  const output = (keys: readonly (keyof OutboxSqlColumns)[]) => {
    const list = keys
      .map((k) => `${sqlServer ? 'inserted.' : ''}${c[k]} AS ${quote(k)}`)
      .join(', ');
    return sqlServer
      ? { before: ` OUTPUT ${list}`, after: '' }
      : { before: '', after: ` RETURNING ${list}` };
  };
  const claimed = output(CLAIM_KEYS);
  const idOnly = output(['id']);

  return {
    // Placeholders are taken in text order, because sqlite `?` values are positional.
    claim: (r) =>
      statement((p) => {
        const set = () =>
          `${c.claimToken} = ${p(r.token)}, ${c.leaseUntil} = ${p(r.leaseUntil)}, ${c.attempts} = ${c.attempts} + 1`;
        const where = () =>
          `${c.processedAt} IS NULL AND ${c.deadLetteredAt} IS NULL AND ${c.nextAttemptAt} <= ${p(r.now)}` +
          ` AND (${c.leaseUntil} IS NULL OR ${c.leaseUntil} <= ${p(r.now)}) ORDER BY ${c.occurredAt}, ${c.id}`;
        if (sqlServer) {
          const due = `SELECT TOP (${p(r.batchSize)}) * FROM ${table} WITH (ROWLOCK, UPDLOCK, READPAST) WHERE ${where()}`;
          return `WITH due AS (${due}) UPDATE due SET ${set()}${claimed.before}`;
        }
        const head = `UPDATE ${table} SET ${set()}`;
        const lock = dialect === 'postgres' ? ' FOR UPDATE SKIP LOCKED' : '';
        const ids = `SELECT ${c.id} FROM ${table} WHERE ${where()} LIMIT ${p(r.batchSize)}${lock}`;
        return `${head} WHERE ${c.id} IN (${ids})${claimed.after}`;
      }),
    insert: (messages) =>
      statement(
        (p) =>
          `INSERT INTO ${table} (${c.id}, ${c.type}, ${c.content}, ${c.occurredAt}, ${c.nextAttemptAt}, ${c.attempts}) VALUES ` +
          messages
            .map(
              (m) =>
                `(${p(m.id)}, ${p(m.type)}, ${p(m.content)}, ${p(m.occurredAt)}, ${p(m.nextAttemptAt)}, 0)`,
            )
            .join(', '),
      ),
    finish: (id, token, set) =>
      statement((p) => {
        const assignments = set.map(([key, value]) => `${c[key]} = ${p(value)}`).join(', ');
        return (
          `UPDATE ${table} SET ${assignments}, ${c.claimToken} = NULL, ${c.leaseUntil} = NULL${idOnly.before} ` +
          `WHERE ${c.id} = ${p(id)} AND ${c.claimToken} = ${p(token)}${idOnly.after}`
        );
      }),
    release: (ids, token) =>
      statement(
        (p) =>
          `UPDATE ${table} SET ${c.claimToken} = NULL, ${c.leaseUntil} = NULL, ${c.attempts} = ${c.attempts} - 1${idOnly.before} ` +
          `WHERE ${c.claimToken} = ${p(token)} AND ${c.id} IN (${ids.map(p).join(', ')})${idOnly.after}`,
      ),
  };
}

/**
 * Builds the claim statement of an outbox store: one `UPDATE` that takes up to `batchSize`
 * messages that are not processed, not dead-lettered, due and not under an unexpired lease,
 * oldest first (`occurredAt`, then `id`). It sets the token and the lease, adds 1 to
 * `attempts` and returns the claimed rows with the columns aliased to the {@link OutboxMessage}
 * field names. The rows come back in no particular order: sort them by `occurredAt`, then `id`.
 *
 * - postgres: `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED) RETURNING ...`
 * - sqlServer: an updatable CTE with `UPDLOCK, READPAST` and `OUTPUT inserted.*`
 * - sqlite: `UPDATE ... RETURNING ...` (sqlite 3.35 or later)
 *
 * Throws `TypeError` for an unknown dialect, a table or column name that is not an identifier,
 * or two fields mapped to the same column.
 */
export function outboxClaimSql(
  dialect: OutboxSqlDialect,
  request: OutboxClaimRequest,
  options?: OutboxSqlOptions,
): SqlQuery {
  return outboxStatements(dialect, options).claim(request);
}
