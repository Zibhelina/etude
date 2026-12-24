// The "/" menu: type / at the start of a block (or after a space) and pick what the block becomes.
// Arrow keys move, Enter picks, Esc closes, typing filters.
import { Extension, type Editor, type Range } from "@tiptap/core";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import { PluginKey, type EditorState } from "@tiptap/pm/state";
import { createSuggestionPortal } from "@/editor/suggestion-portal";
import { useEffect, useRef, useState } from "react";
import { Database, Table2, type LucideIcon } from "lucide-react";
import { layouts } from "./database/shared";
import { LAYOUTS } from "../../../src/core/database.ts";
import { cn } from "@/lib/utils";
import { t as tr, useI18n } from "@/lib/i18n";
import { slashThumb } from "./slash-thumbs";
import { turnBlock } from "./note-list-turn";
import { turnLineToToggle } from "./note-toggle";
// The block commands below are declared by these extensions.
import type {} from "@tiptap/starter-kit";
import type {} from "@tiptap/extension-task-list";
import type {} from "@tiptap/extension-code-block";
import type {} from "@tiptap/extension-table";
import type {} from "@tiptap/extension-details";
import type {} from "./note-math";
import type {} from "./note-callout";
import type {} from "./note-cards";
import type {} from "./note-card";
import type {} from "./note-canvas";
import type {} from "./note-portal";
import type {} from "./note-kanban";
import type {} from "./note-database";
import type {} from "./note-style";
import type {} from "./note-embed";

export interface NoteImagesDetail {
  editor: Editor;
  files: File[];
}

export interface SlashItem {
  id: string;
  title: string;
  hint: string;
  titleKey: string;
  titleParams?: Record<string, number>;
  hintKey: string;
  glyph: string;
  keys: string[];
  shortcut?: string;
  databaseIcon?: LucideIcon;
  run(editor: Editor, range: Range): void;
}

