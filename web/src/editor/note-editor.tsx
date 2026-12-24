// The note editor (beta): Tiptap (ProseMirror) with markdown shortcuts as you type (# heading, - list,
// [] to-do, > quote, ``` code, --- divider, **bold**, *italic*, `code`), the "/" menu, a bubble bar for a
// selection and code blocks coloured by language. The document is ProseMirror JSON, which is what's stored.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { EditorContent, NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor, useEditorState, type Editor, type JSONContent, type NodeViewProps } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import CodeBlock from "@tiptap/extension-code-block";
import TaskList from "@tiptap/extension-task-list";
import { type TaskItemOptions } from "@tiptap/extension-task-item";
import { NoteTaskItem } from "./note-task-item";
import { TodoPop } from "./note-todo";
import { ListTurn } from "./note-list-turn";
import { DividerDashes } from "./note-divider";
import Placeholder from "@tiptap/extension-placeholder";
import { ImageBar, NoteImage } from "./note-image";
import { BLOCK_BOX_WITH_HEIGHT_ATTRS, useFlexibleBlockResize } from "./note-block-resize";
import { NoteLink, type NoteLinkOptions } from "./note-link";
import { MathBlock, MathInline } from "./note-math";
import { Callout } from "./note-callout";
import { CardMark, NoteCards } from "./note-cards";
import { NoteCard } from "./note-card";
import { CanvasEmbed } from "./note-canvas";
import { Portal } from "./note-portal";
import { DatabaseEmbed } from "./note-database";
import { KanbanEmbed } from "./note-kanban";
import { NoteEmbeds } from "./note-embed";
import { FindBar, NoteFind, findShortcut } from "./note-find";
import { TableKit } from "@tiptap/extension-table";
import { Details, DetailsContent } from "@tiptap/extension-details";
import { NoteDetailsSummary, ToggleTurn } from "./note-toggle";
import FileHandler from "@tiptap/extension-file-handler";
import { api } from "@/lib/api";
import { isLocal } from "@/lib/transport";
import { downloadLocalFile } from "@/lib/local-url";
import { toast } from "sonner";
import { t as tr, useI18n } from "@/lib/i18n";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml", "image/avif"];

/** Stores pasted or dropped pictures in the collection's media and puts them in the page. */
async function insertImages(editor: Editor, files: File[], pos?: number) {
  const nodes = [];
  for (const f of files) {
    if (editor.isDestroyed || !editor.isEditable) return;
    try {
      const m = await api.uploadMedia(f);
      nodes.push({ type: "image", attrs: { src: m.url, alt: f.name.replace(/\.[^.]+$/, "") } });
    } catch (e) {
      toast.error(tr("notes.editor.common.addFileError", { name: f.name, error: (e as Error).message }));
    }
  }
  if (!nodes.length || editor.isDestroyed || !editor.isEditable) return;
  if (pos === undefined) editor.chain().focus().insertContent(nodes).run();
  else editor.chain().focus().insertContentAt(Math.min(pos, editor.state.doc.content.size), nodes).run();
}
import { Bold, Check, ChevronDown, Code, Eye, Heading2, Italic, Link2, List, ListTodo, Loader2, Pencil, Play, Redo2, Square, Strikethrough, Underline, Undo2, X } from "lucide-react";
import { isPhone } from "@/lib/device";
import { usePhoneViewport } from "@/lib/phone";
import { isNativeApp } from "@/lib/platform";
import { haptic } from "@/lib/haptics";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import katex from "katex";
import { runCode, runLanguage } from "./note-run";
import { NoteCodeHighlight } from "./note-code-highlight";
import { canonicalLanguage, isPseudocode, renderPseudocodeHtml, renderPseudocodeLineHtml, tokenizePseudocodeLine, type PseudoMathRender } from "./pseudocode";
import { NoteStyle } from "./note-style";
import { BlockHandle } from "./note-handle";
import "./note-context-menu";
import { BlockSelection } from "./note-blocksel";
import { AlignButton, BlockMenu, StyleButton } from "./note-format";
import { TableControls } from "./note-table-ui";
import { NotePresence } from "./note-presence";
import { SlashCommand, type NoteImagesDetail } from "./slash-menu";
import { languageName } from "./highlight";
import { dropEmptyText } from "../../../src/core/doc-clean.ts";
import type { NoteDoc } from "@/lib/api";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";

const renderPseudoMath: PseudoMathRender = (latex) => {
  try {
    return {
      html: katex.renderToString(latex, { displayMode: false, throwOnError: true, strict: "ignore", trust: false, maxSize: 50, maxExpand: 500 }),
      error: null,
    };
  } catch (e) {
    return {
      html: katex.renderToString(latex, { displayMode: false, throwOnError: false, strict: "ignore", trust: false }),
      error: (e as Error).message.replace(/^KaTeX parse error: /, ""),
    };
  }
};

/** A code block with its language shown in the corner; click it to change. JavaScript and Python blocks get a
 * Run button (or Ctrl/⌘+Enter inside the block) and show what the code printed under it. Pseudocode blocks
 * render numbered lines with inline KaTeX math ($...$) when unfocused and edit cleanly in place when focused. */
