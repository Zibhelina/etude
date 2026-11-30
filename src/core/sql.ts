/**
 * The SQLite connection the core talks to. `node:sqlite`'s DatabaseSync already has this shape;
 * `sql-wasm.ts` gives the same shape over SQLite compiled to WebAssembly, so the core runs in a browser.
 */

import type { SqlConnection, SqlDriver } from "./sql-types.ts";

export type { SqlConnection, SqlDriver, SqlRunResult, SqlStatement, SqlValue } from "./sql-types.ts";

/** `ETUDE_SQL=wasm` runs the core on the WebAssembly build; the default is node:sqlite. */
export function defaultDriver(): SqlDriver {
  // Outside Node (a browser, a worker) only the WebAssembly build exists.
  if (typeof process === "undefined" || !process.versions?.node) return "wasm";
  return process.env.ETUDE_SQL === "wasm" ? "wasm" : "node";
}

/** Opens a collection file (or ":memory:") with the given driver. */
export async function openSql(path: string, driver: SqlDriver = defaultDriver()): Promise<SqlConnection> {
  if (driver === "wasm") {
    const { openWasm } = await import("./sql-wasm.ts");
    return openWasm(path);
  }
  const { openNode } = await import("./sql-node.ts");
  return openNode(path);
}
