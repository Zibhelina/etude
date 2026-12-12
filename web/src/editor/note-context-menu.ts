// ProseMirror / TipTap context menu items registered lazily when NoteEditor loads,
// keeping TipTap & ProseMirror out of AppContextMenu's startup bundle.
import type { Editor } from "@tiptap/react";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { PointMenuItem } from "@/components/point-menu";
import { BLOCK_MENU_EVENT, blockAt, type BlockMenuDetail } from "@/editor/note-handle";
import { registerEditorContextMenu, type EditorContextMenuHelpers } from "@/components/app-context-menu";
import { t } from "@/lib/i18n";

function buildEditorItems(editor: unknown, x: number, y: number, helpers: EditorContextMenuHelpers): PointMenuItem[] {
  const ed = editor as Editor;
  const view = ed.view;
  const sel = view.state.selection;
  const has = !sel.empty;
  const { mac, k, writeClip, readClip } = helpers;
  const copy = async () => {
    const { dom, text } = view.serializeForClipboard(sel.content());
    await writeClip(text, dom.innerHTML);
  };
  const block = blockAt(view, x, y);
  const out: PointMenuItem[] = [
    { label: t("shell.context.cut"), hint: k("X"), disabled: !has, onSelect: async () => (await copy(), view.dispatch(view.state.tr.deleteSelection()), view.focus()) },
    { label: t("shell.context.copy"), hint: k("C"), disabled: !has, onSelect: () => void copy().then(() => view.focus()) },
    { label: t("shell.context.paste"), hint: k("V"), onSelect: async () => {
      const c = await readClip();
      view.focus();
      if (c.html) view.pasteHTML(c.html);
      else if (c.text) view.pasteText(c.text);
    } },
    { label: t("shell.context.pastePlain"), hint: mac ? "⌘⇧V" : "Ctrl+Shift+V", onSelect: async () => {
      const c = await readClip();
      view.focus();
      if (c.text) view.pasteText(c.text);
    } },
    { label: t("shell.context.selectAll"), hint: k("A"), onSelect: () => ed.chain().focus().selectAll().run() },
  ];
  if (has) {
    out.push("sep",
      { label: t("shell.context.bold"), hint: k("B"), onSelect: () => ed.chain().focus().toggleBold().run() },
      { label: t("shell.context.italic"), hint: k("I"), onSelect: () => ed.chain().focus().toggleItalic().run() },
    );
  }
  if (block) {
    const node = view.state.doc.nodeAt(block.pos);
    if (node) {
      out.push("sep",
        { label: t("shell.context.blockOptions"), onSelect: () => {
          view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, block.pos)));
          view.focus();
          window.dispatchEvent(new CustomEvent<BlockMenuDetail>(BLOCK_MENU_EVENT, { detail: { pos: block.pos, rect: new DOMRect(x, y - 6, 0, 0), view } }));
        } },
        { label: t("shell.context.duplicateBlock"), onSelect: () => {
          const tr = view.state.tr.insert(block.pos + node.nodeSize, node.copy(node.content));
          tr.setSelection(NodeSelection.create(tr.doc, block.pos + node.nodeSize));
          view.dispatch(tr);
          view.focus();
        } },
        { label: t("shell.context.deleteBlock"), onSelect: () => {
          const tr = view.state.tr.delete(block.pos, block.pos + node.nodeSize);
          try {
            tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(block.pos, tr.doc.content.size))));
          } catch {}
          view.dispatch(tr);
          view.focus();
        } },
      );
    }
  }
  return out;
}

registerEditorContextMenu(buildEditorItems);
