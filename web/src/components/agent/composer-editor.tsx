// Live Markdown composer editor for Ask Etude: CodeMirror 6 with full Etude page rendering
// (headings, math with live KaTeX preview, tables, callouts, interactive tasks, code highlighting,
// pseudocode blocks, collapsible details, links/wikilinks, images, highlights, tags, underline),
// word-anchored Tab-accept spellcheck, and zero-state-loss reparenting into a fullscreen page editor.
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import katex from "katex";
import { Compartment, Prec, StateEffect, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { insertNewlineAndIndent } from "@codemirror/commands";
import { insertNewlineContinueMarkup } from "@codemirror/lang-markdown";
import { createMarkdownEditor, mdNodes } from "@/editor/markdown-editor";
import {
  markdownEditKeys,
  markdownLinkClicks,
  noteSyntax,
  pageLayoutTheme,
  richMarkdownDrawing,
  richMarkdownTheme,
} from "@/editor/markdown-file";
import { renderMarkdown } from "@/components/markdown";
import type { ComposerCorrection } from "@/lib/composer-spellcheck";
import type { SpellAcceptFlash } from "./spell-suggest";
import { cn } from "@/lib/utils";

export interface ComposerEditorHandle {
  focus(): void;
  focusEnd(): void;
  blur(): void;
  replaceRange(from: number, to: number, insert: string, caret: number): void;
  getValue(): string;
  getSelection(): { from: number; to: number };
  getScrollElement(): HTMLElement | null;
}

export interface ComposerEditorProps {
  ref?: Ref<ComposerEditorHandle>;
  value: string;
  onChange(value: string, meta: { from: number; to: number; isUndo: boolean }): void;
  onSelectionChange?(sel: { from: number; to: number }): void;
  onFocusChange?(focused: boolean): void;
  onCompositionChange?(composing: boolean): void;
  onSubmit(): void;
  onPasteFiles?(files: File[]): void;
  onSlashKeyDown?(e: KeyboardEvent): boolean;
  onEscape?(): boolean;
  onToggleExpand?(): void;
  onCanExpandChange?(canExpand: boolean): void;
  expanded: boolean;
  phone?: boolean;
  fullscreenHost?: HTMLElement | null;
  hasExpandBtn?: boolean;
  placeholder: string;
  ariaLabel: string;
  disabled?: boolean;
  hidden?: boolean;
  compactStyle?: "card" | "below" | "phone-pill" | "phone-expanded";
  className?: string;
  spellCorrection?: ComposerCorrection | null;
  acceptFlash?: SpellAcceptFlash | null;
  spellSuppressed?: boolean;
  onAcceptSpell?(): void;
  onDismissSpell?(): void;
  spellStageRef?: Ref<{ captureGhost(kind: "accept" | "dismiss"): void }>;
}

// ---------------------------------------------------------------- spellcheck decorations

interface SpellDecoState {
  mark: { from: number; to: number } | null;
  flash: { from: number; to: number; id: number } | null;
  hovered: boolean;
}

const setSpellDeco = StateEffect.define<SpellDecoState>();

function buildSpellDecos(docLen: number, st: SpellDecoState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const hasMark = st.mark !== null && st.mark.from >= 0 && st.mark.to <= docLen && st.mark.from < st.mark.to;
  const hasFlash = st.flash !== null && st.flash.from >= 0 && st.flash.to <= docLen && st.flash.from < st.flash.to;
  if (hasMark && st.mark) {
    ranges.push(
      Decoration.mark({
        class: st.hovered ? "achat-spell-mark is-hover" : "achat-spell-mark",
      }).range(st.mark.from, st.mark.to),
    );
  }
  if (hasFlash && st.flash) {
    const overlaps = hasMark && st.mark && !(st.flash.to <= st.mark.from || st.flash.from >= st.mark.to);
    if (!overlaps) {
      ranges.push(
        Decoration.mark({
          class: "achat-spell-flash",
          attributes: { "data-flash-id": String(st.flash.id) },
        }).range(st.flash.from, st.flash.to),
      );
    }
  }
  return Decoration.set(ranges, true);
}

const spellDecoField = StateField.define<{ state: SpellDecoState; decos: DecorationSet }>({
  create: () => ({ state: { mark: null, flash: null, hovered: false }, decos: Decoration.none }),
  update(prev, tr) {
    let nextState = prev.state;
    let changed = false;
    for (const e of tr.effects) {
      if (e.is(setSpellDeco)) {
        nextState = e.value;
        changed = true;
      }
    }
    if (changed || tr.docChanged) {
      return { state: nextState, decos: buildSpellDecos(tr.state.doc.length, nextState) };
    }
    return prev;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
});

// ---------------------------------------------------------------- themes

const compactCardTheme = EditorView.theme({
  "&": { fontSize: "14.5px", "--md-gutter": "15px" },
  ".cm-scroller": {
    maxHeight: "208px",
    overflowY: "auto",
    overflowX: "hidden",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.48",
  },
  ".cm-content": {
    minHeight: "40px",
    padding: "12px 0 8px",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.48",
  },
  ".cm-md-blank": { fontSize: "0.55em" },
  ".cm-md-h1": { fontSize: "1.34em", lineHeight: "1.28", paddingTop: "0.18em", paddingBottom: "0.08em" },
  ".cm-md-h2": { fontSize: "1.2em", lineHeight: "1.32", paddingTop: "0.16em", paddingBottom: "0.06em" },
  ".cm-md-h3": { fontSize: "1.08em", lineHeight: "1.35", paddingTop: "0.12em", paddingBottom: "0.04em" },
  ".cm-md-h4": { fontSize: "1.02em", paddingTop: "0.1em" },
  ".cm-md-h5, .cm-md-h6": { fontSize: "0.94em", paddingTop: "0.08em" },
  ".cm-md-block": { padding: "0.25em var(--md-gutter, 15px)" },
  ".cm-md-props-box": { padding: "0 var(--md-gutter, 15px) 0.45em" },
  ".cm-placeholder": { color: "color-mix(in oklab, var(--muted-foreground) 80%, transparent)", fontStyle: "normal" },
  "[data-md-wiki]:not([data-md-raw]), [data-md-href]:not([data-md-raw])": { cursor: "text" },
});

const compactBelowTheme = EditorView.theme({
  "&": { fontSize: "14.5px", "--md-gutter": "6px" },
  ".cm-scroller": {
    maxHeight: "160px",
    overflowY: "auto",
    overflowX: "hidden",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.45",
  },
  ".cm-content": {
    minHeight: "32px",
    padding: "5.5px 0",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.45",
  },
  ".cm-md-blank": { fontSize: "0.55em" },
  ".cm-md-h1": { fontSize: "1.32em", lineHeight: "1.28", paddingTop: "0.16em", paddingBottom: "0.06em" },
  ".cm-md-h2": { fontSize: "1.18em", lineHeight: "1.32", paddingTop: "0.14em", paddingBottom: "0.04em" },
  ".cm-md-h3": { fontSize: "1.08em", lineHeight: "1.35", paddingTop: "0.1em", paddingBottom: "0.03em" },
  ".cm-md-block": { padding: "0.2em var(--md-gutter, 6px)" },
  ".cm-placeholder": { color: "color-mix(in oklab, var(--muted-foreground) 80%, transparent)", fontStyle: "normal" },
  "[data-md-wiki]:not([data-md-raw]), [data-md-href]:not([data-md-raw])": { cursor: "text" },
});

const compactPhoneTheme = EditorView.theme({
  "&": { fontSize: "16px", "--md-gutter": "14px" },
  ".cm-scroller": {
    maxHeight: "148px",
    overflowY: "auto",
    overflowX: "hidden",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.46",
  },
  ".cm-content": {
    minHeight: "40px",
    padding: "11px 0 8px",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.46",
  },
  ".cm-md-blank": { fontSize: "0.55em" },
  ".cm-md-h1": { fontSize: "1.3em", lineHeight: "1.28", paddingTop: "0.16em", paddingBottom: "0.06em" },
  ".cm-md-h2": { fontSize: "1.18em", lineHeight: "1.32", paddingTop: "0.14em", paddingBottom: "0.05em" },
  ".cm-md-h3": { fontSize: "1.08em", lineHeight: "1.35", paddingTop: "0.1em", paddingBottom: "0.03em" },
  ".cm-md-h4": { fontSize: "1.02em", paddingTop: "0.08em" },
  ".cm-md-h5, .cm-md-h6": { fontSize: "0.94em", paddingTop: "0.06em" },
  ".cm-md-block": { padding: "0.22em var(--md-gutter, 14px)" },
  ".cm-md-props-box": { padding: "0 var(--md-gutter, 14px) 0.4em" },
  ".cm-placeholder": { color: "color-mix(in oklab, var(--muted-foreground) 80%, transparent)", fontStyle: "normal" },
  "[data-md-wiki]:not([data-md-raw]), [data-md-href]:not([data-md-raw])": { cursor: "text" },
});

const compactPhonePillTheme = EditorView.theme({
  "&": { fontSize: "16px", "--md-gutter": "44px" },
  ".cm-scroller": {
    maxHeight: "38px",
    overflow: "hidden",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.4",
  },
  ".cm-content": {
    minHeight: "36px",
    padding: "7px 0",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.4",
  },
  ".cm-line": {
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
  ".cm-placeholder": {
    color: "color-mix(in oklab, var(--muted-foreground) 80%, transparent)",
    fontStyle: "normal",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    display: "inline-block",
    maxWidth: "100%",
    verticalAlign: "bottom",
  },
  "[data-md-wiki]:not([data-md-raw]), [data-md-href]:not([data-md-raw])": { cursor: "text" },
});

const compactPhoneExpandedTheme = EditorView.theme({
  "&": { fontSize: "16px", "--md-gutter": "4px" },
  ".cm-scroller": {
    maxHeight: "148px",
    overflowY: "auto",
    overflowX: "hidden",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.44",
  },
  ".cm-content": {
    minHeight: "36px",
    padding: "4px 0 6px",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.44",
  },
  ".cm-md-blank": { fontSize: "0.55em" },
  ".cm-md-h1": { fontSize: "1.28em", lineHeight: "1.28", paddingTop: "0.14em", paddingBottom: "0.05em" },
  ".cm-md-h2": { fontSize: "1.16em", lineHeight: "1.32", paddingTop: "0.12em", paddingBottom: "0.04em" },
  ".cm-md-h3": { fontSize: "1.07em", lineHeight: "1.35", paddingTop: "0.08em", paddingBottom: "0.03em" },
  ".cm-md-h4": { fontSize: "1.02em", paddingTop: "0.06em" },
  ".cm-md-h5, .cm-md-h6": { fontSize: "0.94em", paddingTop: "0.05em" },
  ".cm-md-block": { padding: "0.2em var(--md-gutter, 4px)" },
  ".cm-md-props-box": { padding: "0 var(--md-gutter, 4px) 0.35em" },
  ".cm-placeholder": { color: "color-mix(in oklab, var(--muted-foreground) 80%, transparent)", fontStyle: "normal" },
  "[data-md-wiki]:not([data-md-raw]), [data-md-href]:not([data-md-raw])": { cursor: "text" },
});

const fullscreenComposerTheme = EditorView.theme({
  "&": { height: "100%", fontSize: "16.5px", "--md-gutter": "32px" },
  ".cm-scroller": { overflow: "auto", fontFamily: "var(--font-sans)", lineHeight: "1.7" },
  ".cm-content": {
    maxWidth: "720px",
    minHeight: "100%",
    margin: "0 auto",
    padding: "56px 0 30vh",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.7",
  },
  ".cm-placeholder": { color: "color-mix(in oklab, var(--muted-foreground) 72%, transparent)", fontStyle: "normal" },
  "[data-md-wiki]:not([data-md-raw]), [data-md-href]:not([data-md-raw])": { cursor: "text" },
});

const fullscreenPhoneTheme = EditorView.theme({
  "&": { height: "100%", fontSize: "16px", "--md-gutter": "20px" },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.64",
    WebkitOverflowScrolling: "touch",
  },
  ".cm-content": {
    maxWidth: "720px",
    minHeight: "100%",
    margin: "0 auto",
    padding: "calc(58px + env(safe-area-inset-top)) 0 28vh",
    fontFamily: "var(--font-sans)",
    lineHeight: "1.64",
  },
  ".cm-md-h1": { fontSize: "1.52em", lineHeight: "1.24" },
  ".cm-md-h2": { fontSize: "1.28em", lineHeight: "1.3" },
  ".cm-md-h3": { fontSize: "1.12em", lineHeight: "1.34" },
  ".cm-placeholder": { color: "color-mix(in oklab, var(--muted-foreground) 72%, transparent)", fontStyle: "normal" },
  "[data-md-wiki]:not([data-md-raw]), [data-md-href]:not([data-md-raw])": { cursor: "text" },
});

// ---------------------------------------------------------------- expand threshold

const EXPAND_MIN_LINES = 3;
const EXPAND_MIN_CHARS = 140;
const EXPAND_MIN_CHARS_PHONE = 96;
const EXPAND_MIN_HEIGHT = 86;
const EXPAND_MIN_HEIGHT_PHONE = 74;
const HIDE_MAX_CHARS = 120;
const HIDE_MAX_CHARS_PHONE = 80;
const HIDE_MAX_HEIGHT = 72;
const HIDE_MAX_HEIGHT_PHONE = 62;

// ---------------------------------------------------------------- spell popover positioning

interface PopPos {
  x: number;
  y: number;
  side: "top" | "bottom";
  inView: boolean;
}

interface SpellGhost {
  x: number;
  y: number;
  side: "top" | "bottom";
  word: string;
  kind: "accept" | "dismiss";
  id: number;
}

const TEXT_INSET_X = 9;

export function ComposerEditor({
  ref,
  value,
  onChange,
  onSelectionChange,
  onFocusChange,
  onCompositionChange,
  onSubmit,
  onPasteFiles,
  onSlashKeyDown,
  onEscape,
  onToggleExpand,
  onCanExpandChange,
  expanded,
  phone = false,
  fullscreenHost,
  hasExpandBtn = false,
  placeholder,
  ariaLabel,
  disabled = false,
  hidden = false,
  compactStyle = "card",
  className,
  spellCorrection = null,
  acceptFlash = null,
  spellSuppressed = true,
  onAcceptSpell,
  onDismissSpell,
  spellStageRef,
}: ComposerEditorProps) {
  const inlineStageRef = useRef<HTMLDivElement>(null);
  const inlineHostRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  const viewRef = useRef<EditorView | null>(null);
  const handleRef = useRef<ReturnType<typeof createMarkdownEditor> | null>(null);
  const modeCompRef = useRef(new Compartment());
  const attrCompRef = useRef(new Compartment());

  const [pos, setPos] = useState<PopPos | null>(null);
  const [glide, setGlide] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [ghost, setGhost] = useState<SpellGhost | null>(null);

  const validCorrection =
    !spellSuppressed &&
    spellCorrection !== null &&
    spellCorrection.start >= 0 &&
    spellCorrection.end <= value.length &&
    spellCorrection.start < spellCorrection.end
      ? spellCorrection
      : null;

  const validFlash =
    !spellSuppressed &&
    acceptFlash !== null &&
    acceptFlash.start >= 0 &&
    acceptFlash.end <= value.length &&
    acceptFlash.start < acceptFlash.end
      ? acceptFlash
      : null;

  // Keep latest callbacks in refs so the persistent EditorView never needs to be torn down.
  const cbRef = useRef({
    onChange,
    onSelectionChange,
    onFocusChange,
    onCompositionChange,
    onSubmit,
    onPasteFiles,
    onSlashKeyDown,
    onEscape,
    onToggleExpand,
    onCanExpandChange,
    onAcceptSpell,
    onDismissSpell,
    expanded,
    phone,
    placeholder,
    hasSpell: Boolean(validCorrection && pos?.inView),
  });
  cbRef.current = {
    onChange,
    onSelectionChange,
    onFocusChange,
    onCompositionChange,
    onSubmit,
    onPasteFiles,
    onSlashKeyDown,
    onEscape,
    onToggleExpand,
    onCanExpandChange,
    onAcceptSpell,
    onDismissSpell,
    expanded,
    phone,
    placeholder,
    hasSpell: Boolean(validCorrection && pos?.inView),
  };

  const canExpandRef = useRef(false);
  const reparentRafRef = useRef(0);
  const lastPosRef = useRef<(PopPos & { word: string }) | null>(null);
  const ghostIdRef = useRef(0);
  const ghostTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearGhost = useCallback(() => {
    if (ghostTimerRef.current !== null) {
      clearTimeout(ghostTimerRef.current);
      ghostTimerRef.current = null;
    }
    setGhost((prev) => (prev ? null : prev));
  }, []);

  useImperativeHandle(
    spellStageRef,
    () => ({
      captureGhost(kind: "accept" | "dismiss") {
        const last = lastPosRef.current;
        if (!last || !last.inView || !last.word) return;
        if (ghostTimerRef.current !== null) {
          clearTimeout(ghostTimerRef.current);
          ghostTimerRef.current = null;
        }
        ghostIdRef.current += 1;
        setGhost({
          x: last.x,
          y: last.y,
          side: last.side,
          word: last.word,
          kind,
          id: ghostIdRef.current,
        });
        ghostTimerRef.current = setTimeout(
          () => {
            ghostTimerRef.current = null;
            setGhost(null);
          },
          kind === "accept" ? 120 : 100,
        );
      },
    }),
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      focus() {
        viewRef.current?.focus();
      },
      focusEnd() {
        const v = viewRef.current;
        if (!v) return;
        const end = v.state.doc.length;
        v.dispatch({ selection: { anchor: end }, scrollIntoView: true });
        v.focus();
      },
      blur() {
        viewRef.current?.contentDOM.blur();
      },
      replaceRange(from: number, to: number, insert: string, caret: number) {
        const v = viewRef.current;
        if (!v) return;
        const clampedFrom = Math.max(0, Math.min(v.state.doc.length, from));
        const clampedTo = Math.max(clampedFrom, Math.min(v.state.doc.length, to));
        const nextLen = v.state.doc.length - (clampedTo - clampedFrom) + insert.length;
        const clampedCaret = Math.max(0, Math.min(nextLen, caret));
        v.dispatch({
          changes: { from: clampedFrom, to: clampedTo, insert },
          selection: { anchor: clampedCaret },
          scrollIntoView: true,
          userEvent: "input.spell",
        });
        v.focus();
      },
      getValue() {
        return viewRef.current?.state.doc.toString() ?? "";
      },
      getSelection() {
        const sel = viewRef.current?.state.selection.main;
        return sel ? { from: sel.from, to: sel.to } : { from: 0, to: 0 };
      },
      getScrollElement() {
        return viewRef.current?.scrollDOM ?? null;
      },
    }),
    [],
  );

  const checkExpandable = useCallback(() => {
    const v = viewRef.current;
    if (!v) return;
    if (cbRef.current.expanded) {
      if (!canExpandRef.current) {
        canExpandRef.current = true;
        cbRef.current.onCanExpandChange?.(true);
      }
      return;
    }
    const doc = v.state.doc;
    const h = v.contentDOM.scrollHeight;
    const isPhone = cbRef.current.phone;
    const minChars = isPhone ? EXPAND_MIN_CHARS_PHONE : EXPAND_MIN_CHARS;
    const minHeight = isPhone ? EXPAND_MIN_HEIGHT_PHONE : EXPAND_MIN_HEIGHT;
    const hideChars = isPhone ? HIDE_MAX_CHARS_PHONE : HIDE_MAX_CHARS;
    const hideHeight = isPhone ? HIDE_MAX_HEIGHT_PHONE : HIDE_MAX_HEIGHT;
    let next = canExpandRef.current;
    if (doc.lines >= EXPAND_MIN_LINES || doc.length >= minChars || h >= minHeight) {
      next = true;
    } else if (doc.lines < EXPAND_MIN_LINES && doc.length <= hideChars && h <= hideHeight) {
      next = false;
    }
    if (next !== canExpandRef.current) {
      canExpandRef.current = next;
      cbRef.current.onCanExpandChange?.(next);
    }
  }, []);

  const themeFor = useCallback(
    (isExpanded: boolean, style: "card" | "below" | "phone-pill" | "phone-expanded", isPhone: boolean) => {
      if (isExpanded) {
        return [Prec.highest(isPhone ? fullscreenPhoneTheme : fullscreenComposerTheme), Prec.highest(pageLayoutTheme)];
      }
      if (style === "below") return Prec.highest(compactBelowTheme);
      if (style === "phone-pill") return Prec.highest(compactPhonePillTheme);
      if (style === "phone-expanded") return Prec.highest(compactPhoneExpandedTheme);
      return Prec.highest(isPhone ? compactPhoneTheme : compactCardTheme);
    },
    [],
  );

  const attrsFor = useCallback(
    (isPhone: boolean, placeholderText: string) =>
      EditorView.contentAttributes.of({
        role: "textbox",
        spellcheck: isPhone ? "true" : "false",
        autocorrect: isPhone ? "on" : "off",
        autocapitalize: isPhone ? "sentences" : "off",
        ...(isPhone ? { enterkeyhint: "enter" } : {}),
        ...(placeholderText ? { "aria-placeholder": placeholderText } : {}),
        "data-agent-input": "",
      }),
    [],
  );

  // Mount the single persistent CodeMirror 6 EditorView.
  useEffect(() => {
    const host = inlineHostRef.current;
    if (!host) return;
    const modeComp = modeCompRef.current;
    const attrComp = attrCompRef.current;

    const h = createMarkdownEditor(host, {
      value,
      katex,
      placeholder,
      ariaLabel,
      readOnly: disabled,
      minLines: 0,
      syntax: [noteSyntax],
      onModEnter: () => {
        cbRef.current.onSubmit();
        return true;
      },
      extensions: [
        mdNodes.of(
          richMarkdownDrawing({
            katex,
            renderTable: renderMarkdown,
            renderDetails: renderMarkdown,
            strictFrontmatter: true,
            modClickLinks: true,
            onLink: (link) => {
              if (link.kind === "href" && /^(?:https?:|mailto:)/i.test(link.target)) {
                window.open(link.target, "_blank", "noopener,noreferrer");
              }
            },
          }),
        ),
        Prec.high(markdownEditKeys),
        markdownLinkClicks({
          modClickLinks: true,
          onLink: (link) => {
            if (link.kind === "href" && /^(?:https?:|mailto:)/i.test(link.target)) {
              window.open(link.target, "_blank", "noopener,noreferrer");
            }
          },
        }),
        spellDecoField,
        modeComp.of(themeFor(cbRef.current.expanded, compactStyle, cbRef.current.phone)),
        Prec.highest(richMarkdownTheme),
        attrComp.of(attrsFor(cbRef.current.phone, placeholder)),
        Prec.highest(EditorView.domEventHandlers({
          keydown(e, view) {
            if (e.isComposing || e.keyCode === 229) return false;
            if (cbRef.current.onSlashKeyDown?.(e)) return true;
            if (
              e.key === "Tab" &&
              !e.shiftKey &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.altKey &&
              cbRef.current.hasSpell
            ) {
              e.preventDefault();
              cbRef.current.onAcceptSpell?.();
              return true;
            }
            if (e.key === "Escape" && cbRef.current.hasSpell) {
              e.preventDefault();
              cbRef.current.onDismissSpell?.();
              return true;
            }
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "KeyE") {
              if (cbRef.current.onToggleExpand) {
                e.preventDefault();
                cbRef.current.onToggleExpand();
                return true;
              }
            }
            if (e.key === "Escape") {
              if (cbRef.current.onEscape?.()) {
                e.preventDefault();
                e.stopPropagation();
                return true;
              }
            }
            if (e.key === "Enter") {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                cbRef.current.onSubmit();
                return true;
              }
              // On phones (touch keyboards with no Shift+Enter), Return inserts a newline with Markdown list continuation;
              // tapping Send submits. On desktop, Enter sends in compact mode and inserts a newline in fullscreen.
              if (!cbRef.current.expanded && !cbRef.current.phone) {
                if (!e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  cbRef.current.onSubmit();
                  return true;
                }
                if (e.shiftKey && !e.altKey) {
                  e.preventDefault();
                  if (!insertNewlineContinueMarkup(view)) insertNewlineAndIndent(view);
                  return true;
                }
              }
            }
            return false;
          },
          paste(e) {
            const files = [...(e.clipboardData?.files ?? [])];
            if (files.length && cbRef.current.onPasteFiles) {
              e.preventDefault();
              cbRef.current.onPasteFiles(files);
              return true;
            }
            return false;
          },
          compositionstart() {
            cbRef.current.onCompositionChange?.(true);
            return false;
          },
          compositionend(_e, view) {
            cbRef.current.onCompositionChange?.(false);
            const s = view.state.selection.main;
            cbRef.current.onSelectionChange?.({ from: s.from, to: s.to });
            return false;
          },
          focus(_e, view) {
            const { from, to } = view.state.selection.main;
            cbRef.current.onSelectionChange?.({ from, to });
            cbRef.current.onFocusChange?.(true);
            return false;
          },
          blur(_e, view) {
            // Moving the editor between hosts blurs it until the next frame. Rebuilding the
            // first word's decoration during that focus change can reset Chromium's selection.
            queueMicrotask(() => {
              if (viewRef.current === view && !view.hasFocus && !reparentRafRef.current) {
                cbRef.current.onFocusChange?.(false);
              }
            });
            return false;
          },
        })),
        EditorView.updateListener.of((u) => {
          const sel = u.state.selection.main;
          if (u.docChanged) {
            if (!syncingRef.current) {
              const isUndo = u.transactions.some((tr) => tr.isUserEvent("undo"));
              cbRef.current.onChange(u.state.doc.toString(), { from: sel.from, to: sel.to, isUndo });
            }
            requestAnimationFrame(() => checkExpandable());
          } else if (u.selectionSet && !syncingRef.current) {
            cbRef.current.onSelectionChange?.({ from: sel.from, to: sel.to });
          }
          if (u.geometryChanged) {
            checkExpandable();
          }
        }),
      ],
    });

    handleRef.current = h;
    viewRef.current = h.view;

    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => checkExpandable()) : null;
    ro?.observe(h.view.contentDOM);
    requestAnimationFrame(() => checkExpandable());

    return () => {
      ro?.disconnect();
      if (ghostTimerRef.current !== null) clearTimeout(ghostTimerRef.current);
      if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
      if (reparentRafRef.current) {
        cancelAnimationFrame(reparentRafRef.current);
        reparentRafRef.current = 0;
      }
      h.destroy();
      handleRef.current = null;
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value changes (clear on send, slash-command fill, dictation, askEtude).
  const syncingRef = useRef(false);
  useEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    if (v.state.doc.toString() !== value) {
      syncingRef.current = true;
      try {
        v.dispatch({
          changes: { from: 0, to: v.state.doc.length, insert: value },
          selection: { anchor: value.length },
        });
      } finally {
        syncingRef.current = false;
      }
      requestAnimationFrame(() => checkExpandable());
    }
  }, [value, checkExpandable]);

  useEffect(() => {
    handleRef.current?.setPlaceholder(placeholder);
    viewRef.current?.dispatch({
      effects: attrCompRef.current.reconfigure(attrsFor(phone, placeholder)),
    });
  }, [placeholder, phone, attrsFor]);

  useEffect(() => {
    handleRef.current?.setAriaLabel(ariaLabel);
  }, [ariaLabel]);

  useEffect(() => {
    handleRef.current?.setReadOnly(disabled);
  }, [disabled]);

  // Reparent the persistent EditorView DOM between inline pill and fullscreen portal without losing history or cursor.
  useLayoutEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    const target = expanded && fullscreenHost ? fullscreenHost : inlineHostRef.current;
    const moved = Boolean(target && v.dom.parentElement !== target);

    if (moved && target) {
      target.appendChild(v.dom);
    }
    v.dispatch({
      effects: [
        modeCompRef.current.reconfigure(themeFor(expanded && Boolean(fullscreenHost), compactStyle, phone)),
        attrCompRef.current.reconfigure(attrsFor(phone, cbRef.current.placeholder)),
      ],
    });
    v.requestMeasure();
    checkExpandable();
    if (!moved) return;
    if (reparentRafRef.current) cancelAnimationFrame(reparentRafRef.current);
    reparentRafRef.current = requestAnimationFrame(() => {
      reparentRafRef.current = 0;
      if (viewRef.current !== v) return;
      v.requestMeasure();
      v.focus();
      queueMicrotask(() => {
        if (viewRef.current === v && !v.hasFocus && document.activeElement !== v.contentDOM) {
          cbRef.current.onFocusChange?.(false);
        }
      });
    });
  }, [expanded, fullscreenHost, compactStyle, phone, themeFor, attrsFor, checkExpandable]);

  // Push spellcheck marks into CodeMirror decorations.
  useLayoutEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    v.dispatch({
      effects: setSpellDeco.of({
        mark: validCorrection ? { from: validCorrection.start, to: validCorrection.end } : null,
        flash: validFlash ? { from: validFlash.start, to: validFlash.end, id: validFlash.id } : null,
        hovered,
      }),
    });
  }, [validCorrection, validFlash, hovered]);

  // Measure spellcheck popover position directly from the rendered CM6 decoration / coordsAtPos.
  const measureSpell = useCallback(
    (fromScroll = false) => {
      const v = viewRef.current;
      const popEl = popRef.current;
      const stageEl = expanded && fullscreenHost ? fullscreenHost : inlineStageRef.current;
      if (!v || !popEl || !stageEl || !validCorrection) return;

      const stageRect = stageEl.getBoundingClientRect();
      const scrollerRect = v.scrollDOM.getBoundingClientRect();
      const scale = stageEl.offsetWidth > 0 ? stageRect.width / stageEl.offsetWidth : 1;

      const markEl = v.contentDOM.querySelector<HTMLElement>(".achat-spell-mark");
      let rect: { left: number; top: number; bottom: number } | null = null;
      if (markEl) {
        const rects = markEl.getClientRects();
        rect = rects[0] ?? markEl.getBoundingClientRect();
      } else {
        const coords = v.coordsAtPos(Math.min(validCorrection.start, v.state.doc.length));
        if (coords) rect = { left: coords.left, top: coords.top, bottom: coords.bottom };
      }
      if (!rect) {
        lastPosRef.current = null;
        setPos(null);
        return;
      }

      const wordLeft = (rect.left - stageRect.left) / scale;
      const wordTop = (rect.top - stageRect.top) / scale;
      const wordBottom = (rect.bottom - stageRect.top) / scale;
      const inView = rect.bottom > scrollerRect.top + 2 && rect.top < scrollerRect.bottom - 2;

      const popW = popEl.offsetWidth || 80;
      const popH = popEl.offsetHeight || 24;
      const x = Math.round(Math.max(4, Math.min(wordLeft - TEXT_INSET_X, stageEl.clientWidth - popW - 4)));
      let side: "top" | "bottom" = "top";
      let y = Math.round(wordTop - popH - 5);
      if (y < 4 || stageRect.top + y * scale < 8) {
        side = "bottom";
        y = Math.round(wordBottom + 5);
      }

      const next: PopPos = { x, y, side, inView };
      lastPosRef.current = { ...next, word: validCorrection.suggestion };

      if (fromScroll) {
        popEl.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
        popEl.dataset.side = next.side;
        popEl.style.visibility = next.inView ? "" : "hidden";
        popEl.style.opacity = next.inView ? "" : "0";
        popEl.style.pointerEvents = next.inView ? "" : "none";
      }

      setPos((prev) =>
        prev && prev.x === next.x && prev.y === next.y && prev.side === next.side && prev.inView === next.inView
          ? prev
          : next,
      );
    },
    [expanded, fullscreenHost, validCorrection],
  );

  const measureSpellRef = useRef(measureSpell);
  measureSpellRef.current = measureSpell;

  useLayoutEffect(() => {
    if (!validCorrection) {
      setPos(null);
      setHovered(false);
      lastPosRef.current = null;
      return;
    }
    clearGhost();
    measureSpell();
  }, [validCorrection, value, expanded, fullscreenHost, measureSpell, clearGhost]);

  useEffect(() => {
    const v = viewRef.current;
    if (!v || !validCorrection) return;
    let cancelled = false;
    const onScroll = () => {
      const popEl = popRef.current;
      if (popEl) {
        popEl.dataset.scrolling = "true";
        if (scrollTimerRef.current !== null) clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = setTimeout(() => {
          scrollTimerRef.current = null;
          if (popRef.current) delete popRef.current.dataset.scrolling;
        }, 120);
      }
      measureSpellRef.current(true);
    };
    const onResize = () => measureSpellRef.current();
    v.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => measureSpellRef.current()) : null;
    ro?.observe(v.scrollDOM);
    if (popRef.current) ro?.observe(popRef.current);
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) measureSpellRef.current();
      });
    }
    return () => {
      cancelled = true;
      v.scrollDOM.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
    };
  }, [validCorrection, expanded, fullscreenHost]);

  const isVisible = Boolean(validCorrection && pos && pos.inView);
  useEffect(() => {
    if (!isVisible) {
      setGlide(false);
      return;
    }
    const raf = requestAnimationFrame(() => setGlide(true));
    return () => cancelAnimationFrame(raf);
  }, [isVisible]);

  // Render spellcheck overlay inside inline stage when compact; in fullscreen we also position relative to fullscreen host.
  const spellPopNode = (
    <>
      {ghost && (
        <div
          key={ghost.id}
          className="achat-spell-ghost"
          data-kind={ghost.kind}
          data-side={ghost.side}
          aria-hidden="true"
          style={{ transform: `translate3d(${ghost.x}px, ${ghost.y}px, 0)` }}
        >
          <span className="achat-spell-chip">
            <span className="achat-spell-word">{ghost.word}</span>
            <kbd className="achat-spell-kbd">Tab</kbd>
          </span>
        </div>
      )}
      {validCorrection && (
        <div
          ref={popRef}
          className="achat-spell-pop"
          data-agent-spell-pop
          data-side={pos?.side ?? "top"}
          data-glide={glide ? "true" : undefined}
          data-ready={isVisible ? "true" : undefined}
          style={
            pos && pos.inView
              ? { transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }
              : { transform: "translate3d(-9999px, -9999px, 0)", visibility: "hidden", opacity: 0, pointerEvents: "none" }
          }
        >
          <button
            type="button"
            className="achat-spell-chip"
            aria-label={`Replace ${validCorrection.original} with ${validCorrection.suggestion}`}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              onAcceptSpell?.();
            }}
          >
            <span className="achat-spell-word">{validCorrection.suggestion}</span>
            <kbd className="achat-spell-kbd">Tab</kbd>
          </button>
        </div>
      )}
    </>
  );

  // When expanded, render the spell popover inside fullscreenHost? We can portal it into fullscreenHost!
  return (
    <div
      ref={inlineStageRef}
      className={cn(
        "achat-input-stage achat-cm-stage note-md-editor",
        compactStyle === "below" && "is-below",
        hasExpandBtn && !expanded && "has-expand",
        hidden && "pointer-events-none opacity-0",
        className,
      )}
      data-spell-hover={hovered ? "true" : undefined}
      onClick={(e) => {
        if (e.target === inlineStageRef.current || e.target === inlineHostRef.current) {
          viewRef.current?.focus();
        }
      }}
    >
      <div ref={inlineHostRef} className="achat-cm-host" />
      {expanded && fullscreenHost ? createPortal(spellPopNode, fullscreenHost) : !expanded ? spellPopNode : null}
    </div>
  );
}