function CodeBlockView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const { t } = useI18n();
  const [edit, setEdit] = useState(false);
  const lang = String(node.attrs.language ?? "");
  const pseudo = isPseudocode(lang);
  const runs = pseudo ? null : runLanguage(lang);
  const run = useCodeRun();
  const code = node.textContent;
  const lines = useMemo(() => code.split("\n"), [code]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const codeSurfaceRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const nodeRef = useRef(node);
  nodeRef.current = node;
  const resize = useFlexibleBlockResize({
    editor,
    getPos,
    attrs: node.attrs,
    updateAttributes,
    editable: editor.isEditable,
    minWidth: 180,
    allowHeight: true,
    minHeight: 80,
    heightTargetRef: codeSurfaceRef,
  });

  const inspectSelection = () => {
    if (!pseudo || !editor.isEditable || typeof getPos !== "function") return { inside: false, line: 0 };
    const pos = getPos();
    if (typeof pos !== "number") return { inside: false, line: 0 };
    const cur = editor.state.doc.nodeAt(pos);
    if (!cur || cur.type.name !== "codeBlock") return { inside: false, line: 0 };
    const { from, to } = editor.state.selection;
    const start = pos + 1;
    const end = pos + cur.nodeSize - 1;
    if (from < start || to > end || !editor.isFocused) return { inside: false, line: 0 };
    const before = cur.textContent.slice(0, Math.max(0, from - start));
    return { inside: true, line: before.split("\n").length - 1 };
  };

  const [pseudoEditing, setPseudoEditing] = useState(() => inspectSelection().inside);
  const [activeLine, setActiveLine] = useState(() => inspectSelection().line);

  useEffect(() => {
    if (!pseudo) {
      setPseudoEditing(false);
      return;
    }
    const sync = () => {
      const s = inspectSelection();
      setPseudoEditing(s.inside);
      if (s.inside) setActiveLine(s.line);
    };
    const onBlur = () => {
      requestAnimationFrame(() => {
        if (!editor.isFocused && !wrapRef.current?.contains(document.activeElement)) setPseudoEditing(false);
      });
    };
    sync();
    editor.on("selectionUpdate", sync);
    editor.on("focus", sync);
    editor.on("blur", onBlur);
    editor.on("transaction", sync);
    return () => {
      editor.off("selectionUpdate", sync);
      editor.off("focus", sync);
      editor.off("blur", onBlur);
      editor.off("transaction", sync);
    };
  }, [pseudo, editor, getPos]);

  // Ctrl/⌘+Enter in this block runs it (the editor sends the event to the block holding the cursor).
  useEffect(() => {
    if (!runs) return;
    const on = (e: Event) => {
      const at = (e as CustomEvent<number>).detail;
      const pos = typeof getPos === "function" ? getPos() : -1;
      if (typeof pos === "number" && at >= pos && at <= pos + node.nodeSize) run.start(runs, node.textContent);
    };
    editor.view.dom.addEventListener("etude:run-code", on);
    return () => editor.view.dom.removeEventListener("etude:run-code", on);
  }, [runs, editor, getPos, node, run.start]);

  const rendered = useMemo(
    () => (pseudo && !pseudoEditing ? renderPseudocodeHtml(code, renderPseudoMath) : null),
    [pseudo, pseudoEditing, code],
  );

  const liveLine = useMemo(() => {
    if (!pseudo || !pseudoEditing) return null;
    const idx = Math.min(Math.max(0, activeLine), lines.length - 1);
    const toks = tokenizePseudocodeLine(lines[idx] ?? "");
    if (!toks.some((t) => t.kind === "math")) return null;
    return { index: idx, ...renderPseudocodeLineHtml(toks, renderPseudoMath) };
  }, [pseudo, pseudoEditing, activeLine, lines]);

  const openAtLine = (lineIdx: number) => {
    if (!editor.isEditable || typeof getPos !== "function") return;
    const pos = getPos();
    if (typeof pos !== "number") return;
    const cur = editor.state.doc.nodeAt(pos) ?? nodeRef.current;
    const ls = cur.textContent.split("\n");
    const target = Math.min(Math.max(0, lineIdx), ls.length - 1);
    let offset = 0;
    for (let k = 0; k < target; k++) offset += ls[k].length + 1;
    offset += ls[target].length;
    setActiveLine(target);
    setPseudoEditing(true);
    requestAnimationFrame(() => {
      editor.chain().focus().setTextSelection(pos + 1 + offset).run();
    });
  };

  const exitPseudo = () => {
    setPseudoEditing(false);
    if (typeof getPos !== "function") return void editor.commands.blur();
    const pos = getPos();
    if (typeof pos !== "number") return void editor.commands.blur();
    const cur = editor.state.doc.nodeAt(pos) ?? nodeRef.current;
    const after = pos + cur.nodeSize;
    if (after < editor.state.doc.content.size) {
      const sel = TextSelection.near(editor.state.doc.resolve(after), 1);
      if (sel.from >= after) {
        editor.view.dispatch(editor.state.tr.setSelection(sel));
        editor.view.focus();
        return;
      }
    }
    editor.commands.blur();
  };

  const codeSurfaceStyle =
    resize.displayHeight != null ? { height: `${resize.displayHeight}px` } : undefined;

  return (
    <NodeViewWrapper
      ref={(el: HTMLDivElement | null) => {
        wrapRef.current = el;
        resize.wrapRef.current = el;
      }}
      as="div"
      className={cn("note-block-wrap note-code-wrap", resize.resizing && "is-resizing")}
      data-align={resize.align}
    >
      <div
        ref={resize.frameRef}
        className={cn("note-block-frame", resize.resizing && "is-resizing")}
        style={resize.frameStyle}
      >
        <div
          ref={codeSurfaceRef}
          style={codeSurfaceStyle}
          className={cn(
            "note-code",
            runs && "is-runnable",
            pseudo && "is-pseudo",
            pseudo && !pseudoEditing && "is-preview",
            resize.displayHeight != null && "has-height",
          )}
        >
          <div className="note-code-lang" contentEditable={false}>
            {edit ? (
              <input
                autoFocus
                defaultValue={lang}
                placeholder={t("notes.editor.code.languagePlaceholder")}
                aria-label={t("notes.editor.code.languageAria")}
                onBlur={(e) => {
                  updateAttributes({ language: canonicalLanguage(e.currentTarget.value) });
                  setEdit(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "Escape") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
              />
            ) : (
              <button type="button" onClick={() => editor.isEditable && setEdit(true)}>{lang ? languageName(lang) : t("notes.editor.code.plainText")}</button>
            )}
          </div>
          {runs && (
            <div className="note-code-run" contentEditable={false}>
              {run.state.running ? (
                <button type="button" className="note-run-btn is-stop" onClick={run.stop} title={t("notes.editor.code.stop")}>
                  <Square className="size-2.5 fill-current" /> {t("notes.editor.code.stop")}
                </button>
              ) : (
                <button type="button" className="note-run-btn" onClick={() => run.start(runs, code)} disabled={!code.trim()} title={t("notes.editor.code.runTitle", { shortcut: `${MOD}+Enter` })}>
                  <Play className="size-3 fill-current" /> {t("notes.editor.code.run")}
                </button>
              )}
            </div>
          )}
          {pseudo && editor.isEditable && (
            <div className="note-code-run note-pseudo-actions" contentEditable={false}>
              {pseudoEditing ? (
                <button type="button" className="note-run-btn" onMouseDown={(e) => e.preventDefault()} onClick={exitPseudo} title={t("notes.editor.code.renderPseudocodeTitle", { shortcut: `Esc / ${MOD}+Enter` })}>
                  <Eye className="size-3" /> {t("notes.editor.code.preview")}
                </button>
              ) : (
                <button type="button" className="note-run-btn note-pseudo-edit-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => openAtLine(0)} title={t("notes.editor.code.editPseudocodeTitle")}>
                  <Pencil className="size-3" /> {t("notes.editor.common.edit")}
                </button>
              )}
            </div>
          )}
          {pseudo && !pseudoEditing && (
            <div
              ref={viewRef}
              className={cn("note-pseudo-view", !code && "is-empty")}
              contentEditable={false}
              onClick={(e) => {
                const sel = window.getSelection();
                if (sel && !sel.isCollapsed && viewRef.current?.contains(sel.anchorNode)) return;
                const row = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-line]");
                openAtLine(row ? Number(row.dataset.line) : lines.length - 1);
              }}
            >
              {code ? (
                <div className="note-pseudo-rows" dangerouslySetInnerHTML={{ __html: rendered?.html ?? "" }} />
              ) : (
                <div className="note-pseudo-rows">
                  <div className="note-pseudo-row" data-line="0">
                    <span className="note-pseudo-ln" aria-hidden="true">1</span>
                    <span className="note-pseudo-code note-pseudo-placeholder">{t("notes.editor.code.pseudocodePlaceholder")}</span>
                  </div>
                </div>
              )}
            </div>
          )}
          {pseudo ? (
            <div className="note-pseudo-edit-wrap">
              <div className="note-pseudo-gutter" contentEditable={false} aria-hidden="true">
                {lines.map((_, i) => (
                  <div key={i} className={i === activeLine && pseudoEditing ? "is-active" : undefined}>{i + 1}</div>
                ))}
              </div>
              <pre>
                <NodeViewContent<"code"> as="code" />
              </pre>
            </div>
          ) : (
            <pre>
              <NodeViewContent<"code"> as="code" />
            </pre>
          )}
          {liveLine && (
            <div className="note-pseudo-live" contentEditable={false} aria-live="polite">
              <span className="note-pseudo-ln" aria-hidden="true">{liveLine.index + 1}</span>
              <span className="note-pseudo-code" dangerouslySetInnerHTML={{ __html: liveLine.html }} />
              {liveLine.error && <span className="note-pseudo-live-err">{liveLine.error}</span>}
            </div>
          )}
          {resize.bottomHandle}
        </div>
        {runs && <RunOutput state={run.state} onClear={run.clear} />}
        {resize.sideHandles}
        {resize.badge}
      </div>
    </NodeViewWrapper>
  );
}

const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

type RunState = { running: boolean; status: string; parts: ({ kind: "text"; stream: string; text: string } | { kind: "image"; src: string })[]; done: null | { ok: boolean; ms: number } };
const IDLE: RunState = { running: false, status: "", parts: [], done: null };
const MAX_OUT = 200_000;

function useCodeRun() {
  const [state, setState] = useState<RunState>(IDLE);
  const stopRef = useRef<null | (() => void)>(null);
  const api = useMemo(
    () => ({
      start(lang: "js" | "python", code: string) {
        stopRef.current?.();
        setState({ ...IDLE, running: true });
        let size = 0;
        stopRef.current = runCode(lang, code, (e) =>
          setState((s) => {
            if (e.type === "status") return { ...s, status: e.text };
            if (e.type === "done") return { ...s, running: false, status: "", done: { ok: e.ok, ms: e.ms } };
            if (e.type === "image") return { ...s, parts: [...s.parts, { kind: "image", src: e.src }] };
            if (size > MAX_OUT) return s;
            size += e.text.length;
            const text = size > MAX_OUT ? e.text.slice(0, Math.max(0, e.text.length - (size - MAX_OUT))) + `\n${tr("notes.editor.code.outputCut")}\n` : e.text;
            const last = s.parts[s.parts.length - 1];
            if (last?.kind === "text" && last.stream === e.stream) return { ...s, parts: [...s.parts.slice(0, -1), { ...last, text: last.text + text }] };
            return { ...s, parts: [...s.parts, { kind: "text", stream: e.stream, text }] };
          }),
        );
      },
      stop() {
        stopRef.current?.();
      },
      clear() {
        stopRef.current = null;
        setState(IDLE);
      },
    }),
    [],
  );
  useEffect(() => () => stopRef.current?.(), []);
  return useMemo(() => ({ state, ...api }), [state, api]);
}

function RunOutput({ state, onClear }: { state: RunState; onClear(): void }) {
  const { t, fmtNumber } = useI18n();
  const output = state.running || state.done ? state : null;
  const outPresence = usePresence(Boolean(output), EXIT_MS.pop);
  const shown = useRetainedValue(output, outPresence.mounted);
  if (!outPresence.mounted || !shown) return null;
  const empty = !shown.parts.length;
  const duration = shown.done
    ? shown.done.ms < 1000
      ? t("notes.editor.code.durationMs", { n: fmtNumber(shown.done.ms) })
      : t("notes.editor.code.durationSeconds", { n: fmtNumber(shown.done.ms / 1000, shown.done.ms < 10_000 ? { minimumFractionDigits: 1, maximumFractionDigits: 1 } : { maximumFractionDigits: 0 }) })
    : "";
  return (
    <div className={cn("note-run-out", shown.done && !shown.done.ok && "is-error")} contentEditable={false} aria-live="polite" {...outPresence.props}>
      <div className="note-run-head">
        <span className="flex items-center gap-1.5">
          {shown.running ? <Loader2 className="size-3 animate-spin" /> : shown.done?.ok ? <Check className="size-3 text-[var(--success)]" /> : <X className="size-3 text-[var(--danger)]" />}
          {shown.running ? shown.status || t("notes.editor.code.running") : shown.done?.ok ? t("notes.editor.code.ranIn", { duration }) : t("notes.editor.code.error")}
        </span>
        {!shown.running && (
          <button type="button" onClick={onClear} className="note-run-clear" title={t("notes.editor.code.clearOutputTitle")}>
            {t("notes.editor.common.clear")}
          </button>
        )}
      </div>
      {!empty && (
        <div className="note-run-body">
          {shown.parts.map((p, i) =>
            p.kind === "image" ? <img key={i} src={p.src} alt={t("notes.editor.code.plotAlt")} className="note-run-img" /> : <div key={i} className={cn("note-run-text", p.stream === "err" && "is-err", p.stream === "result" && "is-result")}>{p.text.replace(/\n$/, "")}</div>,
          )}
        </div>
      )}
      {empty && shown.done?.ok && <div className="note-run-none">{t("notes.editor.code.noOutput")}</div>}
    </div>
  );
}

const CodeBlockWithLang = CodeBlock.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      ...BLOCK_BOX_WITH_HEIGHT_ATTRS,
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  },
}).configure({ defaultLanguage: null, enableTabIndentation: true, tabSize: 2 } as any);