export const SLASH_ITEMS: SlashItem[] = [
  { id: "text", title: "Text", hint: "Plain paragraph", titleKey: "notes.editor.block.text", hintKey: "notes.editor.slash.textHint", glyph: "¶", keys: ["paragraph", "p"], run: (e, r) => turnBlock(e, "text", (c) => c.setParagraph(), r) },
  { id: "h1", title: "Heading 1", hint: "Big section title", titleKey: "notes.editor.block.heading", titleParams: { level: 1 }, hintKey: "notes.editor.slash.h1Hint", glyph: "H1", keys: ["title", "#"], shortcut: "#", run: (e, r) => turnBlock(e, "text", (c) => c.setHeading({ level: 1 }), r, (c) => c.setHeading({ level: 1 })) },
  { id: "h2", title: "Heading 2", hint: "Medium title", titleKey: "notes.editor.block.heading", titleParams: { level: 2 }, hintKey: "notes.editor.slash.h2Hint", glyph: "H2", keys: ["subtitle", "##"], shortcut: "##", run: (e, r) => turnBlock(e, "text", (c) => c.setHeading({ level: 2 }), r, (c) => c.setHeading({ level: 2 })) },
  { id: "h3", title: "Heading 3", hint: "Small title", titleKey: "notes.editor.block.heading", titleParams: { level: 3 }, hintKey: "notes.editor.slash.h3Hint", glyph: "H3", keys: ["###"], shortcut: "###", run: (e, r) => turnBlock(e, "text", (c) => c.setHeading({ level: 3 }), r, (c) => c.setHeading({ level: 3 })) },
  { id: "bullet", title: "Bulleted list", hint: "A simple list", titleKey: "notes.editor.block.bulletList", hintKey: "notes.editor.slash.bulletHint", glyph: "•", keys: ["ul", "list", "-"], shortcut: "-", run: (e, r) => turnBlock(e, "bulletList", (c) => c.toggleBulletList(), r) },
  { id: "number", title: "Numbered list", hint: "1, 2, 3", titleKey: "notes.editor.block.orderedList", hintKey: "notes.editor.slash.numberHint", glyph: "1.", keys: ["ol", "ordered", "1."], shortcut: "1.", run: (e, r) => turnBlock(e, "orderedList", (c) => c.toggleOrderedList(), r) },
  { id: "todo", title: "To-do list", hint: "Checkboxes", titleKey: "notes.editor.block.todoList", hintKey: "notes.editor.slash.todoHint", glyph: "☐", keys: ["todo", "to-do", "task", "check", "checkbox", "[]"], shortcut: "[]", run: (e, r) => turnBlock(e, "taskList", (c) => c.toggleTaskList(), r) },
  { id: "quote", title: "Quote", hint: "Set a passage apart", titleKey: "notes.editor.block.quote", hintKey: "notes.editor.slash.quoteHint", glyph: "❝", keys: ["blockquote", ">"], shortcut: ">", run: (e, r) => turnBlock(e, "text", (c) => c.toggleBlockquote(), r, (c) => c.toggleBlockquote()) },
  { id: "code", title: "Code", hint: "Code with highlighting", titleKey: "notes.editor.block.code", hintKey: "notes.editor.slash.codeHint", glyph: "</>", keys: ["codeblock", "```", "snippet"], shortcut: "```", run: (e, r) => turnBlock(e, "text", (c) => c.toggleCodeBlock(), r, (c) => c.toggleCodeBlock()) },
  { id: "pseudocode", title: "Pseudocode", hint: "Numbered algorithm with KaTeX math", titleKey: "notes.editor.block.pseudocode", hintKey: "notes.editor.slash.pseudocodeHint", glyph: "ƒ", keys: ["pseudocode", "pseudo", "algorithm", "algo", "clrs", "```pseudo"], shortcut: "```pseudo", run: (e, r) => turnBlock(e, "text", (c) => c.setCodeBlock({ language: "pseudocode" }), r, (c) => c.setCodeBlock({ language: "pseudocode" })) },
  { id: "create-card", title: "Create card", hint: "Write a card here and answer it in the page", titleKey: "notes.editor.slash.createCard", hintKey: "notes.editor.slash.createCardHint", glyph: "＋", keys: ["create-card", "new card", "card", "flashcard", "cloze", "question"], run: (e, r) => e.chain().focus().deleteRange(r).insertCard().run() },
  { id: "cards", title: "Study cards", hint: "A deck or a search, studied here", titleKey: "notes.editor.slash.cards", hintKey: "notes.editor.slash.cardsHint", glyph: "🃏", keys: ["cards", "study", "deck", "review", "flashcards", "anki"], run: (e, r) => e.chain().focus().deleteRange(r).insertCards().run() },
  { id: "canvas", title: "Canvas", hint: "A portal to a canvas, a whiteboard to draw on", titleKey: "notes.editor.slash.canvas", hintKey: "notes.editor.slash.canvasHint", glyph: "🎨", keys: ["canvas", "draw", "drawing", "whiteboard", "excalidraw", "sketch", "diagram"], run: (e, r) => e.chain().focus().deleteRange(r).insertCanvasEmbed().run() },
  { id: "math", title: "Equation", hint: "A LaTeX block (or $x$ inline)", titleKey: "notes.editor.slash.math", hintKey: "notes.editor.slash.mathHint", glyph: "∑", keys: ["math", "latex", "katex", "formula", "$$"], shortcut: "$$", run: (e, r) => e.chain().focus().deleteRange(r).insertBlockMath().run() },
  { id: "inlinemath", title: "Inline equation", hint: "LaTeX in the line", titleKey: "notes.editor.slash.inlineMath", hintKey: "notes.editor.slash.inlineMathHint", glyph: "x²", keys: ["inline", "math", "$"], shortcut: "$x$", run: (e, r) => e.chain().focus().deleteRange(r).insertInlineMath().run() },
  { id: "columns2", title: "2 columns", hint: "Blocks side by side", titleKey: "notes.editor.slash.columns2", hintKey: "notes.editor.slash.columns2Hint", glyph: "▥", keys: ["columns", "side", "layout", "split", "two"], run: (e, r) => e.chain().focus().deleteRange(r).insertColumns(2).run() },
  { id: "columns3", title: "3 columns", hint: "Three blocks side by side", titleKey: "notes.editor.slash.columns3", hintKey: "notes.editor.slash.columns3Hint", glyph: "⫼", keys: ["columns", "three", "layout"], run: (e, r) => e.chain().focus().deleteRange(r).insertColumns(3).run() },
  { id: "table", title: "Table", hint: "Rows and columns", titleKey: "notes.editor.slash.table", hintKey: "notes.editor.slash.tableHint", glyph: "▦", keys: ["grid", "columns"], run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: "callout", title: "Callout", hint: "A box that stands out", titleKey: "notes.editor.slash.callout", hintKey: "notes.editor.slash.calloutHint", glyph: "💡", keys: ["note", "tip", "warning", "info", "box"], run: (e, r) => e.chain().focus().deleteRange(r).setCallout().run() },
  { id: "toggle", title: "Toggle", hint: "Content that folds", titleKey: "notes.editor.block.toggle", hintKey: "notes.editor.slash.toggleHint", glyph: "▸", keys: ["details", "collapse", "fold", "accordion"], run: (e, r) => e.chain().focus().deleteRange(r).setDetails().run() },
  ...([1, 2, 3] as const).map((level) => ({ id: `toggleh${level}`, title: `Toggle heading ${level}`, hint: "A section that folds", titleKey: "notes.editor.block.toggleHeading", titleParams: { level }, hintKey: "notes.editor.slash.toggleHeadingHint", glyph: `▸H${level}`, keys: ["toggle", "heading", "details", "collapse", "fold", `h${level}`], shortcut: `${"#".repeat(level)} >`, run: (e: Editor, r: Range) => turnLineToToggle(e, level, r) })),
  { id: "image", title: "Image", hint: "Upload a picture", titleKey: "notes.editor.slash.image", hintKey: "notes.editor.slash.imageHint", glyph: "🖼", keys: ["picture", "photo", "img"], run: (e, r) => {
      e.chain().focus().deleteRange(r).run();
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.multiple = true;
      input.onchange = () => input.files && window.dispatchEvent(new CustomEvent<NoteImagesDetail>("etude:note-images", { detail: { editor: e, files: [...input.files] } }));
      input.click();
    } },
  { id: "run", title: "Runnable code", hint: "Python or JavaScript you can run here", titleKey: "notes.editor.slash.run", hintKey: "notes.editor.slash.runHint", glyph: "▶", keys: ["run", "python", "py", "javascript", "js", "repl", "execute"], run: (e, r) => e.chain().focus().deleteRange(r).setCodeBlock({ language: "python" }).run() },
  { id: "database", title: "Database - Inline", hint: "Database", titleKey: "notes.database.inlineDatabase", hintKey: "notes.kind.database", glyph: "▦", databaseIcon: Database, keys: ["database", "inline", "linked", "db"], run: (e, r) => e.chain().focus().deleteRange(r).insertDatabase().run() },
  { id: "database-page", title: "Database - Full page", hint: "Database", titleKey: "notes.database.fullDatabase", hintKey: "notes.kind.database", glyph: "▦", databaseIcon: Table2, keys: ["database", "full page", "page", "db"], run: (e, r) => e.chain().focus().deleteRange(r).createDatabase("page").run() },
  ...LAYOUTS.map((layout): SlashItem => ({
    id: "database-" + layout, title: layout[0].toUpperCase() + layout.slice(1) + " view", hint: "Database",
    titleKey: "notes.database." + layout + "View", hintKey: "notes.kind.database", glyph: "▦", databaseIcon: layouts[layout],
    keys: ["database", "db", layout], run: (e, r) => e.chain().focus().deleteRange(r).createDatabase(layout).run(),
  })),
  { id: "kanban", title: "Kanban", hint: "A board of cards in columns, like Trello", titleKey: "notes.editor.slash.kanban", hintKey: "notes.editor.slash.kanbanHint", glyph: "▥", keys: ["kanban", "board", "trello", "columns", "tasks", "project", "sprint"], run: (e, r) => e.chain().focus().deleteRange(r).insertKanban().run() },
  { id: "portal", title: "Portal", hint: "A window onto a web file: live here, open it full", titleKey: "notes.editor.slash.portal", hintKey: "notes.editor.slash.portalHint", glyph: "◈", keys: ["portal", "web", "widget", "app", "timeline", "chart", "dashboard", "game", "interactive"], run: (e, r) => e.chain().focus().deleteRange(r).insertPortal().run() },
  { id: "html", title: "HTML", hint: "HTML that lives only in this page, sandboxed", titleKey: "notes.editor.slash.html", hintKey: "notes.editor.slash.htmlHint", glyph: "◇", keys: ["html", "embed", "iframe", "css", "custom"], run: (e, r) => e.chain().focus().deleteRange(r).insertHtmlBlock().run() },
  { id: "video", title: "Video", hint: "A file, or a YouTube or Vimeo link", titleKey: "notes.editor.embed.video", hintKey: "notes.editor.slash.videoHint", glyph: "▷", keys: ["video", "youtube", "vimeo", "movie", "mp4", "film"], run: (e, r) => e.chain().focus().deleteRange(r).insertVideo().run() },
  { id: "pdf", title: "PDF", hint: "A document you can read in the page", titleKey: "notes.editor.pdf.label", hintKey: "notes.editor.slash.pdfHint", glyph: "▤", keys: ["pdf", "document", "paper", "slides", "file"], run: (e, r) => e.chain().focus().deleteRange(r).insertPdf().run() },
  { id: "divider", title: "Divider", hint: "A line across", titleKey: "notes.editor.slash.divider", hintKey: "notes.editor.slash.dividerHint", glyph: "—", keys: ["hr", "line", "---", "separator"], shortcut: "---", run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run() },
];

