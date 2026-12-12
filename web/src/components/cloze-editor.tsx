import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Compartment, EditorState, StateField } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap, placeholder, type DecorationSet } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { CodeXml, Plus, SquareDashed, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useMediaPaste } from "@/components/media-paste";
import { editorTheme, leaveModEnter } from "@/editor/code-editor";
import { mediaPasteExtension } from "@/editor/media-paste";
import { makeBlank, parseCloze, serializeBlank, type BlankRange } from "@/lib/cloze-text";
import { t, useI18n } from "@/lib/i18n";
import "./cloze-editor.css";

// Keep the literal Markdown as the document, including while editing visually.
// Replacing decorations make each gap one cursor step, without sentinel characters.
class BlankChip extends WidgetType {
  constructor(readonly blank: BlankRange, readonly edit: (blank: BlankRange) => void) { super(); }
  eq(other: BlankChip) {
    return this.blank.from === other.blank.from && this.blank.to === other.blank.to &&
      this.blank.hint === other.blank.hint && this.blank.answers.join("|") === other.blank.answers.join("|");
  }
  toDOM() {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "cloze-chip";
    chip.textContent = this.blank.answers[0].trim();
    chip.setAttribute("aria-label", t("visualCard.editAnswer", { answer: chip.textContent }));
    chip.setAttribute("aria-haspopup", "dialog");
    chip.onclick = () => this.edit(this.blank);
    return chip;
  }
}

function chipField(edit: (blank: BlankRange) => void) {
  function build(state: EditorState) {
    const blanks = parseCloze(state.doc.toString()) ?? [];
    return Decoration.set(blanks.map((b) => Decoration.replace({ widget: new BlankChip(b, edit) }).range(b.from, b.to)));
  }
  return StateField.define<DecorationSet>({
    create: build,
    update: (deco, tr) => tr.docChanged ? build(tr.state) : deco,
    provide: (field) => [EditorView.decorations.from(field), EditorView.atomicRanges.of((view) => view.state.field(field))],
  });
}

export function ClozeEditor({ value, onChange }: { value: string; onChange(value: string): void }) {
  const { t, locale } = useI18n();
  const copy = useMediaPaste();
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const [edit, setEdit] = useState<BlankRange | null>(null);
  const [error, setError] = useState(false);
  const unsupported = useMemo(() => parseCloze(value) === null, [value]);
  const [raw, setRaw] = useState(unsupported);
  const source = unsupported || raw;
  const presentation = useMemo(() => new Compartment(), []);
  const chips = useMemo(() => chipField(setEdit), []);

  const extensions = useMemo(() => [
    EditorState.lineSeparator.of("\n"), editorTheme, EditorView.lineWrapping, history(), leaveModEnter,
    keymap.of([...defaultKeymap, ...historyKeymap]),
    placeholder(t("visualCard.example")),
    EditorView.contentAttributes.of({ "aria-label": t("visualCard.text"), "aria-multiline": "true" }),
    copy ? mediaPasteExtension(copy) : [], presentation.of([]),
    EditorView.updateListener.of((u) => {
      if (u.selectionSet || u.docChanged) setError(false);
      if (u.docChanged) {
        setEdit(null);
        change.current(u.state.doc.toString());
      }
    }),
  ], [copy, locale, presentation, t]);

  useLayoutEffect(() => {
    const view = new EditorView({ parent: host.current!, doc: value, extensions });
    editor.current = view;
    return () => { editor.current = null; view.destroy(); };
  }, [extensions]);

  useLayoutEffect(() => {
    const view = editor.current!;
    if (view.state.doc.toString() !== value) {
      // A different item/draft must not inherit the previous card's undo stack.
      view.setState(EditorState.create({ doc: value, extensions }));
      setEdit(null);
      setError(false);
      setRaw(unsupported);
    }
    if ((presentation.get(view.state) === chips) === !source) return;
    const { head } = view.state.selection.main;
    const inside = !source && parseCloze(value)?.find((b) => head > b.from && head < b.to);
    view.dispatch({ effects: presentation.reconfigure(source ? [] : chips), ...(inside ? { selection: { anchor: inside.to } } : {}) });
  }, [value, source, unsupported, extensions, presentation, chips]);

  function replace(from: number, to: number, insert: string) {
    const view = editor.current!;
    view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: "input.cloze", scrollIntoView: true });
    view.focus();
  }
  function make() {
    const view = editor.current!;
    const { from, to } = view.state.selection.main;
    if (from === to) {
      setEdit({ from, to, answers: [""], hint: "" });
      return;
    }
    const result = makeBlank(view.state.doc.toString(), from, to);
    if (!result) { setError(true); return; }
    replace(result.from, result.to, result.insert);
  }

  return (
    <div className="cloze-editor" data-source={source}>
      <div ref={host} className="cloze-document e-editor" />
      <div className="flex flex-wrap items-center justify-between gap-1">
        <Button type="button" variant="secondary" size="sm" disabled={source} onMouseDown={(e) => e.preventDefault()} onClick={make}>
          <SquareDashed />{t("visualCard.makeBlank")}
        </Button>
        <Button type="button" variant={source ? "secondary" : "ghost"} size="sm" aria-pressed={source} disabled={unsupported}
          onClick={() => { setRaw(!source); setError(false); editor.current?.focus(); }}>
          <CodeXml />{t("visualCard.source")}
        </Button>
      </div>
      {unsupported && <p role="status" className="text-xs text-muted-foreground">{t("visualCard.sourceOnly")}</p>}
      {error && <p role="alert" className="text-xs text-danger">{t("visualCard.selectionError")}</p>}
      {edit && <BlankDialog blank={edit} close={() => setEdit(null)} apply={(insert) => replace(edit.from, edit.to, insert)} />}
    </div>
  );
}