function Bubble({ editor }: { editor: Editor; page?: { id: string; title: string } }) {
  const { t } = useI18n();
  const marks = useEditorState({
    editor,
    selector: ({ editor: e }) => e.state.selection.empty ? null : {
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"),
      strike: e.isActive("strike"), code: e.isActive("code"), link: e.isActive("link"),
    },
  });
  const btn = (on: boolean, label: string, run: () => void, Icon: typeof Bold) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={cn("flex size-8 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground", on && "bg-accent text-foreground")}
    >
      <Icon className="size-4" />
    </button>
  );
  return (
    <BubbleMenu
      editor={editor}
      shouldShow={({ editor: e, view, from, to }) =>
        e.isEditable &&
        view.hasFocus() &&
        !e.state.selection.empty &&
        from !== to &&
        e.state.doc.textBetween(from, to).length > 0 &&
        !e.isActive("codeBlock") &&
        !("node" in e.state.selection)
      }
      className="note-bubble"
    >
      {btn(!!marks?.bold, t("notes.editor.format.boldTitle", { shortcut: "Ctrl+B" }), () => editor.chain().focus().toggleBold().run(), Bold)}
      {btn(!!marks?.italic, t("notes.editor.format.italicTitle", { shortcut: "Ctrl+I" }), () => editor.chain().focus().toggleItalic().run(), Italic)}
      {btn(!!marks?.underline, t("notes.editor.format.underlineTitle", { shortcut: "Ctrl+U" }), () => editor.chain().focus().toggleUnderline().run(), Underline)}
      {btn(!!marks?.strike, t("notes.editor.format.strikethrough"), () => editor.chain().focus().toggleStrike().run(), Strikethrough)}
      {btn(!!marks?.code, t("notes.editor.format.inlineCodeTitle", { shortcut: "Ctrl+E" }), () => editor.chain().focus().toggleCode().run(), Code)}
      {btn(!!marks?.link, t("notes.editor.format.link"), () => {
        if (editor.isActive("link")) return void editor.chain().focus().unsetLink().run();
        const href = window.prompt(t("notes.editor.format.linkPrompt"), "https://");
        if (href && href !== "https://") editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
      }, Link2)}
      <span className="mx-0.5 my-1.5 w-px bg-border" aria-hidden />
      <StyleButton editor={editor} />
      <AlignButton editor={editor} />
    </BubbleMenu>
  );
}

