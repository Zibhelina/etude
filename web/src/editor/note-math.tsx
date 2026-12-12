// Equations in notes, rendered with the app's KaTeX: inline ($x^2$) and block ($$ on its own line).
// Typing $…$ makes an inline equation; $$ then Enter, or "/" → Equation, makes a block. Clicking an
// equation opens its LaTeX with a live preview; Enter (Shift+Enter in a block) or clicking away closes it.
import { InputRule, Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useEffect, useMemo, useRef, useState } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { BLOCK_BOX_ATTRS, useFlexibleBlockResize } from "./note-block-resize";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    noteMath: {
      insertInlineMath: (latex?: string) => ReturnType;
      insertBlockMath: (latex?: string) => ReturnType;
    };
  }
}

function render(latex: string, display: boolean): { html: string; error: string | null } {
  try {
    return { html: katex.renderToString(latex || "\\square", { displayMode: display, throwOnError: true, strict: "ignore", trust: false, maxSize: 50, maxExpand: 500 }), error: null };
  } catch (e) {
    return { html: katex.renderToString(latex || "\\square", { displayMode: display, throwOnError: false, strict: "ignore", trust: false }), error: (e as Error).message.replace(/^KaTeX parse error: /, "") };
  }
}

function MathView({ node, updateAttributes, selected, editor, getPos, deleteNode }: NodeViewProps) {
  const { t } = useI18n();
  const editable = editor.isEditable;
  const block = node.type.name === "mathBlock";
  const latex = String(node.attrs.latex ?? "");
  const [editing, setEditing] = useState(() => editable && !latex);
  const [draft, setDraft] = useState(latex);
  const box = useRef<HTMLTextAreaElement>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const editPresence = usePresence(Boolean(editing && editable), block ? 0 : EXIT_MS.pop);
  useEffect(() => setDraft(latex), [latex]);
  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);
  useEffect(() => {
    if (editing && editable) {
      const raf = requestAnimationFrame(() => {
        box.current?.focus();
        box.current?.setSelectionRange(box.current.value.length, box.current.value.length);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [editing, editable]);
  const shown = useMemo(() => render(editing && editable ? draft : latex, block), [editing, editable, draft, latex, block]);
  const done = (move: "after" | "stay" = "after") => {
    if (!editingRef.current) return;
    editingRef.current = false;
    if (!editor.isEditable) {
      setEditing(false);
      return;
    }
    if (!draft.trim()) {
      deleteNode();
      editor.commands.focus();
      return;
    }
    updateAttributes({ latex: draft });
    setEditing(false);
    if (move === "after" && typeof getPos === "function") {
      const pos = getPos();
      if (typeof pos === "number") editor.chain().focus().setTextSelection(pos + node.nodeSize).run();
    }
  };
  return (
    <NodeViewWrapper as={block ? "div" : "span"} className={cn(block ? "note-math-block" : "note-math-inline", (selected || editing) && "is-on")} data-latex={latex}>
      <span
        className={cn("note-math-out", shown.error && editing && "has-error")}
        contentEditable={false}
        onMouseDown={(e) => {
          if (!editor.isEditable) return;
          e.preventDefault();
          editingRef.current = true;
          setEditing(true);
        }}
        dangerouslySetInnerHTML={{ __html: shown.html }}
      />
      {editPresence.mounted && (
        <span className="note-math-edit" contentEditable={false} {...editPresence.props}>
          <textarea
            ref={box}
            value={draft}
            rows={block ? Math.min(8, Math.max(2, draft.split("\n").length)) : 1}
            spellCheck={false}
            placeholder={block ? "\\int_0^1 x^2 \\, dx" : "x^2"}
            aria-label="LaTeX"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => done("stay")}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape" || (e.key === "Enter" && (!block || !e.shiftKey) && !(block && e.altKey))) {
                if (block && e.key === "Enter" && e.shiftKey) return;
                e.preventDefault();
                done();
              }
            }}
          />
          <span className="note-math-hint">{shown.error ? <span className="text-[var(--danger)]">{shown.error}</span> : block ? t("notes.editor.math.blockHint", { enter: "Enter", shiftEnter: "Shift+Enter" }) : t("notes.editor.math.inlineHint", { enter: "Enter" })}</span>
        </span>
      )}
    </NodeViewWrapper>
  );
}

