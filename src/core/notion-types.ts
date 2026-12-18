export const NOTION_MAX_UPLOAD = 128 * 1024 ** 2;

export interface NotionWarning {
  kind: "ambiguous" | "unresolved" | "units" | "missingFiles" | "emptyFile" | "missingLink" | "button";
  detail: string;
}
export type Warn = (kind: NotionWarning["kind"], detail: string) => void;

export interface NotionPreview {
  rootName: string;
  pages: number;
  folders: number;
  databases: number;
  rows: number;
  rowBodies: number;
  relations: number;
  media: number;
  pdfs: number;
  warnings: string[];
  warningDetails?: NotionWarning[];
  items: { title: string; kind: "page" | "database" | "folder" | "pdf"; path: string; rows?: number }[];
}

export interface NotionOptions {
  parentId?: string | null;
  rootTitle?: string;
  dryRun?: boolean;
}

export interface NotionImportResult {
  rootId: string | null;
  createdIds: string[];
  stats: NotionPreview;
  warnings: string[];
}
