import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool, types as pgTypes, type CustomTypesConfig } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { ApiError } from "./errors";
import { describeFailure, retryingPostgres } from "./db-retry";
import { isDemo } from "./config";
import { SCHEMA_SQL } from "./schema";

export interface SqlConnection {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<T[]>;
}
export interface Database extends SqlConnection {
  transaction<T>(work: (connection: SqlConnection) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  dialect: "postgres" | "pglite";
}

export const postgresTypes: CustomTypesConfig = {
  getTypeParser(oid, format) {
    // SQL DATE is a calendar date, not local midnight. Preserve Monday weeks in
    // every host timezone while retaining pg's normal TIMESTAMPTZ parsing.
    if (oid === pgTypes.builtins.DATE && format !== "binary") {
      return (value: string) => value;
    }
    return pgTypes.getTypeParser(oid, format);
  },
};

/**
 * pg treats sslmode=require (Neon's default), prefer and verify-ca as verify-full, and logs a
 * security warning every time the server starts until the URL says so. Writing verify-full out
 * keeps today's checks and stops the warning. A URL that opts into libpq's meaning is left alone.
 */
export function explicitSslMode(url: string): string {
  if (/[?&]uselibpqcompat=true(?:&|$)/i.test(url)) return url;
  return url.replace(/([?&]sslmode=)(?:require|prefer|verify-ca)(?=&|$)/i, "$1verify-full");
}

/**
 * Up to 5 connections. One left unused for 10 seconds is closed (pg's default, written out here),
 * and every connection is renewed after 5 minutes, so none lives on to be cut off by the database
 * or the network. Opening one gives up after 10 seconds.
 */
const MAX_CONNECTIONS = 5;
const IDLE_TIMEOUT_MS = 10_000;
const MAX_LIFETIME_SECONDS = 5 * 60;

export async function openDatabase(
  options: { url?: string; localPath?: string } = {},
): Promise<Database> {
  if (options.url) {
    const pool = new Pool({
      connectionString: explicitSslMode(options.url),
      max: MAX_CONNECTIONS,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: IDLE_TIMEOUT_MS,
      maxLifetimeSeconds: MAX_LIFETIME_SECONDS,
      types: postgresTypes,
    });
    // A connection waiting in the pool can drop at any time (the database restarting, the network).
    // pg then reports an "error" on the pool, and with nobody listening Node stops the whole server.
    // The pool has already thrown that connection away; the next request opens a new one.
    pool.on("error", (error) => console.warn(`Idle connection closed: ${describeFailure(error)}`));
    // Tries once more on a new connection when that can't run a change twice (see db-retry.ts).
    const { query, transaction } = retryingPostgres(pool, { idleTimeoutMs: IDLE_TIMEOUT_MS, maxConnections: MAX_CONNECTIONS });
    return {
      dialect: "postgres",
      query,
      transaction,
      async close() {
        await pool.end();
      },
    };
  }
  if (process.env.NODE_ENV === "production")
    throw new ApiError(
      503,
      "A PostgreSQL database is required in production.",
      "DATABASE_NOT_CONFIGURED",
    );
  const path = options.localPath;
  if (path && path !== "memory://") await mkdir(path, { recursive: true });
  const pg = new PGlite(path ?? "memory://");
  await pg.waitReady;
  return {
    dialect: "pglite",
    async query<T extends Record<string, unknown>>(
      sql: string,
      params: unknown[] = [],
    ) {
      return (await pg.query<T>(sql, params)).rows;
    },
    async transaction<T>(work: (connection: SqlConnection) => Promise<T>) {
      return pg.transaction(async (tx) =>
        work({
          async query<U extends Record<string, unknown>>(
            sql: string,
            params: unknown[] = [],
          ) {
            return (await tx.query<U>(sql, params)).rows;
          },
        }),
      );
    },
    async close() {
      await pg.close();
    },
  };
}

// Changes whenever SCHEMA_SQL changes, so a deploy with new schema still migrates.
export const SCHEMA_VERSION = createHash("sha256").update(SCHEMA_SQL).digest("hex").slice(0, 16);

async function schemaIsCurrent(database: Database): Promise<boolean> {
  try {
    const rows = await database.query(
      "SELECT version FROM app_schema_version WHERE id = 1",
    );
    return rows[0]?.version === SCHEMA_VERSION;
  } catch {
    // The version table does not exist yet on older databases.
    return false;
  }
}

export async function initializeSchema(database: Database): Promise<void> {
  // Cold starts used to replay every schema statement one round trip at a
  // time. One cheap version check skips that when nothing has changed.
  if (await schemaIsCurrent(database)) return;
  // Both drivers support this SQL; PostgreSQL locks keep concurrent cold starts safe.
  await database.transaction(async (tx) => {
    if (database.dialect === "postgres")
      await tx.query("SELECT pg_advisory_xact_lock(74190318)");
    for (const statement of SCHEMA_SQL.split(";")
      .map((value) => value.trim())
      .filter(Boolean))
      await tx.query(statement);
    await tx.query(
      "CREATE TABLE IF NOT EXISTS app_schema_version (id INTEGER PRIMARY KEY, version TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())",
    );
    await tx.query(
      "INSERT INTO app_schema_version (id, version, updated_at) VALUES (1, $1, NOW()) ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, updated_at = NOW()",
      [SCHEMA_VERSION],
    );
  });
}

declare global {
  var turmoilDatabase: Promise<Database> | undefined;
}

export async function database(): Promise<Database> {
  if (!globalThis.turmoilDatabase) {
    globalThis.turmoilDatabase = (async () => {
      const demo = isDemo();
      if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL)
        throw new ApiError(
          503,
          "A PostgreSQL database is required in production.",
          "DATABASE_NOT_CONFIGURED",
        );
      // A production build must never trace a dynamic development data directory.
      const db =
        process.env.NODE_ENV === "production"
          ? await openDatabase({ url: process.env.DATABASE_URL })
          : await openDatabase({
              url: demo ? undefined : process.env.DATABASE_URL,
              localPath: resolve(
                /* turbopackIgnore: true */ process.env.LOCAL_DATABASE_PATH ||
                  `.data/${demo ? "turmoil-demo" : "turmoil"}`,
              ),
            });
      await initializeSchema(db);
      return db;
    })().catch((error) => {
      globalThis.turmoilDatabase = undefined;
      throw error;
    });
  }
  return globalThis.turmoilDatabase;
}

export async function lockAdministration(
  tx: SqlConnection,
  dialect: Database["dialect"],
): Promise<void> {
  if (dialect === "postgres")
    await tx.query("SELECT pg_advisory_xact_lock(74190319)");
  // PGlite executes transactions serially in the one shared local instance.
}
