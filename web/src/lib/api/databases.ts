import type { DatabaseDoc } from "../../../../src/core/database.ts";
import type { queryDatabase } from "../../../../src/core/database-query.ts";
import type { StepExecutionResult } from "../../../../src/core/database-structure.ts";
import type { NoteSummary, Note } from "./types/notes";
import { call, qs, apiFailure } from "./client";
import { etudeFetch, withApiToken } from "../transport";
import { safeJsonParse } from "../http";

export const databasesApi = {
  databases: () => call<NoteSummary[]>("GET", "/api/notes?kind=database"),
  databaseQuery: (id: string, query: Parameters<typeof queryDatabase>[1] = {}) => call<ReturnType<typeof queryDatabase>>("POST", `/api/notes/${encodeURIComponent(id)}/database/query`, query),
  databaseChange: (id: string, part: "rows" | "properties" | "views" | "templates" | "automations", action: "POST" | "PATCH" | "DELETE", data?: unknown, key?: string) =>
    call<Note>(action, `/api/notes/${encodeURIComponent(id)}/database/${part}${key ? "/" + encodeURIComponent(key) : ""}`, data),
  databaseImport: (id: string, csv: string) => call<Note>("POST", `/api/notes/${encodeURIComponent(id)}/database/import-csv`, { csv }),
  importDatabaseJson: (id: string, data: DatabaseDoc | string, mode: "replace" | "merge" = "replace") =>
    call<Note>("POST", `/api/notes/${encodeURIComponent(id)}/database/import-json`, { database: data, mode }),
  exportDatabase: async (id: string, format: "csv" | "json" | "md" = "csv", viewId?: string): Promise<string> => {
    const res = await etudeFetch(`/api/notes/${encodeURIComponent(id)}/database/export${qs({ format, view: viewId })}`);
    const text = await res.text();
    if (!res.ok) {
      throw apiFailure(res, safeJsonParse(text));
    }
    return text;
  },
  databaseExportUrl: (id: string, format: "csv" | "json" | "md" = "csv", viewId?: string) =>
    withApiToken(`/api/notes/${encodeURIComponent(id)}/database/export${qs({ format, view: viewId })}`),
  runDatabaseButton: (id: string, rowId: string | null, propId: string, confirmed = false, actor?: string) =>
    call<{ note: Note; result: StepExecutionResult }>(
      "POST",
      `/api/notes/${encodeURIComponent(id)}/database/buttons/${encodeURIComponent(propId)}/run`,
      { rowId, confirmed, ...(actor ? { actor } : {}) },
    ),
};
