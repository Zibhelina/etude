export type FlagType = "string" | "boolean" | "number" | "json";

export interface FlagDescriptor {
  name: string;
  type: FlagType;
  description: string;
  short?: string;
  /** Other long names accepted for this flag (old spellings). */
  alias?: string[];
  multiple?: boolean;
  default?: unknown;
  /** Allowed values, for help and validation. */
  values?: string[];
  placeholder?: string;
}

export interface ArgDescriptor {
  name: string;
  description: string;
  required?: boolean;
  /** Takes every remaining positional. */
  variadic?: boolean;
}

export interface CommandDescriptor {
  /** "group verb", or a single word for top-level commands. */
  name: string;
  summary: string;
  description?: string;
  args?: ArgDescriptor[];
  flags?: FlagDescriptor[];
  examples?: string[];
  /** Changes the database or files. */
  writes?: boolean;
  /** Accepts --dry-run. `true`: the runner wraps the command in a transaction it rolls back. `"self"`: the command handles it. */
  dryRun?: boolean | "self";
  /** Refuses to run without --yes. */
  confirm?: boolean;
  /** Old spelling kept working; listed in the catalog, hidden from help. */
  legacy?: boolean;
  aliasOf?: string;
  /** What stdout carries on success. */
  output?: string;
  /** Doesn't open the database. */
  noDb?: boolean;
  /** Also accepts `--<name> value` / `--<name>-file path` for names not declared (item fields). */
  dynamicFlags?: boolean;
}
