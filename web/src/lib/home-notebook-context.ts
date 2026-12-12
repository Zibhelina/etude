import { createContext } from "react";
import type { NoteSummary } from "@/lib/api";

/** Desktop screen tabs already have Notebook's live list and optimistic pin handler. */
export const HomeNotebookContext = createContext<{
  list: NoteSummary[] | null;
  onOpen(id: string, tab?: "new" | "background"): void;
  onPin(id: string, on: boolean): Promise<void>;
} | null>(null);
