import type { SqlConnection } from "./db";

/**
 * When the connection to the database fails, the Hub tries once more on a new connection, but
 * only when that can't make a change happen twice:
 * - the connection failed before the query was sent (opening it, or starting a transaction), or
 * - the query only reads.
 * A change sent before its connection dropped may already be saved, so it is never sent again:
 * the member sees an error and can look before trying again. A timeout isn't retried either: it
 * has already kept someone waiting for 10 seconds.
 */

export interface ConnectionFailure {
  kind: "lost" | "failed" | "timeout";
  /** Node's or PostgreSQL's code for it, when there is one. */
  code?: string;
  /** Certainly the database's connection (pg's own message, or a PostgreSQL code). */
  database: boolean;
}

/** pg's own messages for connections that failed or dropped (these errors carry no code). */
const PG_MESSAGES = new Map<string, ConnectionFailure["kind"]>([
  ["Connection terminated unexpectedly", "lost"],
  ["Client has encountered a connection error and is not queryable", "lost"],
  ["Client was closed and is not queryable", "lost"],
  ["Connection terminated due to connection timeout", "timeout"],
  ["timeout exceeded when trying to connect", "timeout"],
]);
/** PostgreSQL's codes for a connection it couldn't open or had to close (class 08, and shutdowns). */
const POSTGRES_CODES = new Map<string, ConnectionFailure["kind"]>([
  ["08000", "lost"], ["08003", "lost"], ["08006", "lost"], ["08007", "lost"],
  ["57P01", "lost"], ["57P02", "lost"], ["57P05", "lost"],
  ["08001", "failed"], ["08004", "failed"], ["57P03", "failed"],
]);
/** Node's codes for a network connection that failed or dropped. */
const NETWORK_CODES = new Map<string, ConnectionFailure["kind"]>([
  ["ECONNRESET", "lost"], ["EPIPE", "lost"], ["ECONNABORTED", "lost"],
  ["ECONNREFUSED", "failed"], ["EHOSTUNREACH", "failed"], ["ENETUNREACH", "failed"], ["ENETDOWN", "failed"],
  ["ENOTFOUND", "failed"], ["EAI_AGAIN", "failed"],
  ["ETIMEDOUT", "timeout"],
]);

/** How the connection failed, or undefined when the error isn't about the connection (a mistake in a query, say). */
export function connectionFailure(error: unknown): ConnectionFailure | undefined {
  if (!(error instanceof Error)) return undefined;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string") {
    const postgres = POSTGRES_CODES.get(code);
    if (postgres) return { kind: postgres, code, database: true };
    const network = NETWORK_CODES.get(code);
    if (network) return { kind: network, code, database: false };
  }
  const pg = PG_MESSAGES.get(error.message);
  if (pg) return { kind: pg, database: true };
  // Node reports a connection that failed on every address it tried as one AggregateError.
  if (error instanceof AggregateError) return error.errors.map(connectionFailure).find(Boolean);
  return undefined;
}

const FAILURE_WORDS = { lost: "lost", failed: "failed", timeout: "timed out" } as const;
function connectionProblem(failure: ConnectionFailure, database = failure.database): string {
  return `${database ? "database " : ""}connection ${FAILURE_WORDS[failure.kind]}${failure.code ? ` (${failure.code})` : ""}`;
}

/**
 * A few words for the server log on what failed. Never the error's own message: the database's
 * messages can hold members' details, and other errors can hold sign-in responses.
 */
export function describeFailure(error: unknown): string {
  const failure = connectionFailure(error);
  if (failure) return connectionProblem(failure);
  if (!(error instanceof Error)) return "UnknownError";
  const { code, severity, cause } = error as { code?: unknown; severity?: unknown; cause?: { code?: unknown } };
  // PostgreSQL names every problem with a five-character code (SQLSTATE), e.g. 23505 for a duplicate.
  if (typeof severity === "string" && typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) return `database error ${code}`;
  // Where it happened: the first line of the stack trace that points into the code.
  const frame = error.stack?.split("\n").map((line) => line.trim()).find((line) => line.startsWith("at "));
  const where = frame?.replaceAll(`${process.cwd()}/`, "").slice(0, 200);
  const why = typeof cause?.code === "string" && /^[A-Z0-9_]+$/.test(cause.code) ? `(${cause.code})` : undefined;
  return [error.name || "Error", where, why].filter(Boolean).join(" ");
}

/** Statement words that change, lock or reserve something, even inside a SELECT. */
const CHANGES = /\b(insert|update|delete|merge|truncate|create|alter|drop|grant|revoke|copy|call|do|lock|into|share|nextval|setval|set_config|pg_advisory\w*|pg_notify|pg_terminate_backend|pg_cancel_backend)\b/i;