function BlankDialog({ blank, close, apply }: { blank: BlankRange; close(): void; apply(insert: string): void }) {
  const { t, fmtNumber } = useI18n();
  const [answers, setAnswers] = useState(blank.answers);
  const [hint, setHint] = useState(blank.hint);
  const existing = blank.from !== blank.to;
  const insert = serializeBlank({ answers: answers.filter((answer, i) => !i || answer.trim()), hint: hint.trim() ? hint : "" });
  const invalid = !!answers[0].trim() && !insert;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="cloze-blank-dialog max-w-sm" aria-describedby={undefined} showCloseButton={false}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            if (insert) apply(insert);
          }
        }}>
        <DialogTitle>{t(existing ? "visualCard.editBlank" : "visualCard.insertBlank")}</DialogTitle>
        <label>{t("visualCard.answer")}
          <Input value={answers[0]} onChange={(e) => setAnswers([e.target.value, ...answers.slice(1)])} />
        </label>
        <label>{t("visualCard.hint")}<Input value={hint} onChange={(e) => setHint(e.target.value)} /></label>
        {answers.map((answer, i) => i > 0 && (
          <div key={i} className="flex items-center gap-1">
            <Input autoFocus aria-label={t("visualCard.alsoAccept")} placeholder={t("visualCard.alsoAccept")} value={answer}
              onChange={(e) => setAnswers(answers.map((a, j) => i === j ? e.target.value : a))} />
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t("visualCard.removeAlternative", { n: fmtNumber(i) })}
              onClick={() => setAnswers(answers.filter((_, j) => i !== j))}><X /></Button>
          </div>
        ))}
        <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => setAnswers([...answers, ""])}>
          <Plus />{t("visualCard.alsoAccept")}
        </Button>
        {invalid && <p className="text-xs text-danger" role="alert">{t("visualCard.syntaxError")}</p>}
        <div className="flex flex-wrap items-center justify-end gap-1">
          {existing && <Button type="button" variant="ghost" className="me-auto" onClick={() => apply(blank.answers[0])}>{t("visualCard.restore")}</Button>}
          <Button type="button" variant="ghost" onClick={close}>{t("editor.common.cancel")}</Button>
          <Button type="button" disabled={!insert} onClick={() => insert && apply(insert)}>{t("editor.common.apply")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