/** Over a row of columns you're in: add or remove a column, or back to one. */
function ColumnsBar({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const b = (label: string, run: () => boolean) => (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={run} className="h-8 rounded-[7px] px-2 text-[12.5px] text-muted-foreground hover:bg-accent hover:text-foreground">
      {label}
    </button>
  );
  return (
    <BubbleMenu
      editor={editor}
      pluginKey="columnsBar"
      shouldShow={({ editor: e, view }) => e.isEditable && view.hasFocus() && e.isActive("columns") && e.state.selection.empty}
      options={{ placement: "top" }}
      getReferencedVirtualElement={() => {
        const { $from } = editor.state.selection;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === "columns") {
            const el = editor.view.nodeDOM($from.before(d)) as HTMLElement | null;
            if (el) return { getBoundingClientRect: () => el.getBoundingClientRect(), getClientRects: () => el.getClientRects() } as any;
          }
        }
        return null;
      }}
      className="note-bubble"
    >
      {b(t("notes.editor.columns.add"), () => editor.chain().focus().addColumn().run())}
      {b(t("notes.editor.columns.remove"), () => editor.chain().focus().removeColumn().run())}
      {b(t("notes.editor.columns.unwrap"), () => editor.chain().focus().unwrapColumns().run())}
    </BubbleMenu>
  );
}

export interface NoteEditorHandle {
  appendLecture(blocks: Record<string, unknown>[]): void;
  focusStart(): void;
  /** The cursor at the end, on a new line when the page ends in a block you can't type after. */
  focusEnd(): void;
  /** The page as it is in the editor now. */
  json(): NoteDoc;
  /** A saved page in the form the editor writes it, so it compares block by block with json(). */
  normalize(doc: NoteDoc): NoteDoc;
  /** Puts a newer page in without a save of its own: only the blocks that differ change, so the cursor stays where it was. */
  replace(doc: NoteDoc): void;
  /** Opens the find bar (with Replace for "replace"). */
  find(mode: "find" | "replace"): void;
}

/** The page editor typed in last, for Ctrl/⌘+F pressed while nothing on a page has the focus. */
let lastFocused: Editor | null = null;

// Chrome can deliver the next key before selectionchange after a click, Home/End or an arrow.
// Split and join commands use the editor state, so a stale caret edits the previous line.
function syncParagraphCaret(view: EditorView) {
  const { selection, doc } = view.state;
  if (view.composing || !view.hasFocus() || !(selection instanceof TextSelection) || !selection.empty) return;
  const dom = view.dom.ownerDocument.getSelection();
  if (!dom?.isCollapsed || !dom.focusNode || !view.dom.contains(dom.focusNode)) return;
  const node = dom.focusNode;
  const paragraph = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  if (paragraph?.nodeName !== "P" || paragraph.parentNode !== view.dom) return;
  const pos = view.posAtDOM(node, dom.focusOffset);
  if (pos === selection.head || pos < 0 || pos > doc.content.size) return;
  const target = doc.resolve(pos);
  if (target.parent.type.name !== "paragraph" || target.parent.textContent !== paragraph.textContent) return;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, pos)));
}

function focusEnd(editor: Editor) {
  if (!editor.isEditable) return;
  // Like Notion: the cursor goes to an empty line at the end, made when the last block has something in it.
  // Focus at once (Tiptap's focus command waits a frame, and the first key typed would be lost).
  const end = editor.state.doc.lastChild;
  if (!end || end.type.name !== "paragraph" || end.content.size > 0) editor.commands.insertContentAt(editor.state.doc.content.size, { type: "paragraph" });
  editor.view.focus();
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  editor.commands.scrollIntoView();
}

/** NoteTaskItem without TipTap's forced `.focus()` on checkbox click: ticking a to-do never summons the iOS keyboard
 *  or jumps the viewport, and works seamlessly in Reading mode (while still blocked on view-only shared notes). */
