// Notes' start page: what a New tab shows. A big search box (find a page, or type a title for a new one), the
// things you can make with their keys, then your pinned pages and what you opened last as cards that show the top
// of each page. Cards are built from the stored document (a few top-level blocks), never by mounting the editor;
// canvases and PDFs draw themselves once they scroll into view.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { ArrowUpRight, AppWindow, ChevronRight, Copy, PinOff, Code2, Ellipsis, Database, LayoutGrid, List, SquareKanban, FileCode2, FilePlus2, FileText, Folder, FolderInput, FolderPlus, Globe, PenTool, Pin, Plus } from "lucide-react";
import { api, type NoteDoc, type NotePreview, type NoteSummary } from "@/lib/api";
import { useEtudeSrc } from "@/lib/local-url";
import { fmtDate, fmtNumber, t, useI18n } from "@/lib/i18n";
import { useScheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { highlight } from "@/editor/highlight";
import { fileLanguage } from "@/editor/file-editor";
import { NoteIcon } from "@/editor/note-icon";
import { Preview as CanvasPreview } from "@/editor/note-canvas";
import { pdfFirstPage } from "@/editor/note-embed";
import { SearchField } from "@/components/ui/workspace";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { canOpenWindows, openNewWindow } from "@/lib/window-store";
import { withBase } from "@/lib/router";
import { usePhone } from "@/lib/phone";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AgentsIcon } from "@/components/nav-icons";
import { openDeckFinder } from "@/components/deck-finder";
import { buildCrumbs, display, isFolder, type Tree } from "@/pages/notes/helpers";
import { useSubfolderChildren } from "@/pages/notes/use-subfolder-children";
import "./note-start.css";

// ---------------------------------------------------------------- the tab itself

/** A start page's tab id: it isn't a note, it's a New tab (kept in the tab list like a page's id). */
export const START_PREFIX = "new:";
export const isStartTab = (id: string | null | undefined): id is string => typeof id === "string" && id.startsWith(START_PREFIX);
export const newStartTab = () => START_PREFIX + Math.random().toString(36).slice(2, 10);

/** The New tab's icon in the tab strip: an empty page with a dashed edge. */
export function StartTabIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" strokeDasharray="2.6 2.6" />
      <path d="M14 3v5h5" />
    </svg>
  );
}

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = MAC ? "⌘" : "Ctrl";
const ALT = MAC ? "⌥" : "Alt";

/**
 * Ctrl/⌘+Alt+N/C/F (new page, canvas, file). On Windows Ctrl+Alt is AltGr on many layouts, where it types a
 * character, so AltGr is never taken. Returns which one the key is, or null.
 */
export function startShortcut(e: KeyboardEvent): "page" | "canvas" | "file" | null {
  if (!(e.ctrlKey || e.metaKey) || !e.altKey || e.shiftKey) return null;
  if (e.getModifierState?.("AltGraph")) return null;
  const k = e.code === "KeyN" || e.key.toLowerCase() === "n" ? "page" : e.code === "KeyC" || e.key.toLowerCase() === "c" ? "canvas" : e.code === "KeyF" || e.key.toLowerCase() === "f" ? "file" : null;
  return k;
}

// ---------------------------------------------------------------- helpers

const fallbackIcon = (n: { kind?: string }) => (n.kind === "canvas" ? "🎨" : n.kind === "pdf" ? "📕" : "📄");

export function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return t("notes.time.justNow");
  if (m < 60) return t("notes.time.minutesAgo", { count: m, n: fmtNumber(m) });
  const h = Math.round(m / 60);
  if (h < 24) return t("notes.time.hoursAgo", { count: h, n: fmtNumber(h) });
  const d = Math.round(h / 24);
  if (d === 1) return t("notes.time.yesterday");
  if (d < 30) return t("notes.time.daysAgo", { count: d, n: fmtNumber(d) });
  return fmtDate(ts, { month: "short", day: "numeric", year: new Date(ts).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export type PreviewNote = Pick<NoteSummary, "id" | "kind" | "icon" | "title" | "updated" | "opened" | "pinned"> & { children?: number };

export function KindIcon({ n, size = 18 }: { n: PreviewNote; size?: number }) {
  if (!n.icon && (!n.kind || n.kind === "page" || n.kind === "pdf")) return <FileText size={size - 2} strokeWidth={1.65} />;
  if (n.kind === "folder" && !n.icon) return <Folder style={{ width: size - 2, height: size - 2 }} />;
  if (n.kind === "file" && !n.icon) return <FileCode2 style={{ width: size - 2, height: size - 2 }} />;
  if (n.kind === "web" && !n.icon) return <Code2 style={{ width: size - 2, height: size - 2 }} />;
  if (n.kind === "database" && !n.icon) return <Database size={size - 2} />;
  if (n.kind === "kanban" && !n.icon) return <SquareKanban style={{ width: size - 2, height: size - 2 }} />;
  return <NoteIcon icon={n.icon} size={size} fallback={fallbackIcon(n)} />;
}

/** Which letters of `title` match `q`, and how well (higher is better, below 0 is no match). Like the Ctrl K finder. */
function score(n: NoteSummary, q: string, path: string): { score: number; marks: [number, number] | null } {
  const t = display(n).toLowerCase();
  const at = t.indexOf(q);
  if (t === q) return { score: 1000, marks: [0, q.length] };
  if (at === 0) return { score: 900 - t.length / 10, marks: [0, q.length] };
  if (at > 0) return { score: 700 - at - t.length / 10, marks: [at, at + q.length] };
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => t.includes(w))) return { score: 500, marks: null };
  const hay = `${path.toLowerCase()} ${t}`;
  if (words.every((w) => hay.includes(w))) return { score: 300, marks: null };
  return { score: -1, marks: null };
}

