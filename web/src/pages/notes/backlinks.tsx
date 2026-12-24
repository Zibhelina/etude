import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { api, type NoteSummary } from "@/lib/api";
import { NoteIcon } from "@/editor/note-icon";
import { useI18n } from "@/lib/i18n";
import { display, fallbackIcon } from "./helpers";

/** The pages that link here, under the page. */
function mark(text: string, word: string) {
  const at = word ? text.toLowerCase().indexOf(word.toLowerCase()) : -1;
  if (at < 0) return text;
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + word.length)}</mark>{text.slice(at + word.length)}</>;
}

const backlinksCache = new Map<string, (NoteSummary & { snippet: string })[]>();

function rememberBacklinks(id: string, rows: (NoteSummary & { snippet: string })[]) {
  backlinksCache.delete(id);
  backlinksCache.set(id, rows);
  while (backlinksCache.size > 64) {
    const oldest = backlinksCache.keys().next().value;
    if (oldest === undefined) break;
    backlinksCache.delete(oldest);
  }
}

export function Backlinks({ id, title, onPick }: { id: string; title: string; onPick(id: string): void }) {
  const { t, fmtNumber } = useI18n();
  const [rows, setRows] = useState<(NoteSummary & { snippet: string })[]>(() => backlinksCache.get(id) ?? []);
  useEffect(() => {
    let live = true;
    setRows(backlinksCache.get(id) ?? []);
    api.noteBacklinks(id).then((r) => {
      rememberBacklinks(id, r);
      if (live) setRows(r);
    }).catch(() => {});
    return () => void (live = false);
  }, [id]);
  if (!rows.length) return null;
  return (
    <div className="note-backlinks">
      <div className="note-backlinks-head">{t("notes.view.backlinksCount", { count: rows.length, n: fmtNumber(rows.length) })}</div>
      {rows.map((r) => (
        <button key={r.id} onClick={() => onPick(r.id)} className="note-backlink">
          <span className="flex items-center gap-2 text-[14px] font-[550]"><NoteIcon icon={r.icon} size={18} fallback={fallbackIcon(r)} />{display(r)}<ArrowUpRight className="size-3.5 text-muted-foreground" /></span>
          {r.snippet && <span className="note-backlink-snip block truncate text-[13px] text-muted-foreground">{mark(r.snippet, title)}</span>}
        </button>
      ))}
    </div>
  );
}