const EtudeTaskItem = NoteTaskItem.extend<TaskItemOptions & { canToggle: () => boolean }>({
  addOptions() {
    return {
      ...this.parent?.(),
      nested: false,
      HTMLAttributes: {},
      taskListTypeName: "taskList",
      canToggle: () => true,
    };
  },
  addNodeView() {
    return ({ node, HTMLAttributes, getPos, editor }) => {
      const listItem = document.createElement("li");
      const checkboxWrapper = document.createElement("label");
      const checkboxStyler = document.createElement("span");
      const checkbox = document.createElement("input");
      const content = document.createElement("div");

      checkboxStyler.style.cssText =
        "position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;";
      const isPartial = (attrs: Record<string, unknown> | undefined) => !attrs?.checked && !!attrs?.partial;
      const updateA11y = (cur: typeof node) => {
        const partial = isPartial(cur.attrs);
        const label = `To-do item: ${cur.textContent || "empty"}`;
        checkbox.setAttribute("aria-label", label);
        checkbox.setAttribute("aria-checked", cur.attrs.checked ? "true" : partial ? "mixed" : "false");
        checkboxStyler.textContent = label;
      };
      const syncState = (cur: typeof node) => {
        const checked = !!cur.attrs.checked;
        const partial = isPartial(cur.attrs);
        listItem.dataset.checked = String(checked);
        if (partial) listItem.dataset.partial = "true";
        else delete listItem.dataset.partial;
        checkbox.checked = checked;
        checkbox.indeterminate = partial;
        updateA11y(cur);
      };

      checkboxWrapper.contentEditable = "false";
      checkbox.type = "checkbox";
      checkbox.tabIndex = -1;
      checkbox.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      checkboxWrapper.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      const togglePartial = () => {
        if (!this.options.canToggle() || typeof getPos !== "function") return;
        const position = getPos();
        if (typeof position !== "number") return;
        const currentNode = editor.state.doc.nodeAt(position);
        if (!currentNode || currentNode.type.name !== this.name) return;
        const tr = editor.state.tr.setNodeMarkup(position, undefined, {
          ...currentNode.attrs,
          checked: false,
          partial: !isPartial(currentNode.attrs),
        });
        editor.view.dispatch(tr);
      };
      checkbox.addEventListener("click", (event) => {
        if (!event.altKey) return;
        event.preventDefault();
        togglePartial();
      });
      checkbox.addEventListener("contextmenu", (event) => {
        if (!this.options.canToggle()) return;
        event.preventDefault();
        togglePartial();
      });
      checkbox.addEventListener("change", (event) => {
        const target = event.target as HTMLInputElement;
        const checked = target.checked;
        if (!this.options.canToggle()) {
          syncState(current);
          return;
        }
        if (typeof getPos === "function") {
          const position = getPos();
          if (typeof position === "number") {
            const currentNode = editor.state.doc.nodeAt(position);
            if (currentNode && currentNode.type.name === this.name) {
              const tr = editor.state.tr.setNodeMarkup(position, undefined, {
                ...currentNode.attrs,
                checked,
                partial: false,
              });
              editor.view.dispatch(tr);
              return;
            }
          }
        }
        syncState(current);
      });

      Object.entries(this.options.HTMLAttributes).forEach(([k, v]) => {
        if (v !== undefined && v !== null) listItem.setAttribute(k, String(v));
      });
      checkboxWrapper.append(checkbox, checkboxStyler);
      listItem.append(checkboxWrapper, content);
      Object.entries(HTMLAttributes).forEach(([k, v]) => {
        listItem.setAttribute(k, v);
      });
      let current = node;
      syncState(current);

      let prevAttrs = new Set(Object.keys(HTMLAttributes));
      return {
        dom: listItem,
        contentDOM: content,
        update: (updatedNode) => {
          if (updatedNode.type !== this.type) return false;
          current = updatedNode;
          const nextAttrs = editor.extensionManager.attributes.reduce<Record<string, string>>((acc, attr) => {
            if (attr.type === this.name && attr.attribute.renderHTML) {
              const rendered = attr.attribute.renderHTML(updatedNode.attrs);
              if (rendered) Object.assign(acc, rendered);
            }
            return acc;
          }, {});
          const staticAttrs = this.options.HTMLAttributes;
          for (const k of prevAttrs) {
            if (!(k in nextAttrs) && !(k in staticAttrs)) listItem.removeAttribute(k);
          }
          for (const [k, v] of Object.entries(nextAttrs)) {
            if (v !== undefined && v !== null) listItem.setAttribute(k, String(v));
          }
          prevAttrs = new Set(Object.keys(nextAttrs));
          syncState(current);
          return true;
        },
      };
    };
  },
});

/** Marks a change that came from a save made somewhere else: it's shown, not saved again. */
const EXTERNAL = "etude-external";

