import type { NoteSummary, SyncedFolder, FolderLink, LocalFolder, FolderStamps } from "./types/notes";
import { call, qs } from "./client";

export const foldersApi = {
  // Folders on this computer, open in the Notebook (the desktop app and `etude serve`).
  folders: (opts?: { signal?: AbortSignal }) => call<{ available: boolean; folders: LocalFolder[] }>("GET", "/api/folders", undefined, undefined, opts?.signal),
  openFolder: (path: string, opts: { name?: string; trash?: string; hidden?: boolean } = {}) => call<LocalFolder>("POST", "/api/folders", { path, ...opts }),
  editFolder: (id: string, patch: { name?: string; trash?: string; hidden?: boolean }) => call<LocalFolder>("PATCH", `/api/folders/${encodeURIComponent(id)}`, patch),
  closeFolder: (id: string) => call<LocalFolder>("DELETE", `/api/folders/${encodeURIComponent(id)}`),
  /** The open folders' rows, and what's right inside each of `dirs` (null for one that's gone). */
  folderEntries: (dirs: string[]) => call<{ available: boolean; roots: NoteSummary[]; dirs: Record<string, NoteSummary[] | null>; stamps: FolderStamps }>("POST", "/api/folders/entries", { dirs }),
  folderStamps: (dirs: string[]) => call<FolderStamps>("POST", "/api/folders/stamps", { dirs }),
  /** Notes of the collection into a folder on this computer, as files (they go to the Archive). */
  takeNotes: (ids: string[], parentId: string) => call<{ moved: { id: string; title: string; kind: string; file: string }[] }>("POST", "/api/folders/take", { ids, parentId }),
  /** Files of a folder on this computer into the collection, as notes (the files go to their folder's trash). */
  bringFiles: (ids: string[], parentId: string | null, index?: number) =>
    call<{ moved: { file: string; id: string; title: string; kind: string }[]; trashed: { file: string; trashed: string }[] }>("POST", "/api/folders/bring", { ids, parentId, index }),
  /** Files and folders on this computer, each into its folder and at its place there (`index` counts without the ones being placed). */
  placeFiles: (items: { id: string; parentId: string; index?: number }[]) => call<{ from: string; id: string }[]>("POST", "/api/folders/place", { items }),
  /** A folder's files back in the order of their names. */
  sortFolder: (id: string) => call<NoteSummary>("POST", "/api/folders/sort", { id }),
  /** The folders Sync carries: the ones with a place on this computer, and the ones other devices carry that aren't here yet. */
  folderSync: () => call<{ available: boolean; configured: boolean; here: FolderLink[]; elsewhere: SyncedFolder[] }>("GET", "/api/folders/sync"),
  /** What marking a folder would send. */
  folderSyncEstimate: (id: string) => call<{ id: string; path: string; files: number; bytes: number; tooBig: number }>("POST", "/api/folders/sync", { id, estimate: true }),
  folderSyncOn: (id: string) => call<FolderLink>("POST", "/api/folders/sync", { id }),
  /** Gives a folder another device carries a place on this computer. */
  folderSyncLink: (syncId: string, path: string) => call<FolderLink>("POST", "/api/folders/sync/link", { syncId, path }),
  folderSyncOff: (id: string, everywhere = false) => call<{ syncId: string; name: string; everywhere: boolean; path: string | null }>("POST", "/api/folders/sync/off", { id, everywhere }),
  /** Lets through the removals Sync held back. */
  folderSyncGo: (syncId: string) => call<FolderLink>("POST", "/api/folders/sync/go", { syncId }),
  resolveFolderLink: (from: string, target: string) => call<{ id: string | null }>("GET", `/api/folders/resolve${qs({ from, target })}`),
  restoreFromTrash: (id: string, trashed: string) => call<NoteSummary>("POST", "/api/folders/restore", { id, trashed }),
};
