// ProseMirror / TipTap radial context menu items registered lazily when NoteEditor loads,
// keeping TipTap & ProseMirror out of AppContextMenu's startup bundle.
import type { Editor } from "@tiptap/react";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import {
  Blocks,
  Bold,
  ClipboardPaste,
  ClipboardType,
  Copy,
  CopyPlus,
  Italic,
  Scissors,
  SlidersHorizontal,
  TextSelect,
  Trash2,
} from "lucide-react";
import type { RadialMenuItem } from "@/components/context-menu-types";
import { BLOCK_MENU_EVENT, blockAt, type BlockMenuDetail } from "@/editor/note-handle";
import { registerEditorContextMenu, type EditorContextMenuHelpers } from "@/components/app-context-menu";
import { t } from "@/lib/i18n";

function buildEditorItems(editor: unknown, x: number, y: number, helpers: EditorContextMenuHelpers): RadialMenuItem[] {
  const ed = editor as Editor;
  const view = ed.view;
  const sel = view.state.selection;
  const has = !sel.empty;
  const { mac, k, writeClip, readClip, newWindowItem } = helpers;

  const copySelection = async () => {
    const { dom, text } = view.serializeForClipboard(sel.content());
    await writeClip(text, dom.innerHTML);
  };

  const copyItem: RadialMenuItem = {
    id: "ed-copy",
    label: t("shell.context.copy"),
    shortLabel: "Copy",
    icon: Copy,
    hint: k("C"),
    disabled: !has,
    onSelect: () => void copySelection().then(() => view.focus()),
  };

  const cutItem: RadialMenuItem = {
    id: "ed-cut",
    label: t("shell.context.cut"),
    shortLabel: "Cut",
    icon: Scissors,
    hint: k("X"),
    disabled: !has,
    onSelect: async () => (await copySelection(), view.dispatch(view.state.tr.deleteSelection()), view.focus()),
  };

  const pasteItem: RadialMenuItem = {
    id: "ed-paste",
    label: t("shell.context.paste"),
    shortLabel: "Paste",
    icon: ClipboardPaste,
    hint: k("V"),
    onSelect: async () => {
      const c = await readClip();
      view.focus();
      if (c.html) view.pasteHTML(c.html);
      else if (c.text) view.pasteText(c.text);
    },
  };

  const pastePlainItem: RadialMenuItem = {
    id: "ed-paste-plain",
    label: t("shell.context.pastePlain"),
    shortLabel: "Plain",
    icon: ClipboardType,
    hint: mac ? "⌘⇧V" : "Ctrl+Shift+V",
    onSelect: async () => {
      const c = await readClip();
      view.focus();
      if (c.text) view.pasteText(c.text);
    },
  };

  const selectAllItem: RadialMenuItem = {
    id: "ed-select-all",
    label: t("shell.context.selectAll"),
    shortLabel: "Select all",
    icon: TextSelect,
    hint: k("A"),
    onSelect: () => ed.chain().focus().selectAll().run(),
  };

  const block = blockAt(view, x, y);
  const node = block ? view.state.doc.nodeAt(block.pos) : null;
  const blockChildren: RadialMenuItem[] =
    block && node
      ? [
          {
            id: "ed-block-options",
            label: t("shell.context.blockOptions"),
            shortLabel: "Options",
            icon: SlidersHorizontal,
            onSelect: () => {
              view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, block.pos)));
              view.focus();
              window.dispatchEvent(
                new CustomEvent<BlockMenuDetail>(BLOCK_MENU_EVENT, {
                  detail: { pos: block.pos, rect: new DOMRect(x, y - 6, 0, 0), view },
                }),
              );
            },
          },
          {
            id: "ed-block-duplicate",
            label: t("shell.context.duplicateBlock"),
            shortLabel: "Duplicate",
            icon: CopyPlus,
            onSelect: () => {
              const tr = view.state.tr.insert(block.pos + node.nodeSize, node.copy(node.content));
              tr.setSelection(NodeSelection.create(tr.doc, block.pos + node.nodeSize));
              view.dispatch(tr);
              view.focus();
            },
          },
          {
            id: "ed-block-delete",
            label: t("shell.context.deleteBlock"),
            shortLabel: "Delete",
            icon: Trash2,
            danger: true,
            onSelect: () => {
              const tr = view.state.tr.delete(block.pos, block.pos + node.nodeSize);
              try {
                tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(block.pos, tr.doc.content.size))));
              } catch {}
              view.dispatch(tr);
              view.focus();
            },
          },
        ]
      : [];

  if (has) {
    const boldItem: RadialMenuItem = {
      id: "ed-bold",
      label: t("shell.context.bold"),
      shortLabel: "Bold",
      icon: Bold,
      hint: k("B"),
      onSelect: () => ed.chain().focus().toggleBold().run(),
    };
    const italicItem: RadialMenuItem = {
      id: "ed-italic",
      label: t("shell.context.italic"),
      shortLabel: "Italic",
      icon: Italic,
      hint: k("I"),
      onSelect: () => ed.chain().focus().toggleItalic().run(),
    };

    const southItem: RadialMenuItem | null =
      blockChildren.length > 0
        ? {
            id: "ed-block-sub",
            label: "Block",
            shortLabel: "Block",
            icon: Blocks,
            children: newWindowItem ? [...blockChildren, newWindowItem] : blockChildren,
          }
        : newWindowItem ?? null;

    // Clockwise from 12:00 N: Copy, Bold, Paste, Plain, [Block|Window], Select all, Cut, Italic.
    const out: RadialMenuItem[] = [copyItem, boldItem, pasteItem, pastePlainItem];
    if (southItem) out.push(southItem);
    out.push(selectAllItem, cutItem, italicItem);
    return out;
  }

  // Without selection (6–7 slices): Copy (disabled), Plain, Paste, [Block], Select all, Cut (disabled), [Window].
  const out: RadialMenuItem[] = [copyItem, pastePlainItem, pasteItem];
  if (blockChildren.length > 0) {
    out.push({
      id: "ed-block-sub",
      label: "Block",
      shortLabel: "Block",
      icon: Blocks,
      children: blockChildren,
    });
  }
  out.push(selectAllItem, cutItem);
  if (newWindowItem) out.push(newWindowItem);
  return out;
}

registerEditorContextMenu(buildEditorItems);
