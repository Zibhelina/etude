// A Markdown file open in the Notebook: the live preview of markdown-editor.ts at page size, with the things a
// folder of notes uses on top of plain Markdown: [[links]] and ![[embeds]], pictures shown in place, ==marks==,
// %%comments%%, #tags, to-dos you can tick, callouts, tables drawn as tables, and the properties block at the top.
// The file's text is never rewritten on its own: what's saved is what was typed.
import { Compartment, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { search, searchKeymap } from "@codemirror/search";
import { createMarkdownEditor, mdNodes } from "./markdown-editor";
import { loadVim, replaceKeymap, saveOf, type FileEditorHandle } from "./file-editor";
import { t } from "@/lib/i18n";
import { noteSyntax } from "./markdown/syntax";
import { richMarkdownDrawing } from "./markdown/drawing";
import { pageLayoutTheme, richMarkdownTheme } from "./markdown/theme";
import { markdownEditKeys, markdownLinkClicks } from "./markdown/commands";
import type { MarkdownFileOptions } from "./markdown/options";

export type { RichMarkdownOptions, MarkdownFileOptions } from "./markdown/options";
export { noteSyntax } from "./markdown/syntax";
export { richMarkdownDrawing } from "./markdown/drawing";
export { richMarkdownTheme, pageLayoutTheme } from "./markdown/theme";
export { markdownEditKeys, markdownLinkClicks } from "./markdown/commands";

export function createMarkdownFileEditor(parent: HTMLElement, opts: MarkdownFileOptions): FileEditorHandle {
  const vimC = new Compartment();
  const save = () => opts.onSave?.();
  const h = createMarkdownEditor(parent, {
    value: opts.value,
    katex: opts.katex,
    readOnly: opts.readOnly,
    minLines: 1,
    onChange: opts.onChange,
    syntax: [noteSyntax],
    extensions: [
      // Vim has to see keys before the other keymaps do.
      Prec.highest(vimC.of([])),
      Prec.highest(keymap.of([{ key: "Mod-s", preventDefault: true, run: () => (save(), true) }])),
      mdNodes.of(richMarkdownDrawing(opts)),
      Prec.high(markdownEditKeys),
      search({ top: true }),
      keymap.of([...replaceKeymap, ...searchKeymap]),
      markdownLinkClicks(opts),
      Prec.highest(richMarkdownTheme),
      Prec.highest(pageLayoutTheme),
      EditorView.contentAttributes.of({ "aria-label": t("notes.editor.markdown.ariaLabel") }),
    ],
  });
  const view = h.view;
  saveOf.set(view, save);
  let destroyed = false;
  let vimOn = false;
  const handle: FileEditorHandle = {
    view,
    value: h.value,
    set: (v) => !destroyed && h.set(v),
    focus: () => !destroyed && h.focus(),
    setName() {},
    async setVim(on) {
      vimOn = on;
      if (destroyed) return;
      if (!on) {
        view.dispatch({ effects: vimC.reconfigure([]) });
        return opts.onVimMode?.(null);
      }
      const m = await loadVim();
      if (destroyed || !vimOn) return;
      view.dispatch({ effects: vimC.reconfigure(m.vim({ status: false })) });
      const cm = m.getCM(view) as any;
      if (cm && !cm.__etudeMode) {
        cm.__etudeMode = true;
        cm.on("vim-mode-change", (e: { mode: string; subMode?: string }) => {
          if (destroyed) return;
          opts.onVimMode?.(vimOn ? (e.subMode === "linewise" ? `${e.mode} line` : e.subMode === "blockwise" ? `${e.mode} block` : e.mode) : null);
        });
      }
      if (!destroyed) opts.onVimMode?.("normal");
    },
    // Prose always wraps.
    setWrap() {},
    destroy: () => {
      destroyed = true;
      h.destroy();
    },
  };
  if (opts.vim) void handle.setVim(true).catch(() => {});
  return handle;
}
