/**
 * Shared SQLite connection types kept in a leaf module so `sql.ts`, `sql-node.ts`,
 * and `sql-wasm.ts` do not form a circular dependency.
 */

export type SqlValue = null | number | bigint | string | Uint8Array;

export interface SqlRunResult {
  changes: number | bigint;
  lastInsertRowid: number | bigint;
}

export interface SqlStatement {
  all(...params: SqlValue[]): unknown[];
  get(...params: SqlValue[]): unknown;
  run(...params: SqlValue[]): SqlRunResult;
}

export interface SqlConnection {
  exec(sql: string): void;
  prepare(sql: string): SqlStatement;
  function(name: string, options: { deterministic?: boolean }, fn: (...args: SqlValue[]) => SqlValue): void;
  close(): void;
  /** WebAssembly only: the database as an SQLite file image (it has no file of its own). */
  serialize?(): Uint8Array;
  /** WebAssembly only: attach an SQLite file image under `schema`. */
  attachImage?(schema: string, bytes: Uint8Array): void;
  /** WebAssembly under Node only: how many times another writer's file was loaded in, which SQLite's own counters don't see. */
  readonly reloads?: number;
  /** True while a transaction is open on this connection (matches node:sqlite DatabaseSync.isTransaction). */
  readonly isTransaction?: boolean;
}

export type SqlDriver = "node" | "wasm";
