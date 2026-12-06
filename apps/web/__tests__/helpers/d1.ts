// Test fixture that gives each test a fresh, migrated D1 database.
//
// TestD1 is a structural subset of the D1 binding because the project does
// not install @cloudflare/workers-types, so no global D1Database type exists.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { getPlatformProxy } from 'wrangler';

/** The subset of a D1 prepared statement that the tests use. */
export type TestD1Statement = {
  bind(...values: readonly unknown[]): TestD1Statement
  run(): Promise<unknown>
  first<Row>(): Promise<Row | null>
}

/** The subset of the D1 binding that the tests use. */
export type TestD1 = {
  prepare(query: string): TestD1Statement
  batch(statements: readonly TestD1Statement[]): Promise<unknown>
}

/** An in-memory D1 database with every migration under drizzle/migrations applied. */
export type MigratedTestD1 = {
  readonly d1: TestD1
  readonly dispose: () => Promise<void>
}

const MIGRATIONS_DIR = path.resolve(__dirname, '../../drizzle/migrations');

// drizzle-kit separates the statements of one migration with this marker.
const STATEMENT_BREAKPOINT = '--> statement-breakpoint';

async function listMigrationFiles(): Promise<readonly string[]> {
  const entries = await readdir(MIGRATIONS_DIR);
  return entries.filter((entry) => entry.endsWith('.sql')).sort();
}

async function readStatements(fileName: string): Promise<readonly string[]> {
  const sql = await readFile(path.join(MIGRATIONS_DIR, fileName), 'utf8');
  return sql
    .split(STATEMENT_BREAKPOINT)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

/**
 * Starts the `DB` binding from wrangler.jsonc on local workerd and applies
 * the migrations in file-name order, the same order wrangler uses.
 *
 * Nothing touches the network or the disk: persistence is off, remote
 * bindings are off, and no .env or .dev.vars file is loaded.
 */
export async function createMigratedTestD1(): Promise<MigratedTestD1> {
  const proxy = await getPlatformProxy<{ readonly DB: TestD1 }>({
    configPath: path.resolve(__dirname, '../../wrangler.jsonc'),
    persist: false,
    remoteBindings: false,
    envFiles: [],
  });
  const d1 = proxy.env.DB;
  try {
    for (const fileName of await listMigrationFiles()) {
      const statements = await readStatements(fileName);
      await d1.batch(statements.map((statement) => d1.prepare(statement)));
    }
  } catch (cause) {
    // The caller never receives dispose() on failure, so stop workerd here.
    await proxy.dispose();
    throw cause;
  }
  return { d1, dispose: () => proxy.dispose() };
}