const itemTitle = (i: SlashItem, translate = tr) => translate(i.titleKey, i.titleParams);

export function filterSlash(query: string): SlashItem[] {
  const q = query.toLowerCase().trim();
  if (!q) return SLASH_ITEMS;
  return SLASH_ITEMS.filter(
    (i) => itemTitle(i).toLowerCase().includes(q) || i.title.toLowerCase().includes(q) || i.keys.some((k) => k.startsWith(q)) || (!!i.databaseIcon && tr(i.hintKey).toLowerCase().startsWith(q)),
  ).sort(
    (a, b) =>
      Number(!(itemTitle(a).toLowerCase().startsWith(q) || a.title.toLowerCase().startsWith(q))) -
      Number(!(itemTitle(b).toLowerCase().startsWith(q) || b.title.toLowerCase().startsWith(q))),
  );
}

interface MenuHandle {
  key(e: KeyboardEvent): boolean;
}

function Menu({ items, onPick, handle }: { items: SlashItem[]; onPick(i: SlashItem): void; handle: React.MutableRefObject<MenuHandle | null> }) {
  const { t } = useI18n();
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const revealSelection = useRef(false);
  useEffect(() => {
    revealSelection.current = false;
    setAt(0);
    if (list.current) list.current.scrollTop = 0;
  }, [items]);
  useEffect(() => {
    if (!revealSelection.current) return;
    revealSelection.current = false;
    list.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  handle.current = {
    key(e) {
      if (!items.length) return false;
      if (e.key === "ArrowDown") {
        revealSelection.current = true;
        setAt((a) => (a + 1) % items.length);
        return true;
      }
      if (e.key === "ArrowUp") {
        revealSelection.current = true;
        setAt((a) => (a - 1 + items.length) % items.length);
        return true;
      }
      if (e.key === "Enter" || e.key === "Tab") return onPick(items[at] ?? items[0]), true;
      return false;
    },
  };
  if (!items.length) return <div className="note-slash px-3 py-2.5 text-[13px] text-muted-foreground">{t("notes.editor.slash.noMatch")}</div>;
  return (
    <div ref={list} role="listbox" aria-label={t("notes.editor.blockMenu.turnInto")} className="note-slash">
      <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-[650] tracking-wide text-muted-foreground uppercase">{t("notes.editor.slash.blocksHeader")}</div>
      {items.map((it, i) => (
        <button
          key={it.id}
          data-i={i}
          role="option"
          aria-selected={i === at}
          onMouseMove={() => {
            if (at !== i) setAt(i);
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(it);
          }}
          className={cn("flex w-full items-center gap-3 rounded-[8px] px-2 py-1.5 text-left", it.databaseIcon && "note-slash-db", i === at && "bg-accent")}
        >
          {it.databaseIcon ? (
            <>
              <it.databaseIcon size={17} className="shrink-0" />
              <span className="text-[14px]">{itemTitle(it, t)} <small> · {t(it.hintKey)}</small></span>
            </>
          ) : (
            <>
              <Thumb item={it} on={i === at} />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] leading-tight">{itemTitle(it, t)}</span>
                <span className="block truncate text-[12px] text-muted-foreground">{t(it.hintKey)}</span>
              </span>
            </>
          )}
          {it.shortcut && <kbd className="text-muted-foreground opacity-70">{it.shortcut}</kbd>}
        </button>
      ))}
    </div>
  );
}

function Thumb({ item, on }: { item: SlashItem; on: boolean }) {
  const t = slashThumb(item.id);
  if (!t) return <span className="flex size-[42px] shrink-0 items-center justify-center rounded-[9px] border bg-background font-mono text-[12px] text-muted-foreground">{item.glyph}</span>;
  const pic = (p: { base: string; accent: string }, cls: string) => (
    <span className={cls}>
      <img src={p.base} alt="" draggable={false} />
      <i style={{ maskImage: `url("${p.accent}")`, WebkitMaskImage: `url("${p.accent}")` }} />
    </span>
  );
  return (
    <span className={cn("note-slash-thumb", on && "is-on")} aria-hidden>
      {pic(t.light, "block dark:hidden")}
      {pic(t.dark, "hidden dark:block")}
    </span>
  );
}

export const SlashCommand = Extension.create({
  name: "slashCommand",
  addProseMirrorPlugins() {
    const pluginKey = new PluginKey("slashCommand");
    return [
      Suggestion<SlashItem, SlashItem>({
        editor: this.editor,
        pluginKey,
        char: "/",
        allowedPrefixes: [" "],
        // Not inside code, where / is just a character.
        allow: ({ state, range }: { state: EditorState; range: Range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }: { query: string }) => filterSlash(query),
        command: ({ editor, range, props }: { editor: Editor; range: Range; props: SlashItem }) => props.run(editor, range),
        render: () => {
          const portal = createSuggestionPortal(this.editor, pluginKey);
          const handle: { current: MenuHandle | null } = { current: null };
          let props: SuggestionProps<SlashItem, SlashItem> | null = null;
          const place = (host: HTMLDivElement) => {
            const r = props?.clientRect?.();
            if (!r) return;
            const h = host.offsetHeight || 300;
            const below = r.bottom + 6 + h < window.innerHeight;
            host.style.left = `${Math.min(r.left, window.innerWidth - host.offsetWidth - 8)}px`;
            host.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - h - 6)}px`;
          };
          const schedulePlace = (host: HTMLDivElement) => {
            requestAnimationFrame(() => {
              if (portal.host === host) place(host);
            });
          };
          const renderMenu = (p: SuggestionProps<SlashItem, SlashItem>) => (
            <Menu items={p.items} onPick={(i) => p.command(i)} handle={handle} />
          );
          return {
            onStart(p: SuggestionProps<SlashItem, SlashItem>) {
              props = p;
              portal.mount(renderMenu(p), schedulePlace);
            },
            onUpdate(p: SuggestionProps<SlashItem, SlashItem>) {
              props = p;
              portal.update(renderMenu(p), schedulePlace);
            },
            onKeyDown({ event }: { event: KeyboardEvent }) {
              if (!portal.host) return false;
              if (event.key === "Escape") {
                portal.close();
                return true;
              }
              return handle.current?.key(event) ?? false;
            },
            onExit() {
              props = null;
              handle.current = null;
              portal.close();
            },
          };
        },
      } as any),
    ];
  },
});
