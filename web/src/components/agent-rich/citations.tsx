import { memo } from "react";
import { useI18n } from "@/lib/i18n";

/** A link whose text is just a number, [1](url "title"), is a citation: a small numbered chip. */
export function markCitations(el: HTMLElement) {
  for (const a of el.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (!/^\d{1,3}$/.test(a.textContent?.trim() ?? "") || !/^https?:/i.test(a.getAttribute("href") ?? "")) continue;
    a.classList.add("achat-cite");
    if (!a.title) a.title = hostOf(a.href);
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

export type Citation = { n: number; url: string; title: string; host: string };

const CITE = /\[(\d{1,3})\]\((https?:\/\/[^\s)]+)(?:\s+"([^"]*)")?\)/g;

/** The numbered citations a reply's text makes, once each, in number order. */
export function citations(texts: string[]): Citation[] {
  const seen = new Map<number, Citation>();
  for (const t of texts)
    for (const m of t.replace(/```[\s\S]*?```/g, "").matchAll(CITE)) {
      const n = Number(m[1]);
      const prev = seen.get(n);
      if (!prev || (!prev.title && m[3])) seen.set(n, { n, url: m[2], title: m[3]?.trim() || "", host: hostOf(m[2]) });
    }
  return [...seen.values()].sort((a, b) => a.n - b.n);
}

/** The Sources list under a reply that cited pages. */
export const SourceList = memo(function SourceList({ items }: { items: Citation[] }) {
  const { t } = useI18n();
  if (!items.length) return null;
  return (
    <div className="achat-sources" data-agent-sources>
      <div className="achat-sources-h">{t("agent.rich.sourcesHeading")}</div>
      <ol>
        {items.map((c) => (
          <li key={c.n}>
            <a href={c.url} target="_blank" rel="noopener noreferrer" title={c.url}>
              <span className="achat-sources-n">{c.n}</span>
              <span className="achat-sources-t">{c.title || c.host}</span>
              {c.title && <span className="achat-sources-d">{c.host}</span>}
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
});
