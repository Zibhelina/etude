// Callouts: a tinted box with an icon for a note, a tip, a warning or something important. Click the icon to
// change the kind. "/" → Callout, or "> [!tip]" from Obsidian when importing.
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { BLOCK_BOX_ATTRS, useFlexibleBlockResize } from "./note-block-resize";

export const CALLOUTS = [
  { kind: "note", icon: "💡", label: "Note" },
  { kind: "tip", icon: "✅", label: "Tip" },
  { kind: "warning", icon: "⚠️", label: "Warning" },
  { kind: "danger", icon: "❗", label: "Important" },
  { kind: "question", icon: "❓", label: "Question" },
] as const;

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    noteCallout: { setCallout: (kind?: string) => ReturnType };
  }
}

function CalloutView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const { t } = useI18n();
  const editable = editor.isEditable;
  const kind = String(node.attrs.kind ?? "note");
  const at = Math.max(0, CALLOUTS.findIndex((c) => c.kind === kind));
  const c = CALLOUTS[at];
  const icon = typeof node.attrs.icon === "string" && node.attrs.icon || c.icon;
  const label = t(`notes.editor.callout.kind.${c.kind}`);
  const resize = useFlexibleBlockResize({
    editor,
    getPos,
    attrs: node.attrs,
    updateAttributes,
    editable,
    minWidth: 180,
  });
  return (
    <NodeViewWrapper
      ref={resize.wrapRef}
      className={cn("note-block-wrap note-callout-wrap", resize.resizing && "is-resizing")}
      data-align={resize.align}
    >
      <div
        ref={resize.frameRef}
        className={cn("note-block-frame note-callout", resize.resizing && "is-resizing")}
        data-kind={c.kind}
        style={resize.frameStyle}
      >
        {editable ? (
          <button
            type="button"
            contentEditable={false}
            className="note-callout-icon"
            title={t("notes.editor.callout.changeTitle", { kind: label })}
            aria-label={t("notes.editor.callout.changeAria", { kind: label })}
            onMouseDown={(e) => {
              e.preventDefault();
              if (!editor.isEditable) return;
              updateAttributes({ icon: null, kind: CALLOUTS[(at + 1) % CALLOUTS.length].kind });
            }}
          >
            {icon}
          </button>
        ) : (
          <span contentEditable={false} className="note-callout-icon" aria-label={label}>
            {icon}
          </span>
        )}
        <NodeViewContent className="note-callout-body" />
        {resize.handles}
      </div>
    </NodeViewWrapper>
  );
}

export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      kind: { default: "note" },
      icon: { default: null },
      ...BLOCK_BOX_ATTRS,
    };
  },
  parseHTML: () => [{ tag: "div[data-callout]", getAttrs: (el) => ({ kind: (el as HTMLElement).dataset.callout || "note" }) }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-callout": node.attrs.kind }), 0],
  addNodeView() {
    return ReactNodeViewRenderer(CalloutView);
  },
  addCommands() {
    return {
      setCallout:
        (kind = "note") =>
        ({ commands }) =>
          commands.wrapIn(this.name, { kind }),
    };
  },
  addKeyboardShortcuts() {
    return {
      // Backspace at the start of an empty callout takes the box away and keeps the line.
      Backspace: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parentOffset !== 0) return false;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === this.name) {
            if ($from.index(d) !== 0) return false;
            return editor.commands.lift(this.name);
          }
        }
        return false;
      },
    };
  },
});
