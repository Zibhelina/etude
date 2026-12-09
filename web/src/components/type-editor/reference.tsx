// A short, collapsible cheat sheet for template authors. The full reference is docs/types.md.
import { useState } from "react";
import { BookOpen, ChevronRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { renderRich } from "./starter";

const ROWS: { sectionKey: string; items: [string, string][] }[] = [
  {
    sectionKey: "editor.reference.section.html",
    items: [
      ["{{field}}", "editor.reference.item.field"],
      ["{{md:field}}", "editor.reference.item.mdField"],
      ["{{mdi:field}}", "editor.reference.item.mdiField"],
      ["{{#field}}…{{/field}}", "editor.reference.item.conditional"],
      ['<template data-on="result">', "editor.reference.item.resultTemplate"],
      [".only-answer / .only-result", "editor.reference.item.onlyClasses"],
    ],
  },
  {
    sectionKey: "editor.reference.section.script",
    items: [
      ["etude.view", "editor.reference.item.view"],
      ["etude.mode", "editor.reference.item.mode"],
      ["etude.getAnswer(fn)", "editor.reference.item.getAnswer"],
      ["etude.submit(value?)", "editor.reference.item.submit"],
      ["etude.setReady(bool)", "editor.reference.item.setReady"],
      ["etude.onResult(fn)", "editor.reference.item.onResult"],
      ["etude.$(sel) / $$(sel)", "editor.reference.item.query"],
      ["etude.md(s) / mdInline(s)", "editor.reference.item.md"],
      ["etude.escape(s) / html`…`", "editor.reference.item.escape"],
    ],
  },
  {
    sectionKey: "editor.reference.section.server",
    items: [
      ["prepare(fields, face, rng)", "editor.reference.item.prepare"],
      ["grade(answer, view, key, fields)", "editor.reference.item.grade"],
      ["std.normalize / looseEqual", "editor.reference.item.normalize"],
      ["std.parseNumber / within", "editor.reference.item.parseNumber"],
      ["rng.int / float / pick / shuffle", "editor.reference.item.rng"],
    ],
  },
];

export function TemplateReference({ className }: { className?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("rounded-lg border", className)}>
      <button className="flex min-h-10 w-full items-center gap-2 px-3 text-left text-sm text-muted-foreground hover:text-foreground" onClick={() => setOpen(!open)} aria-expanded={open}>
        <BookOpen className="size-4" />
        <span className="flex-1">{t("editor.reference.toggle")}</span>
        <ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} />
      </button>
      <SmoothFold open={open} unmountWhenClosed>
        <div className="flex flex-col gap-4 border-t px-3 py-4 text-[13px]">
          {ROWS.map((s) => (
            <div key={s.sectionKey} className="flex flex-col gap-1.5">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t(s.sectionKey)}</div>
              {s.items.map(([code, descKey]) => (
                <div key={code} className="grid gap-0.5 sm:grid-cols-[minmax(0,16rem)_1fr] sm:gap-3">
                  <code className="break-words font-mono text-[12px] text-foreground">{code}</code>
                  <span className="text-muted-foreground">{t(descKey)}</span>
                </div>
              ))}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            {renderRich(t, "editor.reference.footer", {}, {
              vars: <><code className="font-mono">--foreground</code>, <code className="font-mono">--highlight</code>, <code className="font-mono">--success</code>…</>,
              classes: <><code className="font-mono">.prose</code>, <code className="font-mono">.e-input</code>, <code className="font-mono">.e-option</code>, <code className="font-mono">.e-reveal</code></>,
              docs: <code className="font-mono">docs/types.md</code>,
            })}
          </p>
        </div>
      </SmoothFold>
    </div>
  );
}