export function NoteEditor({ doc, onChange, onChangeLazy, editorRef, onEscapeUp, onSubmit, placeholder, links, page, editable = true, allowTodoToggle, shared = false, findDock }: {
  /** Where the find bar goes (the page's top right). Without it the editor has no find. */
  findDock?: React.RefObject<HTMLElement | null>;
  /** In a shared folder: others' cursors show here and this one's goes to them. */
  shared?: boolean;
  doc: NoteDoc;
  /** False for reading mode or view-only shared pages: nothing types into it. */
  editable?: boolean;
  /** Whether to-do checkboxes can still be toggled (true in Reading mode on your own notes; false on view-only shares). */
  allowTodoToggle?: boolean;
  /** The page being edited, for making cards from it. */
  page?: { id: string; title: string };
  /** Where [[links]] find, make and open pages. */
  links: NoteLinkOptions;
  onChange?(doc: NoteDoc): void;
  /** Deferred serialization callback: receives a memoized getter backed by the immutable ProseMirror doc so typing skips eager getJSON(). */
  onChangeLazy?(getDoc: () => NoteDoc): void;
  editorRef?: React.MutableRefObject<NoteEditorHandle | null>;
  /** ArrowUp at the very start of the page: back to the title. */
  onEscapeUp?(): void;
  /** Ctrl/⌘+Enter outside runnable/pseudocode code blocks. */
  onSubmit?(): void;
  /** Overrides the default empty-paragraph placeholder when set. */
  placeholder?: string;
}) {
  const { t, locale } = useI18n();
  const change = useRef(onChange);
  change.current = onChange;
  const changeLazy = useRef(onChangeLazy);
  changeLazy.current = onChangeLazy;
  const pageRef = useRef(page);
  pageRef.current = page;
  const sharedRef = useRef(shared);
  sharedRef.current = shared;
  const linkRef = useRef(links);
  linkRef.current = links;
  const up = useRef(onEscapeUp);
  up.current = onEscapeUp;
  const allowTodoRef = useRef(allowTodoToggle ?? editable);
  allowTodoRef.current = allowTodoToggle ?? editable;
  const submit = useRef(onSubmit);
  submit.current = onSubmit;
  const placeholderRef = useRef(placeholder);
  placeholderRef.current = placeholder;
  const editor = useEditor({
    editable,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        codeBlock: false,
        link: { openOnClick: true, autolink: true, HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" } },
      }),
      CodeBlockWithLang,
      TaskList,
      EtudeTaskItem.configure({ nested: true, canToggle: () => allowTodoRef.current }),
      TodoPop,
      ListTurn,
      DividerDashes,
      Placeholder.configure({
        includeChildren: false,
        placeholder: ({ node }) =>
          node.type.name === "heading"
            ? tr("notes.editor.block.heading", { level: node.attrs.level })
            : node.type.name === "detailsSummary"
              ? node.attrs.level
                ? tr("notes.editor.block.toggleHeading", { level: node.attrs.level })
                : tr("notes.editor.block.toggle")
              : node.type.name === "paragraph"
                ? (placeholderRef.current ?? tr("notes.editor.placeholder.paragraph"))
                : "",
      }),
      NoteCodeHighlight,
      ...NoteStyle,
      BlockHandle,
      BlockSelection,
      SlashCommand,
      MathInline,
      MathBlock,
      NoteCards,
      CardMark,
      NoteCard.configure({ page: () => pageRef.current ?? null }),
      CanvasEmbed.configure({ page: () => pageRef.current ?? null }),
      Portal.configure({ page: () => pageRef.current ?? null }),
      DatabaseEmbed.configure({
        page: () => pageRef.current ?? null,
        links: () => linkRef.current ?? null,
        renderEditor: (p) => <NoteEditor {...p} />,
      }),
      KanbanEmbed.configure({
        page: () => pageRef.current ?? null,
        links: () => linkRef.current ?? null,
        renderEditor: (p) => <NoteEditor {...p} />,
      }),
      ...NoteEmbeds,
      NoteFind,
      Callout,
      TableKit.configure({ table: { resizable: true, cellMinWidth: 80 } }),
      Details.configure({ persist: true, HTMLAttributes: { class: "note-toggle" } }),
      ToggleTurn,
      // Enter on a toggle's title opens it and goes into its content, like Notion.
      NoteDetailsSummary.extend({
        addKeyboardShortcuts() {
          return {
            Enter: ({ editor: e }) => {
              const { $from } = e.state.selection;
              if ($from.parent.type.name !== "detailsSummary") return false;
              const details = $from.node($from.depth - 1);
              const at = $from.before($from.depth - 1);
              const contentPos = at + 1 + $from.parent.nodeSize;
              const content = details.child(1);
              if (!details.attrs.open) e.commands.command(({ tr }) => (tr.setNodeMarkup(at, undefined, { ...details.attrs, open: true }), true));
              const dom = e.view.nodeDOM(at) as HTMLElement | null;
              dom?.classList.add("is-open");
              if (content.firstChild?.type.name === "paragraph" && content.firstChild.content.size === 0) return e.commands.setTextSelection(contentPos + 2);
              return e.chain().insertContentAt(contentPos + 1, { type: "paragraph" }).setTextSelection(contentPos + 2).run();
            },
          };
        },
      }),
      DetailsContent,
      FileHandler.configure({
        allowedMimeTypes: IMAGE_TYPES,
        onPaste: (e: Editor, files: File[]) => void insertImages(e, files),
        onDrop: (e: Editor, files: File[], pos: number) => void insertImages(e, files, pos),
      }),
      NoteImage,
      NotePresence.configure({ page: () => (sharedRef.current ? (pageRef.current ?? null) : null) }),
      NoteLink.configure({
        pages: (q: string) => linkRef.current.pages(q),
        create: (t: string) => linkRef.current.create(t),
        open: (id: string) => linkRef.current.open(id),
        titleOf: (id: string) => linkRef.current.titleOf(id),
      }),
    ],
    content: dropEmptyText(doc) as JSONContent,
    editorProps: {
      // No spellcheck, autocorrect or auto-capitals: notes are full of code, formulas and names they'd "fix".
      attributes: { class: "note-prose", "aria-label": tr("notes.editor.pageAria"), spellcheck: "false", autocorrect: "off", autocapitalize: "off" },
      handleClick(_view, _pos, event) {
        if (!isLocal()) return false;
        const link = (event.target as Element | null)?.closest("a");
        const path = link?.getAttribute("href");
        if (!path || !/^\/media\/files\/[a-f0-9]{64}\.[a-z0-9]{1,10}$/.test(path)) return false;
        event.preventDefault();
        const ext = path.slice(path.lastIndexOf("."));
        const label = link?.textContent?.trim() || path.slice(path.lastIndexOf("/") + 1);
        downloadLocalFile(path, label.toLowerCase().endsWith(ext) ? label : label + ext);
        return true;
      },
      handleKeyDown(view, e) {
        if (!e.isComposing && (e.key === "Enter" || e.key === "Backspace" || e.key === "Delete")) syncParagraphCaret(view);
        // A selected canvas block is never replaced by typing: only Delete/Backspace/arrows/Enter act on it.
        const sel = view.state.selection;
        if (sel instanceof NodeSelection && sel.node.type.name === "canvasEmbed" && e.key.length === 1 && !e.ctrlKey && !e.metaKey) return true;
        // A key pressed while drawing in an embedded canvas is the board's, never the page's.
        if ((e.target as HTMLElement | null)?.closest?.(".note-canvas-board") || document.activeElement?.closest?.(".note-canvas-board")) return true;
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          const { $from } = view.state.selection;
          if ($from.parent.type.name === "codeBlock" && runLanguage($from.parent.attrs.language)) {
            view.dom.dispatchEvent(new CustomEvent("etude:run-code", { detail: $from.pos }));
            return true;
          }
          if ($from.parent.type.name === "codeBlock" && isPseudocode($from.parent.attrs.language)) {
            const after = $from.after();
            if (after < view.state.doc.content.size) {
              const sel = TextSelection.near(view.state.doc.resolve(after), 1);
              if (sel.from >= after) {
                view.dispatch(view.state.tr.setSelection(sel));
                return true;
              }
            }
            (view.dom as HTMLElement).blur();
            return true;
          }
          if (submit.current) {
            e.preventDefault();
            submit.current();
            return true;
          }
        }
        if (e.key === "Escape") {
          const { $from } = view.state.selection;
          if ($from.parent.type.name === "codeBlock" && isPseudocode($from.parent.attrs.language)) {
            const after = $from.after();
            if (after < view.state.doc.content.size) {
              const sel = TextSelection.near(view.state.doc.resolve(after), 1);
              if (sel.from >= after) {
                view.dispatch(view.state.tr.setSelection(sel));
                return true;
              }
            }
            (view.dom as HTMLElement).blur();
            return true;
          }
        }
        if (e.key === "ArrowDown" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && view.state.selection.empty) {
          const { $from } = view.state.selection;
          if ($from.depth === 1 && view.endOfTextblock("down")) {
            const afterPos = $from.after(1);
            const next = view.state.doc.nodeAt(afterPos);
            if (next?.type.name === "codeBlock" && isPseudocode(next.attrs.language)) {
              e.preventDefault();
              view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, afterPos + 1)).scrollIntoView());
              return true;
            }
          }
        }
        if (e.key === "ArrowUp" && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && view.state.selection.empty) {
          const { $from } = view.state.selection;
          if ($from.depth === 1 && view.endOfTextblock("up")) {
            const beforePos = $from.before(1);
            if (beforePos > 0) {
              const prev = view.state.doc.resolve(beforePos).nodeBefore;
              if (prev?.type.name === "codeBlock" && isPseudocode(prev.attrs.language)) {
                e.preventDefault();
                view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, beforePos - 1)).scrollIntoView());
                return true;
              }
            }
          }
        }
        if (e.key === "ArrowUp" && view.state.selection.from <= 1 && up.current) {
          up.current();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: e, transaction }) => {
      if (transaction.getMeta(EXTERNAL)) return;
      if (changeLazy.current) {
        const pmDoc = e.state.doc;
        let cached: NoteDoc | null = null;
        changeLazy.current(() => (cached ??= pmDoc.toJSON() as NoteDoc));
      } else {
        change.current?.(e.getJSON() as NoteDoc);
      }
    },
  });
  // "/" → Image picks files outside the editor; only the editor that opened the picker inserts them.
  useEffect(() => {
    if (!editor) return;
    const h = (ev: Event) => {
      const detail = (ev as CustomEvent<NoteImagesDetail>).detail;
      if (!detail || detail.editor !== editor || !editor.isEditable || editor.isDestroyed) return;
      void insertImages(editor, detail.files);
    };
    window.addEventListener("etude:note-images", h);
    return () => window.removeEventListener("etude:note-images", h);
  }, [editor]);
  useEffect(() => {
    if (!editorRef) return;
    // Focus at once (Tiptap's focus command waits a frame, and keys typed right after Enter in the title would land there).
    editorRef.current = {
      appendLecture(blocks) {
        if (!editor.isEditable || editor.isDestroyed) throw new Error(t("notes.lecture.changed"));
        const nodes = blocks.map(block => editor.schema.nodeFromJSON(block));
        const tr = editor.state.tr.insert(editor.state.doc.content.size, nodes);
        tr.doc.check();
        editor.view.dispatch(tr);
      },
      focusStart: () => {
        if (!editor) return;
        editor.view.focus();
        editor.commands.setTextSelection(1);
      },
      focusEnd: () => editor && focusEnd(editor),
      json: () => editor.getJSON() as NoteDoc,
      normalize: (d) => editor.schema.nodeFromJSON(dropEmptyText(d)).toJSON() as NoteDoc,
      replace: (d) => {
        const next = editor.schema.nodeFromJSON(dropEmptyText(d));
        const cur = editor.state.doc;
        const start = cur.content.findDiffStart(next.content);
        if (start == null) return;
        const end = cur.content.findDiffEnd(next.content)!;
        // Overlapping ends (a repeated block) would cross over; keep them in order.
        let a = end.a;
        let b = end.b;
        if (a < start) b += start - a, a = start;
        if (b < start) a += start - b, b = start;
        const tr = editor.state.tr.replace(start, a, next.slice(start, b)).setMeta(EXTERNAL, true).setMeta("addToHistory", false);
        editor.view.dispatch(tr);
      },
      find: (mode) => findDock && setFind({ mode, ask: ++findAsk.current }),
    };
    return () => void (editorRef.current = null);
  }, [editor, editorRef]);
  const findAsk = useRef(0);
  const [find, setFind] = useState<{ mode: "find" | "replace"; ask: number } | null>(null);
  // Ctrl/⌘+F and Ctrl+H: from anywhere on this page, or from outside any page when this was the page typed in last.
  useEffect(() => {
    if (!editor || !findDock) return;
    const focus = () => void (lastFocused = editor);
    editor.on("focus", focus);
    if (!lastFocused || lastFocused.isDestroyed) lastFocused = editor;
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const mode = findShortcut(e);
      if (!mode) return;
      const page = findDock.current?.parentElement;
      const a = document.activeElement as HTMLElement | null;
      const mine = !!a && !!page?.contains(a);
      const elsewhere = !!a?.closest?.(".note-page, input, textarea, [contenteditable='true'], [role='dialog'], .cm-editor");
      if (!mine && (elsewhere || lastFocused !== editor || !editor.view.dom.isConnected || !(editor.view.dom as HTMLElement).offsetParent)) return;
      e.preventDefault();
      setFind({ mode, ask: ++findAsk.current });
    };
    window.addEventListener("keydown", key);
    return () => {
      editor.off("focus", focus);
      if (lastFocused === editor) lastFocused = null;
      window.removeEventListener("keydown", key);
    };
  }, [editor, findDock]);
  // The role can change while the page is open (the owner made you a viewer, or an editor).
  useEffect(() => {
    if (editor && editor.isEditable !== editable) {
      editor.setEditable(editable, false);
      if (!editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta(EXTERNAL, true).setMeta("addToHistory", false));
      }
    }
  }, [editor, editable]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dom.setAttribute("aria-label", t("notes.editor.pageAria"));
    editor.view.dispatch(editor.state.tr.setMeta(EXTERNAL, true).setMeta("addToHistory", false));
  }, [editor, locale, t]);
  if (!editor) return null;
  return (
    <>
      <Bubble editor={editor} page={page} />
      <ImageBar editor={editor} />
      {editable && <TableControls editor={editor} />}
      <ColumnsBar editor={editor} />
      <BlockMenu editor={editor} />
      {editable && isPhone() && <PhoneNoteKeyboardBar editor={editor} />}
      {findDock?.current && (
        <FindBar
          open={Boolean(find)}
          editor={editor}
          dock={findDock.current}
          mode={find?.mode ?? "find"}
          ask={find?.ask ?? 0}
          onClose={() => setFind(null)}
        />
      )}
      <EditorContent
        editor={editor}
        className="note-editor"
        onMouseDown={(e) => {
          if (!editor.isEditable) return;
          // A click in the empty space under the last block puts the cursor at the end (a new line when the
          // page ends in something you can't type after, like code or a picture), the way Notion does.
          const prose = editor.view.dom as HTMLElement;
          const last = prose.lastElementChild as HTMLElement | null;
          if (e.target !== prose && e.target !== e.currentTarget) return;
          if (last && e.clientY < last.getBoundingClientRect().bottom) return;
          e.preventDefault();
          focusEnd(editor);
        }}
      />
    </>
  );
}