function Marked({ text, marks }: { text: string; marks: [number, number] | null }) {
  if (!marks) return <>{text}</>;
  return (
    <>
      {text.slice(0, marks[0])}
      <mark className="ns-hit">{text.slice(marks[0], marks[1])}</mark>
      {text.slice(marks[1])}
    </>
  );
}

// ---------------------------------------------------------------- previews

function Math_({ latex, display: block }: { latex: string; display: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex || "\\square", { displayMode: block, throwOnError: false, strict: "ignore", trust: false, maxSize: 30, maxExpand: 300 });
    } catch {
      return "";
    }
  }, [latex, block]);
  return <span className={block ? "ns-eq" : undefined} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Inline({ nodes }: { nodes?: NoteDoc[] }) {
  return (
    <>
      {(nodes ?? []).map((n, i) => {
        if (n.type === "text") {
          let el: ReactNode = n.text ?? "";
          for (const m of n.marks ?? []) {
            if (m.type === "bold") el = <b>{el}</b>;
            else if (m.type === "italic") el = <i>{el}</i>;
            else if (m.type === "code") el = <code>{el}</code>;
            else if (m.type === "strike") el = <s>{el}</s>;
            else if (m.type === "underline") el = <u>{el}</u>;
            else if (m.type === "link") el = <span className="ns-a">{el}</span>;
          }
          return <span key={i}>{el}</span>;
        }
        if (n.type === "hardBreak") return <br key={i} />;
        if (n.type === "mathInline") return <Math_ key={i} latex={String(n.attrs?.latex ?? "")} display={false} />;
        if (n.type === "noteLink") return <span key={i} className="ns-a">{String(n.attrs?.label || n.attrs?.title || "")}</span>;
        return n.content ? <Inline key={i} nodes={n.content} /> : null;
      })}
    </>
  );
}

function CodePeek({ code, lang }: { code: string; lang: string }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void highlight(code, lang).then((h) => live && setHtml(h), () => {});
    return () => void (live = false);
  }, [code, lang]);
  return html === null ? <pre className="ns-code">{code}</pre> : <pre className="ns-code" dangerouslySetInnerHTML={{ __html: html }} />;
}

function Img({ src }: { src: string }) {
  const url = useEtudeSrc(src.startsWith("files/") ? `/media/${src}` : src);
  return url ? <img className="ns-img" src={url} alt="" loading="lazy" /> : null;
}

