// React wrappers for the authoring and answering editor kit.
import { useLayoutEffect, useRef, useState } from "react";
import { CodeXml, ImagePlus } from "lucide-react";
import katex from "katex";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { createMarkdownEditor, mdNodes } from "@/editor/markdown-editor";
import { createCodeEditor, type EditorHandle } from "@/editor/code-editor";
import { cn } from "@/lib/utils";
import { useMediaPaste, usePendingPaste } from "@/components/media-paste";
import { mediaPasteExtension } from "@/editor/media-paste";
import { EtudeImg } from "@/lib/local-url";
import { useI18n } from "@/lib/i18n";
import { PasteRanges } from "@/lib/paste-ranges";

interface Common {
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  className?: string;
  minLines?: number;
  ariaLabel?: string;
}

function useEditor(make: (el: HTMLElement, onChange: (v: string) => void) => EditorHandle, value: string, onChange: (v: string) => void, deps: unknown[]) {
  const host = useRef<HTMLDivElement>(null);
  const ed = useRef<EditorHandle | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  useLayoutEffect(() => {
    return () => {
      ed.current?.destroy();
      ed.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  // A reset starts a fresh undo history. Don't echo external writes into the next draft.
  useLayoutEffect(() => {
    if (!host.current || ed.current?.value() === value) return;
    const focused = ed.current?.view.hasFocus;
    ed.current?.destroy();
    ed.current = make(host.current, (v) => change.current(v));
    if (focused) ed.current.focus();
  });
  return { host, ed };
}

// Only preview collection images. A URL in Markdown must not make a network request while editing.
const imageSource = /!\[((?:\\.|[^\]\\\n])*)\]\((\/media\/[\w./-]+)\)|<img\b[^>]*?\bsrc=["'](\/media\/[\w./-]+)["'][^>]*>/gi;

// The editable document still contains the full Markdown. Step past a local image as
// one character; the thumbnail and its actions live outside the editable surface.
class ImageMarker extends WidgetType {
  toDOM() {
    const mark = document.createElement("span");
    mark.className = "cf-inline-image";
    mark.setAttribute("aria-hidden", "true");
    return mark;
  }
}
const marker = Decoration.replace({ widget: new ImageMarker() });
const imageMarkers = [
  mdNodes.of(({ name, from, to }, cx) => {
    if (name !== "Image" && name !== "HTMLTag") return;
    const match = cx.doc.sliceString(from, to).matchAll(imageSource).next().value;
    if (match?.[0].length !== to - from) return;
    cx.push(marker.range(from, to));
    return false;
  }),
  EditorView.atomicRanges.of((view) => Decoration.set(Array.from(view.state.doc.toString().matchAll(imageSource),
    (m) => marker.range(m.index, m.index + m[0].length)))),
];

/** Markdown with live preview. Image tools edit the underlying Markdown, never a parallel attachment list. */
export function LiveMarkdown({ value, onChange, placeholder, className, minLines = 2, ariaLabel, imageTools }: Common & { imageTools?: boolean }) {
  const { t } = useI18n();
  const copy = useMediaPaste();
  const busy = usePendingPaste();
  const [source, setSource] = useState(false);
  const ranges = useRef(new PasteRanges(value));
  const picker = useRef<HTMLInputElement>(null);
  const replace = useRef<RegExpMatchArray | null>(null);
  const { host, ed } = useEditor((el, change) => createMarkdownEditor(el, {
    value, katex, placeholder, ariaLabel, minLines, onChange: change,
    extensions: [copy ? mediaPasteExtension(copy) : [], source ? mdNodes.of(() => false) : imageTools ? imageMarkers : []],
  }), value, (v) => {
    ranges.current.update(v);
    onChange(v);
  }, [placeholder, minLines, copy, ariaLabel, source, imageTools]);
  useLayoutEffect(() => {
    if (ranges.current.text !== value) ranges.current = new PasteRanges(value);
  }, [value]);
  const editor = <div ref={host} className={cn("live-md e-editor bg-transparent", source && "cf-source", className)} />;
  if (!imageTools || !copy) return editor;

  function choose(image: RegExpMatchArray | null) {
    replace.current = image;
    picker.current?.click();
  }
  function upload(file: File) {
    const view = ed.current?.view;
    if (!view || !copy) return;
    const target = replace.current;
    const start = target?.index ?? view.state.selection.main.to;
    const range = ranges.current.add(start, start + (target?.[0].length ?? 0));
    const job = copy(file, "markdown");
    job?.then((insert) => {
      if (view !== ed.current?.view) return;
      const changes = ranges.current.finish(range, insert);
      if (!changes || (target && changes.from === changes.to)) return;
      view.dispatch({ changes, userEvent: "input.paste" });
    }).catch(() => {}).finally(() => ranges.current.cancel(range));
  }
  const add = t("cardFields.addImage", { field: ariaLabel ?? "" });
  return (
    <div className="cf-rich" onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDrop={(e) => {
        // Drops within CodeMirror use its own cursor-aware handler.
        if (e.defaultPrevented || !e.dataTransfer.files.length) return;
        e.preventDefault();
        replace.current = null;
        for (const file of e.dataTransfer.files) if (file.type.startsWith("image/")) upload(file);
      }}>
      {editor}
      <div className="cf-tools">
        {/* Keep Tab moving directly from Question to Answer; tools stay clickable and paste/drop works inline. */}
        <button type="button" tabIndex={-1} title={add} aria-label={add} onClick={() => choose(null)}><ImagePlus /></button>
        <button type="button" tabIndex={-1} title={t("cardFields.source")} aria-label={t("cardFields.source")} disabled={busy} aria-pressed={source} onClick={() => setSource(!source)}><CodeXml /></button>
        <input ref={picker} type="file" hidden accept="image/*" aria-label={add} onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload(file);
          e.target.value = "";
        }} />
      </div>
      {Array.from(value.matchAll(imageSource), (image) => (
        <div className="cf-image" key={image.index}>
          <EtudeImg src={image[2] || image[3]} alt={image[1] ?? ""} />
          <button type="button" onClick={() => choose(image)}>{t("cardFields.replace")}</button>
          <button type="button" onClick={() => ed.current?.view.dispatch({ changes: { from: image.index, to: image.index + image[0].length, insert: "" }, userEvent: "delete" })}>{t("cardFields.remove")}</button>
        </div>
      ))}
    </div>
  );
}

/** A code editor for any language CodeMirror knows (loaded on demand). */
export function AnyCodeEditor({ value, onChange, placeholder, className, minLines = 6, language }: Common & { language: string }) {
  const { host } = useEditor((el, change) => createCodeEditor(el, { value, language, placeholder, minLines, onChange: change }), value, onChange, [language, placeholder, minLines]);
  return <div ref={host} className={cn("e-editor", className)} />;
}