/** Phone only: floating glass formatting + keyboard-dismiss ("Done") bar pinned above the iOS keyboard while editing a note. */
function PhoneNoteKeyboardBar({ editor }: { editor: Editor }) {
  const [focusKind, setFocusKind] = useState<"none" | "title" | "body">("none");
  const [, tick] = useState(0);
  const nativeApp = isNativeApp();
  const vp = usePhoneViewport(focusKind !== "none" && !nativeApp);

  useEffect(() => {
    const syncFocus = () => {
      const a = document.activeElement as HTMLElement | null;
      if (!a) return setFocusKind("none");
      if (editor.view.dom.contains(a) || a === editor.view.dom) return setFocusKind("body");
      if (a.classList.contains("note-title") && a.closest(".note-page")?.contains(editor.view.dom)) return setFocusKind("title");
      setFocusKind("none");
    };
    const onBlur = () => requestAnimationFrame(syncFocus);
    const onTx = () => tick((n) => n + 1);
    document.addEventListener("focusin", syncFocus, true);
    document.addEventListener("focusout", onBlur, true);
    editor.on("selectionUpdate", onTx);
    editor.on("transaction", onTx);
    syncFocus();
    return () => {
      document.removeEventListener("focusin", syncFocus, true);
      document.removeEventListener("focusout", onBlur, true);
      editor.off("selectionUpdate", onTx);
      editor.off("transaction", onTx);
    };
  }, [editor]);

  if (focusKind === "none" || typeof document === "undefined") return null;

  const dismiss = () => {
    haptic("light");
    editor.commands.blur();
    (document.activeElement as HTMLElement | null)?.blur?.();
    setFocusKind("none");
  };

  const keepFocus = (e: React.PointerEvent) => e.preventDefault();
  const run = (fn: () => void) => {
    haptic("light");
    fn();
  };

  const bottomOffset = !nativeApp && vp.keyboardOpen ? Math.max(0, window.innerHeight - (vp.top + vp.height)) : 0;

  return createPortal(
    <div
      data-note-kbd-bar
      data-above-keyboard
      style={bottomOffset > 0 ? { bottom: bottomOffset } : undefined}
      className="m-note-kbd-bar fixed inset-x-0 bottom-0 z-50 px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] desktop:hidden"
    >
      <div className="m-glass-pill flex h-11 items-center gap-1 rounded-full px-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          {focusKind === "body" ? (
            <>
              <button
                type="button"
                aria-label={tr("shell.context.bold")}
                aria-pressed={editor.isActive("bold")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleBold().run())}
                className={cn("m-kbd-tool", editor.isActive("bold") && "is-on")}
              >
                <Bold className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("shell.context.italic")}
                aria-pressed={editor.isActive("italic")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleItalic().run())}
                className={cn("m-kbd-tool", editor.isActive("italic") && "is-on")}
              >
                <Italic className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.block.heading", { level: 2 })}
                aria-pressed={editor.isActive("heading")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleHeading({ level: 2 }).run())}
                className={cn("m-kbd-tool", editor.isActive("heading") && "is-on")}
              >
                <Heading2 className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.block.bulletList")}
                aria-pressed={editor.isActive("bulletList")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleBulletList().run())}
                className={cn("m-kbd-tool", editor.isActive("bulletList") && "is-on")}
              >
                <List className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.block.todoList")}
                aria-pressed={editor.isActive("taskList")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleTaskList().run())}
                className={cn("m-kbd-tool", editor.isActive("taskList") && "is-on")}
              >
                <ListTodo className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.block.code")}
                aria-pressed={editor.isActive("code")}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().toggleCode().run())}
                className={cn("m-kbd-tool", editor.isActive("code") && "is-on")}
              >
                <Code className="size-[17px]" />
              </button>
              <button
                type="button"
                aria-label={tr("notes.editor.common.undo")}
                disabled={!editor.can().undo()}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().undo().run())}
                className="m-kbd-tool disabled:opacity-30"
              >
                <Undo2 className="size-[16px]" />
              </button>
              <button
                type="button"
                aria-label={tr("editor.occlusion.redoAria")}
                disabled={!editor.can().redo()}
                onPointerDown={keepFocus}
                onClick={() => run(() => editor.chain().focus().redo().run())}
                className="m-kbd-tool disabled:opacity-30"
              >
                <Redo2 className="size-[16px]" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onPointerDown={keepFocus}
              onClick={() => {
                haptic("light");
                editor.view.focus();
                editor.commands.setTextSelection(1);
              }}
              className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13.5px] font-medium text-muted-foreground active:bg-foreground/10 active:text-foreground"
            >
              {tr("notes.phone.editBody")}
            </button>
          )}
        </div>
        <span className="h-5 w-px shrink-0 bg-border/80" aria-hidden />
        <button
          type="button"
          aria-label={tr("study.hideKeyboard")}
          onPointerDown={keepFocus}
          onClick={dismiss}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-foreground/12 px-3 text-[13.5px] font-semibold text-foreground transition-transform active:scale-95"
        >
          <span>{tr("notes.editor.common.done")}</span>
          <ChevronDown className="size-4" strokeWidth={2.2} />
        </button>
      </div>
    </div>,
    document.body,
  );
}
