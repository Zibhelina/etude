import { useCallback, useEffect, useRef, useState } from "react";
import type { ComposerSpellFieldHandle, SpellAcceptFlash } from "./spell-suggest";
import type { useAgentChat } from "./use-agent-chat";
import { applyComposerCorrection } from "@/lib/composer-spellcheck";
import { useComposerSpellcheck } from "@/lib/spell-client";
import { useSpellPrefs } from "@/lib/spell-prefs";

export function useComposerSpelling({ text, setText, input }: Pick<ReturnType<typeof useAgentChat>, "text" | "setText" | "input">, disabled: boolean) {
  const textRef = useRef(text);
  textRef.current = text;
  const [caret, setCaret] = useState(0);
  const [composerFocused, setComposerFocused] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  const [composing, setComposing] = useState(false);
  const [dismissedSpell, setDismissedSpell] = useState<Set<string>>(() => new Set());
  const [acceptFlash, setAcceptFlash] = useState<SpellAcceptFlash | null>(null);
  const spellStageRef = useRef<ComposerSpellFieldHandle>(null);
  const lastAcceptedRef = useRef<{ original: string; suggestion: string; start: number; end: number } | null>(null);
  const applyingSpellRef = useRef(false);
  const flashIdRef = useRef(0);
  useEffect(() => {
    if (!text) {
      setDismissedSpell((prev) => (prev.size ? new Set() : prev));
      setAcceptFlash(null);
      lastAcceptedRef.current = null;
    }
  }, [text]);
  useEffect(() => {
    if (!acceptFlash) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setAcceptFlash(null), reduced ? 220 : 420);
    return () => clearTimeout(timer);
  }, [acceptFlash]);
  const spellPrefs = useSpellPrefs();
  const spellSuppressed = !composerFocused || disabled || hasSelection || composing || !spellPrefs.enabled;
  const spellCorrection = useComposerSpellcheck({
    text,
    caret,
    active: !spellSuppressed,
    dismissed: dismissedSpell,
  });
  const acceptSpell = useCallback(() => {
    if (!spellCorrection) return;
    const { text: nextText, caret: nextCaret } = applyComposerCorrection(text, caret, spellCorrection);
    const nextEnd = spellCorrection.start + spellCorrection.suggestion.length;
    spellStageRef.current?.captureGhost("accept");
    lastAcceptedRef.current = {
      original: spellCorrection.original.toLowerCase(),
      suggestion: spellCorrection.suggestion,
      start: spellCorrection.start,
      end: nextEnd,
    };
    flashIdRef.current += 1;
    setAcceptFlash({ start: spellCorrection.start, end: nextEnd, id: flashIdRef.current });

    const el = input.current;
    if (el) {
      applyingSpellRef.current = true;
      try {
        el.replaceRange(spellCorrection.start, spellCorrection.end, spellCorrection.suggestion, nextCaret);
      } finally {
        applyingSpellRef.current = false;
      }
    } else {
      setText(nextText);
    }
    setCaret(nextCaret);
    setHasSelection(false);
  }, [spellCorrection, text, caret, setText, input]);
  const dismissSpell = useCallback(() => {
    if (!spellCorrection) return;
    spellStageRef.current?.captureGhost("dismiss");
    const key = spellCorrection.original.toLowerCase();
    setDismissedSpell((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, [spellCorrection]);
  const handleEditorChange = useCallback(
    (nextVal: string, meta: { from: number; to: number; isUndo: boolean }) => {
      setComposerFocused(true);
      if (!applyingSpellRef.current) {
        if (meta.isUndo && lastAcceptedRef.current) {
          const last = lastAcceptedRef.current;
          const restored = nextVal.slice(last.start, last.start + last.original.length).toLowerCase();
          if (restored === last.original) {
            setDismissedSpell((prev) => {
              if (prev.has(last.original)) return prev;
              const next = new Set(prev);
              next.add(last.original);
              return next;
            });
            lastAcceptedRef.current = null;
            setAcceptFlash(null);
          }
        }
        if (acceptFlash) {
          if (meta.from < acceptFlash.end || nextVal.slice(0, acceptFlash.end) !== textRef.current.slice(0, acceptFlash.end)) {
            setAcceptFlash(null);
          }
        }
      }
      setText(nextVal);
      if (!applyingSpellRef.current) {
        setCaret(meta.from);
        setHasSelection(meta.from !== meta.to);
      }
    },
    [acceptFlash, setText],
  );

  const handleEditorSelection = useCallback((sel: { from: number; to: number }) => {
    if (applyingSpellRef.current) return;
    setCaret(sel.from);
    setHasSelection(sel.from !== sel.to);
  }, []);

  const handleEditorFocus = useCallback((focused: boolean) => {
    setComposerFocused(focused);
    if (!focused) {
      setHasSelection(false);
      setComposing(false);
    }
  }, []);

  return {
    onChange: handleEditorChange, onSelectionChange: handleEditorSelection, onFocusChange: handleEditorFocus, onCompositionChange: setComposing,
    spellCorrection, acceptFlash, spellSuppressed, onAcceptSpell: acceptSpell, onDismissSpell: dismissSpell, spellStageRef,
  };
}