/** One top-level block of a page, drawn read-only and small. */
function Block({ n }: { n: NoteDoc }) {
  const { t } = useI18n();
  const kids = n.content ?? [];
  switch (n.type) {
    case "paragraph":
      return kids.length ? <p><Inline nodes={kids} /></p> : null;
    case "heading":
      return <div className={cn("ns-h", `ns-h${Math.min(3, Number(n.attrs?.level ?? 2))}`)}><Inline nodes={kids} /></div>;
    case "bulletList":
    case "orderedList":
    case "taskList": {
      const L = n.type === "orderedList" ? "ol" : "ul";
      return (
        <L className={n.type === "taskList" ? "ns-tasks" : undefined}>
          {kids.slice(0, 6).map((li, i) => {
            const done = n.type === "taskList" && !!li.attrs?.checked;
            const partial = n.type === "taskList" && !done && !!li.attrs?.partial;
            return (
              <li key={i} className={done ? "is-done" : partial ? "is-partial" : undefined}>
                {n.type === "taskList" && <span className="ns-box" aria-hidden />}
                <span className="ns-li-t"><Inline nodes={li.content?.[0]?.content} /></span>
              </li>
            );
          })}
        </L>
      );
    }
    case "blockquote":
      return <blockquote>{kids.slice(0, 2).map((k, i) => <Block key={i} n={k} />)}</blockquote>;
    case "codeBlock":
      return <CodePeek code={(kids.map((k) => k.text ?? "").join("") || " ").split("\n").slice(0, 8).join("\n")} lang={String(n.attrs?.language ?? "")} />;
    case "mathBlock":
      return <Math_ latex={String(n.attrs?.latex ?? "")} display />;
    case "callout":
      return <div className="ns-callout" data-kind={String(n.attrs?.kind ?? "note")}>{kids.slice(0, 2).map((k, i) => <Block key={i} n={k} />)}</div>;
    case "table":
      return (
        <table className="ns-table">
          <tbody>
            {kids.slice(0, 4).map((r, i) => (
              <tr key={i}>
                {(r.content ?? []).slice(0, 4).map((c, j) => {
                  const C = c.type === "tableHeader" ? "th" : "td";
                  return <C key={j}><Inline nodes={c.content?.[0]?.content} /></C>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "noteCard":
    case "noteCards":
      return (
        <div className="ns-cardblock">
          <small>{n.type === "noteCard" ? t("notes.start.block.card") : t("notes.start.block.cards")}</small>
          <div>{n.type === "noteCards" ? String(n.attrs?.deck || n.attrs?.q || t("notes.start.block.aFewCards")) : t("notes.start.block.answerInPage")}</div>
        </div>
      );
    case "image":
      return n.attrs?.src ? <Img src={String(n.attrs.src)} /> : null;
    case "columns":
      return <div className="ns-cols">{kids.slice(0, 3).map((c, i) => <div key={i}>{(c.content ?? []).slice(0, 2).map((k, j) => <Block key={j} n={k} />)}</div>)}</div>;
    case "details":
      return <p className="ns-details">▸ <Inline nodes={kids[0]?.content} /></p>;
    case "horizontalRule":
      return <hr />;
    case "databaseEmbed": return <div className="ns-cardblock"><Database size={14} /> {String(n.attrs?.title || t("notes.kind.database"))}</div>;
    case "canvasEmbed":
    case "portal":
    case "htmlEmbed":
    case "noteVideo":
    case "notePdf":
      return <div className="ns-cardblock"><small>{n.type === "canvasEmbed" ? t("notes.start.block.canvas") : n.type === "portal" ? t("notes.start.block.portal") : n.type === "htmlEmbed" ? t("notes.start.block.html") : n.type === "noteVideo" ? t("notes.start.block.video") : t("notes.start.block.pdf")}</small><div>{String(n.attrs?.title || n.attrs?.name || "")}</div></div>;
    default:
      return kids.length && kids.every((k) => k.type === "text") ? <p><Inline nodes={kids} /></p> : null;
  }
}

/** Calls back once the element has scrolled near the screen. */
function useSeen<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen];
}

function CanvasPeek({ id }: { id: string }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [scene, setScene] = useState<Parameters<typeof CanvasPreview>[0]["scene"] | null>(null);
  const dark = useScheme() === "dark";
  useEffect(() => {
    if (!seen) return;
    let live = true;
    void api.note(id).then((n) => live && n.scene && setScene(n.scene), () => {});
    return () => void (live = false);
  }, [seen, id]);
  return <div ref={ref} className="ns-canvas">{scene && <CanvasPreview scene={scene} dark={dark} />}</div>;
}

function PdfPeek({ id }: { id: string }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!seen) return;
    let live = true;
    void api.note(id).then((n) => live && setSrc(n.src ?? (n.file ? `/media/${n.file}` : null)), () => {});
    return () => void (live = false);
  }, [seen, id]);
  const url = useEtudeSrc(src);
  useEffect(() => {
    if (!url) return;
    let live = true;
    const w = Math.max(160, ref.current?.clientWidth ?? 240);
    void pdfFirstPage(url, w).then((c) => live && ref.current?.replaceChildren(c), () => {});
    return () => void (live = false);
  }, [url]);
  return <div ref={ref} className="ns-pdf" />;
}

/** The top of the note, small and read-only: icon, title, then its first blocks (or a file's first lines). */
export function Peek({ n, p }: { n: PreviewNote; p: NotePreview | undefined }) {
  const { t, fmtNumber } = useI18n();
  // A page often starts with its title again. Keep that space for the first paragraph.
  const first = p?.blocks[0];
  const repeatsTitle = first?.type === "heading" && first.content?.every(node => node.type === "text")
    && first.content.map(node => node.text).join("").trim() === display(n).trim();
  const head = (one?: boolean) => (
    <>
      <span className="ns-pic"><KindIcon n={n} size={30} /></span>
      <div className={cn("ns-ttl", one && "ns-one")}>{display(n)}</div>
    </>
  );
  if (n.kind === "canvas" || n.kind === "pdf")
    return (
      <>
        <div className="ns-top">{head(true)}</div>
        {n.kind === "canvas" ? <CanvasPeek id={n.id} /> : <PdfPeek id={n.id} />}
      </>
    );
  if (n.kind === "web")
    return (
      <div className="ns-top">
        {head(true)}
        {p?.head != null && <CodePeek code={p.head.split("\n").slice(0, 8).join("\n") || " "} lang="HTML" />}
      </div>
    );
  if (n.kind === "database")
    return <div className="ns-top">{head(true)}{p?.head?.split("\n").slice(0, 6).map((line, i) => <div className="truncate border-b border-border py-1" key={i}>{line}</div>)}</div>;
  if (n.kind === "kanban")
    return (
      <div className="ns-top">
        <span className="ns-pic"><KindIcon n={n} size={30} /></span>
        <div className="ns-ttl">{display(n)}</div>
        {p?.head ? (
          <div className="ns-kanban">
            {p.head.split("\n").map((l, i) => {
              const at = l.lastIndexOf(" · ");
              return <span key={i}><b>{l.slice(0, at)}</b>{l.slice(at + 3)}</span>;
            })}
          </div>
        ) : null}
      </div>
    );
  if (n.kind === "file")
    return (
      <div className="ns-top">
        {head(true)}
        {p?.head != null && <CodePeek code={p.head.split("\n").slice(0, 8).join("\n") || " "} lang={fileLanguage(n.title)?.name ?? ""} />}
      </div>
    );
  return (
    <div className="ns-top">
      <span className="ns-pic"><KindIcon n={n} size={30} /></span>
      <div className="ns-ttl">{display(n)}</div>
      {n.kind === "folder" && n.children !== undefined ? <p className="ns-muted">{t("notes.folder.itemsInside", { count: n.children, n: fmtNumber(n.children) })}</p> : p?.blocks.slice(repeatsTitle ? 1 : 0).map((b, i) => <Block key={i} n={b} />)}
    </div>
  );
}

export function useNotePreviews(want: PreviewNote[]) {
  const key = want.map((n) => `${n.id}@${n.updated}`).join(",");
  const [previews, setPreviews] = useState<Map<string, NotePreview>>(new Map());
  useEffect(() => {
    if (!want.length) return;
    let live = true;
    void api.notePreviews(want.map((n) => n.id)).then((ps) => live && setPreviews(new Map(ps.map((p) => [p.id, p]))), () => {});
    return () => void (live = false);
  }, [key]);
  return previews;
}

export function NotePreviewCard({ note, preview, where, dragProps, onOpen, onPin, pinBusy, children }: {
  children?: ReactNode;
  note: PreviewNote;
  preview?: NotePreview;
  where?: string;
  dragProps?: Pick<React.HTMLAttributes<HTMLDivElement>, "draggable" | "onDragStart" | "onDragEnd">;
  onOpen(id: string, tab?: "new" | "background"): void;
  onPin(on: boolean): void;
  pinBusy?: boolean;
}) {
  const { t } = useI18n();
  const title = display(note);
  const pinned = !!note.pinned;
  const phone = usePhone();
  const hint = [title, where, ago(note.opened ?? note.updated)].filter(Boolean).join(" · ");
  const path = withBase(`/notes?id=${encodeURIComponent(note.id)}`);
  const pinLabel = t(pinned ? "notes.menu.unpin" : "notes.menu.pinToStart");
  const togglePin = () => onPin(!pinned);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(new URL(path, location.href).href);
      toast.success(t("notes.database.copied"));
    } catch {
      toast.error(t("settings.common.copyFailed"));
    }
  }
  return (
    <ContextMenu modal={false}>
      <ContextMenuTrigger asChild>
        <div className="ns-card" data-note={note.id} title={hint} {...dragProps}>
          {children ?? <div className="ns-pv" aria-hidden="true">
            <Peek n={note} p={preview} />
          </div>}
          <button
            type="button"
            role="link"
            className="ns-open"
            aria-haspopup="menu"
            aria-label={title}
            onClick={(e) => onOpen(note.id, e.ctrlKey || e.metaKey ? "new" : undefined)}
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => e.button === 1 && onOpen(note.id, "background")}
          />
          <button
            type="button"
            className={cn("ns-pin", pinned && "is-on")}
            aria-label={pinned ? t("notes.start.unpinAria", { title }) : t("notes.start.pinAria", { title })}
            aria-pressed={pinned}
            disabled={pinBusy}
            title={pinLabel}
            onClick={togglePin}
          >
            <Pin className="size-[15px]" fill={pinned ? "currentColor" : "none"} />
          </button>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent data-ui="compact-menu" aria-label={title} className="max-w-(--radix-context-menu-content-available-width)">
        <ContextMenuItem onSelect={() => onOpen(note.id)}><FileText />{t("notes.common.open")}</ContextMenuItem>
        {!phone && <ContextMenuItem onSelect={() => onOpen(note.id, "new")}><ArrowUpRight />{t("notes.menu.openInNewTab")}</ContextMenuItem>}
        {!phone && canOpenWindows() && <ContextMenuItem onSelect={() => openNewWindow(path)}><AppWindow />{t("notes.menu.openInNewWindow")}</ContextMenuItem>}
        <ContextMenuSeparator />
        <ContextMenuItem disabled={pinBusy} onSelect={togglePin}>{pinned ? <PinOff /> : <Pin />}{pinLabel}</ContextMenuItem>
        <ContextMenuItem onSelect={() => void copyLink()}><Copy />{t("notes.database.copyLink")}</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

// ---------------------------------------------------------------- the page

export interface StartActions {
  chat?(): void;
  page(): Promise<void>;
  database(): void;
  board(): void;
  canvas(): void;
  file(): void;
  folder(): void;
  pdf(): void;
  tutorial(): void;
  importMd(): void;
  importVault(): void;
  importNotion(): void;
  /** Open a folder from this computer, shown as it is (the desktop app and `etude serve`). */
  openFolder?: () => void;
  /** A web page in this tab (the desktop app only; without it there's no Web button). */
  web?(): void;
}

function StartMenus({ actions, first = false }: { actions: StartActions; first?: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="ns-act" title={t("notes.start.importNotes")}>
            <span className="ns-act-ic" aria-hidden><FolderInput className="size-4" /></span>
            <span className={first ? undefined : "truncate"}>{t(first ? "notes.start.importNotes" : "notes.start.import")}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-64 [&_[role=menuitem]]:min-h-11">
          <DropdownMenuItem onSelect={actions.importMd}>{t("notes.start.importFiles")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={actions.importVault}>{t("notes.start.importVault")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={actions.importNotion}>{t("notes.notion.import")}</DropdownMenuItem>
          {actions.openFolder && <DropdownMenuItem onSelect={actions.openFolder}>{t("notes.start.openFolderNoImport")}</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="ns-act" aria-label={t("editor.common.more")}><Ellipsis className="size-4" /></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48 [&_[role=menuitem]]:min-h-11">
          {first && (
            <>
              <DropdownMenuItem onSelect={actions.canvas}><PenTool />{t("notes.kind.canvas")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={actions.folder}><FolderPlus />{t("notes.kind.folder")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={actions.pdf}><FileText />{t("notes.kind.pdf")}</DropdownMenuItem>
            </>
          )}
          <DropdownMenuItem onSelect={actions.file}><FileCode2 />{t("notes.kind.file")}</DropdownMenuItem>
          {actions.web && <DropdownMenuItem onSelect={actions.web}><Globe />{t("notes.kind.web")}</DropdownMenuItem>}
          <DropdownMenuItem onSelect={actions.database}><Database />{t("notes.kind.database")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={actions.board}><SquareKanban />{t("notes.start.board")}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={actions.tutorial}>{t("notes.menu.tutorial")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

export function FirstNote({ actions, bar }: { actions: StartActions; bar: ReactNode }) {
  const { t } = useI18n();
  const [creating, setCreating] = useState(false);
  return (
    <article className="note-page ns-first">
      {bar}
      <div className="ns-first-in">
        <h1>{t("notes.start.firstTitle")}</h1>
        <p>{t("notes.start.firstBody")}</p>
        <div className="ns-first-actions">
          <Button type="button" size="lg" disabled={creating} onClick={() => {
            setCreating(true);
            void actions.page().finally(() => setCreating(false));
          }}>
            <Plus aria-hidden />{t("notes.menu.newPage")}
          </Button>
          <StartMenus actions={actions} first />
        </div>
      </div>
    </article>
  );
}

const START_VIEW_KEY = "etude.noteStartView.v1";

function readStartView(): "cards" | "list" {
  try {
    return localStorage.getItem(START_VIEW_KEY) === "list" ? "list" : "cards";
  } catch {
    return "cards";
  }
}

function RootFolderCard({ folder, children, onOpen, onRetry }: {
  folder: NoteSummary;
  children: NoteSummary[] | null | undefined;
  onOpen(id: string, tab?: "new" | "background"): void;
  onRetry(): void;
}) {
  const { t, fmtNumber } = useI18n();
  const total = children ? children.length : folder.children;
  return (
    <div className="ns-folder-card" data-note={folder.id}>
      <button
        type="button"
        className="ns-folder-head"
        onClick={(e) => onOpen(folder.id, e.ctrlKey || e.metaKey ? "new" : undefined)}
      >
        <span className="ns-folder-ic"><KindIcon n={folder} size={20} /></span>
        <span className="ns-folder-name truncate">{display(folder)}</span>
        <span className="ns-folder-count">{total < 0 ? "…" : fmtNumber(total)}</span>
      </button>
      <div className="ns-folder-tray">
        {children === null ? (
          <button type="button" className="ns-folder-child" onClick={onRetry}>
            {t("notes.folder.loadError")} · {t("notes.database.retry")}
          </button>
        ) : !children ? (
          <span className="ns-folder-empty">…</span>
        ) : !children.length ? (
          <span className="ns-folder-empty">{t("notes.folder.empty")}</span>
        ) : (
          <>
            {children.slice(0, 4).map((child) => (
              <button
                key={child.id}
                type="button"
                className="ns-folder-child"
                onClick={(e) => onOpen(child.id, e.ctrlKey || e.metaKey ? "new" : undefined)}
              >
                <KindIcon n={child} size={15} />
                <span className="truncate">{display(child)}</span>
              </button>
            ))}
            {children.length > 4 && (
              <button
                type="button"
                className="ns-folder-child is-more"
                onClick={(e) => onOpen(folder.id, e.ctrlKey || e.metaKey ? "new" : undefined)}
              >
                {t("notes.folder.moreItems", { n: fmtNumber(children.length - 4) })}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function NoteStart({ bar, list, tree, phone, autoFocus = true, onOpen, onCreate, onPin, actions }: {
  /** The top bar (tabs and +), the same as a page's. */
  bar: ReactNode;
  list: NoteSummary[];
  tree?: Tree;
  phone?: boolean;
  /** Focus the search box on mount (false while mounted warm behind an App Room). */
  autoFocus?: boolean;
  /** Open in this tab, or in a new one ("new": go there; "background": stay). */
  onOpen(id: string, tab?: "new" | "background"): void;
  /** A new page with this title, here or in a new tab. */
  onCreate(title: string, newTab: boolean): void;
  onPin(n: NoteSummary, on: boolean): void;
  actions: StartActions;
}) {
  const { t } = useI18n();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [dirView, setDirViewState] = useState<"cards" | "list">(readStartView);
  const setDirView = (next: "cards" | "list") => {
    setDirViewState(next);
    try { localStorage.setItem(START_VIEW_KEY, next); } catch {}
  };
  const box = useRef<HTMLInputElement>(null);
  const resRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!phone && autoFocus) box.current?.focus({ preventScroll: true });
  }, [phone, autoFocus]);
  const by = useMemo(() => new Map(list.map((n) => [n.id, n])), [list]);
  const fallbackTree = useMemo<Tree>(() => {
    const kids: Tree = new Map();
    for (const n of list) {
      if (n.archived) continue;
      const k = n.parentId ?? null;
      const arr = kids.get(k);
      if (arr) arr.push(n);
      else kids.set(k, [n]);
    }
    return kids;
  }, [list]);
  const activeTree = tree ?? fallbackTree;
  const pathMap = useMemo(() => {
    const m = new Map<string, string>();
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      m.set(n.id, buildCrumbs(by, n.parentId).map(display).join(" › "));
    }
    return m;
  }, [list, by]);

  const query = q.trim();
  const hits = useMemo(() => {
    if (!query) return [];
    const ql = query.toLowerCase();
    return list
      .map((n) => {
        const path = pathMap.get(n.id) ?? "";
        return { n, path, ...score(n, ql, path) };
      })
      .filter((h) => h.score >= 0)
      .sort((a, b) => b.score - a.score || display(a.n).localeCompare(display(b.n)))
      .slice(0, 8);
  }, [list, pathMap, query]);
  useEffect(() => setSel(0), [query]);
  useEffect(() => {
    resRef.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  const count = query ? hits.length + 1 : 0;
  const choose = (i: number, newTab: boolean) => {
    if (i < hits.length) onOpen(hits[i].n.id, newTab ? "new" : undefined);
    else if (query) onCreate(query, newTab);
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (q) {
        e.preventDefault();
        e.stopPropagation();
        setQ("");
      }
      return;
    }
    if (!count) return;
    if (e.key === "ArrowDown") (e.preventDefault(), setSel((s) => (s + 1) % count));
    else if (e.key === "ArrowUp") (e.preventDefault(), setSel((s) => (s - 1 + count) % count));
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      choose(sel, e.ctrlKey || e.metaKey);
    }
  };

  const { pinned, rootFolders, rootFiles, jump } = useMemo(() => {
    const pinned = list.filter(n => n.pinned && !n.archived).sort((a, b) => a.pinned!.localeCompare(b.pinned!));
    const rootItems = list.filter(n => !n.archived && !n.parentId);
    const rootFolders = rootItems.filter(n => isFolder(n));
    const rootFiles = rootItems
      .filter(n => !isFolder(n) && !n.pinned)
      .sort((a, b) => (b.opened ?? b.updated).localeCompare(a.opened ?? a.updated));
    const rootFileIds = new Set(rootFiles.map(n => n.id));
    const pages = list.filter(n => !n.archived && !n.pinned && !isFolder(n) && !rootFileIds.has(n.id) && (!n.local || n.opened));
    const jump = pages.filter(n => n.opened).sort((a, b) => b.opened!.localeCompare(a.opened!)).slice(0, 4);
    return { pinned, rootFolders, rootFiles, jump };
  }, [list]);

  const dirs = useSubfolderChildren(activeTree, rootFolders);
  const nothing = !pinned.length && !rootFolders.length && !rootFiles.length && !jump.length;
  const want = useMemo(
    () => [...pinned, ...rootFiles.slice(0, 12), ...jump].filter(n => n.kind !== "pdf" && n.kind !== "canvas" && !isFolder(n)),
    [pinned, rootFiles, jump],
  );
  const previews = useNotePreviews(want);

  // Dragging a file or recent card into Pinned pins it; a pinned card dragged back down unpins it.
  const DND = "application/x-etude-note";
  const [dragFrom, setDragFrom] = useState<"pinned" | "recent" | null>(null);
  const [over, setOver] = useState<"pinned" | "recent" | null>(null);
  const dragProps = (n: NoteSummary) => ({
    draggable: !phone,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(DND, n.id);
      e.dataTransfer.effectAllowed = "move";
      setDragFrom(n.pinned ? "pinned" : "recent");
    },
    onDragEnd: () => (setDragFrom(null), setOver(null)),
  });
  const dropProps = (zone: "pinned" | "recent") => ({
    onDragOver: (e: React.DragEvent) => {
      if (!dragFrom || dragFrom === zone || !e.dataTransfer.types.includes(DND)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (over !== zone) setOver(zone);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) setOver((o) => (o === zone ? null : o));
    },
    onDrop: (e: React.DragEvent) => {
      const nid = e.dataTransfer.getData(DND);
      const n = nid ? by.get(nid) : undefined;
      setOver(null);
      setDragFrom(null);
      if (!n || dragFrom === zone) return;
      e.preventDefault();
      onPin(n, zone === "pinned");
    },
  });

  const card = (n: NoteSummary, source = previews) => {
    const parent = n.parentId ? by.get(n.parentId) : undefined;
    return (
      <NotePreviewCard key={n.id} note={n} preview={source.get(n.id)} where={parent && display(parent)}
        dragProps={dragProps(n)} onOpen={onOpen} onPin={(on) => onPin(n, on)} />
    );
  };

  const act = (label: string, icon: ReactNode, onClick: () => void, keys?: string[]) => (
    <button type="button" className="ns-act" onClick={onClick} title={keys ? `${label} · ${keys.join(" ")}` : label}>
      <span className="ns-act-ic" aria-hidden>{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );

  return (
    <article className="note-page ns-page">
      {bar}
      <div className="ns-scroll">
        <div className="ns-in">
          <header className="ns-head">
            <div className="ns-head-row">
              <div className="ns-hero">
                <h1 className="ns-title lib-title">{t("notes.notebook")}</h1>
                <p className="ns-date">{fmtDate(new Date(), { weekday: "long", month: "long", day: "numeric" })}</p>
              </div>
              <SearchField prominent containerClassName="ns-search"
                clear={q ? { label: t("editor.common.clearSearch"), run: () => setQ("") } : undefined}
                aria-description={query && !phone ? t("notes.start.enterOpen") : undefined}
                ref={box}
                value={q}
                onChange={(e) => {
                  if (e.target.value.startsWith(">")) return (setQ(""), openDeckFinder(e.target.value));
                  setQ(e.target.value);
                }}
                onKeyDown={onKey}
                placeholder={t(phone ? "notes.sidebar.search" : "notes.start.searchPlaceholder")}
                aria-label={t("notes.start.searchPlaceholder")}
                autoComplete="off"
                spellCheck={false}
                role="combobox"
                aria-expanded={!!query}
                aria-controls="ns-results"
                aria-activedescendant={query ? `ns-r-${sel}` : undefined}
              />
            </div>
            {!query && (
              <div className="ns-acts">
                {actions.chat && act(t("agent.newChat"), <AgentsIcon className="size-4" />, actions.chat)}
                {act(t("notes.kind.page"), <FilePlus2 className="size-4" />, actions.page, [MOD, ALT, "N"])}
                {act(t("notes.kind.canvas"), <PenTool className="size-4" />, actions.canvas, [MOD, ALT, "C"])}
                {act(t("notes.kind.folder"), <FolderPlus className="size-4" />, actions.folder)}
                {act(t("notes.kind.pdf"), <FileText className="size-4" />, actions.pdf)}
                <StartMenus actions={actions} />
              </div>
            )}
          </header>

          {query ? (
            <div ref={resRef} id="ns-results" role="listbox" aria-label={t("notes.pagesAria")} className="ns-results">
              {hits.map((h, i) => (
                <div
                  key={h.n.id}
                  id={`ns-r-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === sel}
                  className={cn("ns-row", i === sel && "is-sel")}
                  onMouseMove={() => i !== sel && setSel(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => choose(i, e.ctrlKey || e.metaKey)}
                >
                  <span className="ns-row-ic"><KindIcon n={h.n} /></span>
                  <span className="ns-row-t"><Marked text={display(h.n)} marks={h.marks} /></span>
                  <span className="ns-row-p">{h.path}</span>
                  <span className="ns-row-w">{h.n.kind === "pdf" ? t("notes.kind.pdf") : h.n.kind === "canvas" ? t("notes.kind.canvas") : h.n.kind === "folder" ? t("notes.kind.folder") : h.n.kind === "file" ? t("notes.kind.file") : h.n.kind === "web" ? t("notes.kind.web") : h.n.kind === "database" ? t("notes.kind.database") : h.n.kind === "kanban" ? t("notes.kind.kanban") : ""}</span>
                </div>
              ))}
              <div
                id={`ns-r-${hits.length}`}
                data-i={hits.length}
                role="option"
                aria-selected={sel === hits.length}
                className={cn("ns-row", sel === hits.length && "is-sel")}
                onMouseMove={() => sel !== hits.length && setSel(hits.length)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => choose(hits.length, e.ctrlKey || e.metaKey)}
              >
                <span className="ns-row-ic"><Plus className="size-4" /></span>
                <span className="ns-row-t">{t("notes.start.newPageNamed", { title: query })}</span>
                <span className="ns-row-p" />
                <span className="ns-row-w">{phone ? "" : "↵"}</span>
              </div>
            </div>
          ) : (
            <>
              {nothing ? (
                <p className="ns-none">{t("notes.start.empty")}</p>
              ) : (
                <>
                  {(pinned.length > 0 || dragFrom === "recent") && (
                    <section className={cn("ns-sec ns-drop", dragFrom === "recent" && "is-target", over === "pinned" && "is-over")} aria-label={t("notes.start.pinned")} {...dropProps("pinned")}>
                      <div className="ns-sec-head">
                        <h2 className="ns-sec-title">{t("notes.start.pinned")}</h2>
                        <span className="ns-sec-count">{fmtNumber(pinned.length)}</span>
                      </div>
                      {pinned.length ? (
                        <div className="ns-shelf">{pinned.map(n => card(n))}</div>
                      ) : (
                        <div className="ns-pinnone">
                          <Pin className="size-[18px] shrink-0" aria-hidden />
                          {t("notes.start.dropToPinSentence")}
                        </div>
                      )}
                    </section>
                  )}

                  {(rootFolders.length > 0 || rootFiles.length > 0) && (
                    <section className={cn("ns-sec ns-drop", dragFrom === "pinned" && "is-target", over === "recent" && "is-over")} aria-label={t("notes.folder.foldersSection")} {...dropProps("recent")}>
                      <div className="ns-sec-head">
                        <h2 className="ns-sec-title">
                          {rootFolders.length && rootFiles.length
                            ? `${t("notes.folder.foldersSection")} & ${t("notes.folder.filesSection")}`
                            : t(rootFolders.length ? "notes.folder.foldersSection" : "notes.folder.filesSection")}
                        </h2>
                        <span className="ns-sec-count">{fmtNumber(rootFolders.length + rootFiles.length)}</span>
                        <div className="ns-seg" role="group" aria-label={t("editor.common.view")}>
                          <button type="button" aria-pressed={dirView === "cards"} onClick={() => setDirView("cards")}>
                            <LayoutGrid size={13} />{t("decks.detail.tabCards")}
                          </button>
                          <button type="button" aria-pressed={dirView === "list"} onClick={() => setDirView("list")}>
                            <List size={13} />{t("notes.folder.list")}
                          </button>
                        </div>
                      </div>

                      {dirView === "cards" ? (
                        <div className="ns-dir-cards">
                          {rootFolders.length > 0 && (
                            <div className="ns-folders-grid">
                              {rootFolders.map((folder) => (
                                <RootFolderCard
                                  key={folder.id}
                                  folder={folder}
                                  children={dirs.read(folder)}
                                  onOpen={onOpen}
                                  onRetry={() => dirs.retry(folder)}
                                />
                              ))}
                            </div>
                          )}
                          {rootFiles.length > 0 && (
                            <div className="ns-shelf">{rootFiles.map((n) => card(n))}</div>
                          )}
                        </div>
                      ) : (
                        <div className="ns-dir-list">
                          {[...rootFolders, ...rootFiles].map((n) => {
                            const folder = isFolder(n);
                            const kids = folder ? dirs.read(n) : undefined;
                            const nCount = folder ? (kids ? kids.length : n.children) : 0;
                            return (
                              <button
                                key={n.id}
                                type="button"
                                className="ns-dir-row"
                                onClick={(e) => onOpen(n.id, e.ctrlKey || e.metaKey ? "new" : undefined)}
                              >
                                <span className="ns-dir-ic"><KindIcon n={n} size={17} /></span>
                                <span className="ns-dir-name truncate">{display(n)}</span>
                                <span className="ns-dir-meta">
                                  {folder
                                    ? (nCount < 0 ? "…" : t("notes.folder.items", { count: nCount, n: fmtNumber(nCount) }))
                                    : ago(n.opened ?? n.updated)}
                                </span>
                                {folder && <ChevronRight size={15} className="ns-dir-chev" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  )}

                  {jump.length > 0 && (
                    <section className={cn("ns-sec ns-drop", dragFrom === "pinned" && "is-target", over === "recent" && "is-over")} aria-label={t("notes.start.jumpBackIn")} {...dropProps("recent")}>
                      <div className="ns-sec-head">
                        <h2 className="ns-sec-title">{t("notes.start.jumpBackIn")}</h2>
                      </div>
                      <div className="ns-shelf">{jump.map(n => card(n))}</div>
                    </section>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
}
