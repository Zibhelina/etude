import { toast } from "sonner";
import { etudeFetch } from "@/lib/transport";
import { api, type Note } from "@/lib/api";
import { saveBlobFile } from "@/lib/local-url";
import { t } from "@/lib/i18n";
import { isFile } from "./helpers";

export async function exportNote(note: Note, format: "md" | "html") {
  try {
    const res = await etudeFetch(api.noteExportUrl(note.id, format));
    if (!res.ok) throw new Error(res.statusText);
    const base = (note.title.trim() || (isFile(note) ? t("notes.untitled.file") : t("notes.untitled.page"))).replace(/[\\/:*?"<>|]+/g, " ").trim();
    const filename = note.local ? note.local.name : isFile(note) ? base : `${base.replace(/\.html?$/i, "")}.${note.kind === "canvas" ? "excalidraw" : note.kind === "pdf" ? "pdf" : note.kind === "web" ? "html" : note.kind === "kanban" ? "md" : format}`;
    await saveBlobFile(await res.blob(), filename);
  } catch (e) {
    toast.error(t("notes.view.exportError", { error: (e as Error).message }));
  }
}