/** Whether running this statement twice can't change anything: plain reads only. */
export function isReadOnlyStatement(sql: string): boolean {
  const statement = sql.replace(/^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, "");
  return /^(?:select|with)\b/i.test(statement) && !CHANGES.test(statement);
}

/** Where a database call failed: before anything was sent (connect, begin), or once its query was sent. */
export type Step = { phase: "connect" } | { phase: "begin" } | { phase: "query"; sql: string };

/** Whether to try once more on a new connection. `attempt` counts the tries so far after the first (0, then 1). */
export function canRetry(error: unknown, step: Step, attempt: number): boolean {
  const failure = connectionFailure(error);
  if (attempt > 0 || !failure || failure.kind === "timeout") return false;
  return step.phase !== "query" || isReadOnlyStatement(step.sql);
}

/** The parts of a pg client and pool the Hub uses (so tests can stand in for them). */
export interface PooledClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  /** true throws the connection away instead of keeping it for the next request. */
  release(destroy?: boolean): void;
  on(event: "error", listener: (error: Error) => void): unknown;
  removeListener(event: "error", listener: (error: Error) => void): unknown;
}
export interface ClientPool {
  connect(): Promise<PooledClient>;
}

export interface RetryOptions {
  /** How long a connection may sit unused before the pool closes it (pg's idleTimeoutMillis). */
  idleTimeoutMs: number;
  /** The pool's size: the most idle connections there can be to replace. */
  maxConnections: number;
  now?: () => number;
  log?: (line: string) => void;
}

/** query() and transaction() on a pg pool, with the retry rules above. */
export function retryingPostgres(pool: ClientPool, options: RetryOptions) {
  const now = options.now ?? Date.now;
  const log = options.log ?? ((line: string) => console.warn(line));
  /** When each connection waiting in the pool was handed back. */
  const idleSince = new WeakMap<PooledClient, number>();

  function retrying(error: unknown, step: Step, attempt: number): boolean {
    if (!canRetry(error, step, attempt)) return false;
    log(`Trying once more on a new connection: ${connectionProblem(connectionFailure(error)!, true)}`);
    return true;
  }

  /**
   * A connection from the pool. pg closes connections left unused past the idle timeout, but on a
   * timer, and timers don't run while the server is paused between requests (as Vercel does). The
   * database may have closed such a connection meanwhile, so it's replaced instead of used. After a
   * dropped connection, `fresh` replaces every waiting one: they may have dropped too.
   */
  async function checkout(fresh: boolean) {
    for (let replaced = 0; ; replaced++) {
      const client = await pool.connect();
      const since = idleSince.get(client);
      idleSince.delete(client);
      if (since !== undefined && replaced < options.maxConnections && (fresh || now() - since > options.idleTimeoutMs)) {
        client.release(true);
        continue;
      }
      return lease(client);
    }
  }

  function lease(client: PooledClient) {
    let broken = false;
    // pg reports a dropped connection as an "error" event as well as failing the query. With nobody
    // listening, Node would stop the whole server.
    const dropped = () => {
      broken = true;
    };
    client.on("error", dropped);
    return {
      async query<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
        try {
          return (await client.query(sql, params)).rows as T[];
        } catch (error) {
          if (connectionFailure(error)) broken = true;
          throw error;
        }
      },
      discard() {
        broken = true;
      },
      release() {
        client.removeListener("error", dropped);
        if (broken) return client.release(true);
        idleSince.set(client, now());
        client.release();
      },
    };
  }

  return {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      for (let attempt = 0; ; attempt++) {
        let connection: ReturnType<typeof lease>;
        try {
          connection = await checkout(attempt > 0);
        } catch (error) {
          if (retrying(error, { phase: "connect" }, attempt)) continue;
          throw error;
        }
        try {
          const rows = await connection.query<T>(sql, params);
          connection.release();
          return rows;
        } catch (error) {
          connection.release();
          if (retrying(error, { phase: "query", sql }, attempt)) continue;
          throw error;
        }
      }
    },

    async transaction<T>(work: (connection: SqlConnection) => Promise<T>): Promise<T> {
      for (let attempt = 0; ; attempt++) {
        let connection: ReturnType<typeof lease>;
        try {
          connection = await checkout(attempt > 0);
        } catch (error) {
          if (retrying(error, { phase: "connect" }, attempt)) continue;
          throw error;
        }
        try {
          await connection.query("BEGIN");
        } catch (error) {
          connection.release();
          if (retrying(error, { phase: "begin" }, attempt)) continue;
          throw error;
        }
        // From here the work may have changed something, so it's never run again.
        try {
          const result = await work({ query: connection.query });
          await connection.query("COMMIT");
          connection.release();
          return result;
        } catch (error) {
          // Undo the work. If the connection has gone, PostgreSQL has already undone it, and the
          // error to report is still the one that stopped the work.
          await connection.query("ROLLBACK").catch(() => connection.discard());
          connection.release();
          throw error;
        }
      }
    },
  };
}
