import { memo, useEffect, useMemo, useRef } from "react";
import DOMPurify from "dompurify";
import katex from "katex";
import { highlightBlocks } from "@/editor/highlight";
import type { PseudoMathRender } from "@/editor/pseudocode";
import "katex/dist/katex.min.css";
import { renderMarkdown as render } from "@/lib/render-markdown";
import { cn } from "@/lib/utils";
import { loadLocalMedia, parkLocalMedia } from "@/lib/local-url";
import { extractRangeText, rangeHasKatex } from "@/lib/selection-text";

const renderPseudoMath: PseudoMathRender = (latex) => {
  try {
    return {
      html: katex.renderToString(latex, { displayMode: false, throwOnError: true, strict: "ignore", trust: false, maxSize: 50, maxExpand: 500 }),
      error: null,
    };
  } catch (e) {
    return {
      html: katex.renderToString(latex, { displayMode: false, throwOnError: false, strict: "ignore", trust: false }),
      error: (e as Error).message.replace(/^KaTeX parse error: /, ""),
    };
  }
};

/** Markdown with KaTeX math, sanitized, for app-side text (feedback, previews). Card bodies render inside their own frame. */
export function renderMarkdown(text: string): string {
  return render(text, DOMPurify);
}

export const Markdown = memo(function Markdown({ children, className, decorate, onClick }: { children: string; className?: string; decorate?(el: HTMLElement): void; onClick?: React.MouseEventHandler<HTMLDivElement> }) {
  const html = useMemo(() => parkLocalMedia(renderMarkdown(children ?? "")), [children]);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    void highlightBlocks(ref.current, { renderMath: renderPseudoMath });
    const releaseMedia = loadLocalMedia(ref.current);
    decorate?.(ref.current);
    return releaseMedia;
  }, [html, decorate]);
  const onCopy: React.ClipboardEventHandler<HTMLDivElement> = (e) => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!rangeHasKatex(range)) return;
    const clean = extractRangeText(range);
    if (!clean) return;
    e.preventDefault();
    e.clipboardData.setData("text/plain", clean);
  };
  return <div ref={ref} onClick={onClick} onCopy={onCopy} className={cn("prose-etude", className)} dangerouslySetInnerHTML={{ __html: html }} />;
});