function MathBlockView(props: NodeViewProps) {
  const { node, updateAttributes, selected, editor, getPos, deleteNode } = props;
  const { t } = useI18n();
  const editable = editor.isEditable;
  const latex = String(node.attrs.latex ?? "");
  const [editing, setEditing] = useState(() => editable && !latex);
  const [draft, setDraft] = useState(latex);
  const box = useRef<HTMLTextAreaElement>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const editPresence = usePresence(Boolean(editing && editable), 0);
  const resize = useFlexibleBlockResize({
    editor,
    getPos,
    attrs: node.attrs,
    updateAttributes,
    editable,
    minWidth: 160,
  });

  useEffect(() => setDraft(latex), [latex]);
  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);
  useEffect(() => {
    if (editing && editable) {
      const raf = requestAnimationFrame(() => {
        box.current?.focus();
        box.current?.setSelectionRange(box.current.value.length, box.current.value.length);
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [editing, editable]);

  const shown = useMemo(() => render(editing && editable ? draft : latex, true), [editing, editable, draft, latex]);
  const done = (move: "after" | "stay" = "after") => {
    if (!editingRef.current) return;
    editingRef.current = false;
    if (!editor.isEditable) {
      setEditing(false);
      return;
    }
    if (!draft.trim()) {
      deleteNode();
      editor.commands.focus();
      return;
    }
    updateAttributes({ latex: draft });
    setEditing(false);
    if (move === "after" && typeof getPos === "function") {
      const pos = getPos();
      if (typeof pos === "number") editor.chain().focus().setTextSelection(pos + node.nodeSize).run();
    }
  };

  return (
    <NodeViewWrapper
      ref={resize.wrapRef}
      as="div"
      className={cn("note-block-wrap note-math-block", (selected || editing) && "is-on", resize.resizing && "is-resizing")}
      data-align={resize.align}
      data-latex={latex}
    >
      <div
        ref={resize.frameRef}
        className={cn("note-block-frame note-math-frame", (selected || editing) && "is-on", resize.resizing && "is-resizing")}
        style={resize.frameStyle}
      >
        <span
          className={cn("note-math-out", shown.error && editing && "has-error")}
          contentEditable={false}
          onMouseDown={(e) => {
            if (!editor.isEditable) return;
            if ((e.target as HTMLElement | null)?.closest?.(".note-block-rs")) return;
            e.preventDefault();
            editingRef.current = true;
            setEditing(true);
          }}
          dangerouslySetInnerHTML={{ __html: shown.html }}
        />
        {editPresence.mounted && (
          <span className="note-math-edit" contentEditable={false} {...editPresence.props}>
            <textarea
              ref={box}
              value={draft}
              rows={Math.min(8, Math.max(2, draft.split("\n").length))}
              spellCheck={false}
              placeholder="\\int_0^1 x^2 \\, dx"
              aria-label="LaTeX"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => done("stay")}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey && !e.altKey)) {
                  e.preventDefault();
                  done();
                }
              }}
            />
            <span className="note-math-hint">
              {shown.error ? (
                <span className="text-[var(--danger)]">{shown.error}</span>
              ) : (
                t("notes.editor.math.blockHint", { enter: "Enter", shiftEnter: "Shift+Enter" })
              )}
            </span>
          </span>
        )}
        {resize.handles}
      </div>
    </NodeViewWrapper>
  );
}

const common = {
  atom: true,
  selectable: true,
  addAttributes() {
    return { latex: { default: "" } };
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathView);
  },
};

export const MathInline = Node.create({
  ...common,
  name: "mathInline",
  group: "inline",
  inline: true,
  parseHTML: () => [{ tag: "span[data-math-inline]", getAttrs: (el) => ({ latex: (el as HTMLElement).dataset.latex ?? "" }) }],
  renderHTML: ({ node, HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-math-inline": "", "data-latex": node.attrs.latex }), `$${node.attrs.latex}$`],
  renderText: ({ node }) => `$${node.attrs.latex}$`,
  addCommands() {
    return { insertInlineMath: (latex = "") => ({ commands }) => commands.insertContent({ type: "mathInline", attrs: { latex } }) };
  },
  addInputRules() {
    // $x^2$ → an equation. Not $$, and not a price like "$5 and $6".
    return [
      new InputRule({
        find: /(?<![$\w])\$([^$\s][^$]*?[^$\s]|[^$\s])\$$/,
        handler: ({ state, range, match }) => {
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex: match[1] }));
        },
      }),
    ];
  },
});

export const MathBlock = Node.create({
  ...common,
  name: "mathBlock",
  group: "block",
  addAttributes() {
    return {
      latex: { default: "" },
      ...BLOCK_BOX_ATTRS,
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(MathBlockView);
  },
  parseHTML: () => [{ tag: "div[data-math-block]", getAttrs: (el) => ({ latex: (el as HTMLElement).dataset.latex ?? "" }) }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-math-block": "", "data-latex": node.attrs.latex }), `$$${node.attrs.latex}$$`],
  renderText: ({ node }) => `$$${node.attrs.latex}$$`,
  addCommands() {
    return { insertBlockMath: (latex = "") => ({ commands }) => commands.insertContent({ type: "mathBlock", attrs: { latex } }) };
  },
  addInputRules() {
    return [
      new InputRule({
        find: /^\$\$\s$/,
        handler: ({ state, range }) => {
          const $from = state.doc.resolve(range.from);
          if ($from.parent.type.name !== "paragraph") return null;
          state.tr.replaceWith($from.before(), $from.after(), this.type.create({ latex: "" }));
        },
      }),
    ];
  },
});
