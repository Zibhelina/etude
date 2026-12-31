// What a reply in Ask shows besides text. The agent writes plain text; marks in it become widgets, charts,
// flashcards, note blocks, stickers and media (pictures, a voice player, video, PDFs). The server's side of
// this, and the words the agent is told, are in src/core/agent-show.ts.
import { memo, useCallback, useContext, useEffect, useMemo } from "react";
import { BookOpen, PanelRight } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { NoteEditor } from "@/editor/note-editor";
import { safeJsonParse } from "@/lib/http";
import { navigate } from "@/lib/router";
import type { NoteDoc } from "@/lib/api";
import { richSegments, type Seg } from "@/lib/agent-rich";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { NO_LINKS, OPEN_NOTE_EVENT, type OpenNoteDetail, RichContext, shownUrl } from "./agent-rich/host.ts";
export { type RichHost, RichContext, shownUrl, OPEN_NOTE_EVENT, type OpenNoteDetail } from "./agent-rich/host.ts";
import { Picture } from "./agent-rich/media.tsx";
export { Zoom, VoicePlayer } from "./agent-rich/media.tsx";
import { Pending } from "./agent-rich/pending.tsx";
import { Cards, Widget } from "./agent-rich/widgets.tsx";
export { canWidgetAutoSend } from "./agent-rich/widgets.tsx";
import { AnswerCard } from "./agent-rich/answer-card.tsx";
import { Chart } from "./agent-rich/chart.tsx";
export { type Citation, citations, SourceList } from "./agent-rich/citations.tsx";
import { RichMarkdown } from "./agent-rich/markdown.tsx";
export { RichMarkdown } from "./agent-rich/markdown.tsx";
import { Media } from "./agent-rich/media-block.tsx";

export { richSegments };

/** Note blocks, shown the way a page shows them, read only. */
function NoteBlocks({ body }: { body: string }) {
  const doc = useMemo<NoteDoc | null>(() => {
    try {
      const j = JSON.parse(body);
      const content = Array.isArray(j) ? j : j?.type === "doc" ? j.content : j?.type ? [j] : null;
      return Array.isArray(content) && content.length ? { type: "doc", content } : null;
    } catch {
      return null;
    }
  }, [body]);
  if (!doc) return <Markdown className="agent-prose">{body}</Markdown>;
  return (
    <div className="achat-note note-sheet" data-agent-note>
      <NoteEditor doc={doc} editable={false} links={NO_LINKS} onChange={() => {}} />
    </div>
  );
}

// ------------------------------------------------------------------ the reply

function segEqual(a: Seg, b: Seg): boolean {
  if (a === b) return true;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "md":
      return a.text === (b as typeof a).text;
    case "widget":
      return a.body === (b as typeof a).body && a.bare === (b as typeof a).bare;
    case "chart":
    case "note":
    case "answer":
      return a.body === (b as typeof a).body;
    case "media":
      return a.src === (b as typeof a).src && a.alt === (b as typeof a).alt;
    case "sticker":
      return a.src === (b as typeof a).src;
    case "pending":
      return a.what === (b as typeof a).what;
    case "open":
      return a.note === (b as typeof a).note && a.side === (b as typeof a).side;
    case "cards": {
      const ba = (b as typeof a).attrs;
      const ak = Object.keys(a.attrs);
      const bk = Object.keys(ba);
      return ak.length === bk.length && ak.every((k) => a.attrs[k] === ba[k]);
    }
    case "row": {
      const br = b as typeof a;
      return (
        a.widths.length === br.widths.length &&
        a.widths.every((w, i) => w === br.widths[i]) &&
        a.cols.length === br.cols.length &&
        a.cols.every((col, i) => col.length === br.cols[i].length && col.every((s, j) => segEqual(s, br.cols[i][j])))
      );
    }
    case "aside": {
      const bs = b as typeof a;
      return (
        a.side === bs.side &&
        a.width === bs.width &&
        a.aside.length === bs.aside.length &&
        a.body.length === bs.body.length &&
        a.aside.every((s, i) => segEqual(s, bs.aside[i])) &&
        a.body.every((s, i) => segEqual(s, bs.body[i]))
      );
    }
  }
}

/** One thing a reply shows that isn't text. */
export const RichBlock = memo(
  function RichBlock({ seg }: { seg: Exclude<Seg, { kind: "md" }> }) {
    const host = useContext(RichContext);
    switch (seg.kind) {
      case "widget":
        return <Widget body={seg.body} bare={seg.bare ?? true} />;
      case "chart":
        return <Chart body={seg.body} />;
      case "note":
        return <NoteBlocks body={seg.body} />;
      case "answer":
        return <AnswerCard body={seg.body} />;
      case "media":
        return <Media key={seg.src} src={seg.src} alt={seg.alt} />;
      case "sticker":
        return <Picture src={shownUrl(host, seg.src)} alt="" sticker />;
      case "cards":
        return <Cards attrs={seg.attrs} />;
      case "pending":
        return <Pending what={seg.what} />;
      case "open":
        return <OpenNote seg={seg} />;
      case "row":
        return <Row seg={seg} />;
      case "aside":
        return <Aside seg={seg} />;
    }
  },
  (prev, next) => segEqual(prev.seg, next.seg),
);
const OPENED_KEY = "etude.agent.opened";

/** A note the reply opens (`::open{note side}`):
 *  - From the right-side Etudex sidebar, opens the note immediately in Notebook beside the sidebar.
 *  - From full-screen Etudex (/agents), auto-opens silently in Notebook (`background: true`) without leaving Etudex;
 *    explicitly clicking the rendered button always redirects straight to that tab in Notebook (`background: false`). */
function OpenNote({ seg }: { seg: Extract<Seg, { kind: "open" }> }) {
  const { t, locale } = useI18n();
  const host = useContext(RichContext);
  const inEtudex = !!host.docked;
  const dispatchOpen = useCallback(
    (background: boolean) => {
      const detail: OpenNoteDetail = { note: seg.note, side: seg.side, conv: host.conv, mode: "tab", background };
      window.dispatchEvent(new CustomEvent(OPEN_NOTE_EVENT, { detail }));
      if (!detail.handled && !background) navigate(`/notes?id=${encodeURIComponent(seg.note)}`);
    },
    [seg.note, seg.side, host.conv],
  );
  useEffect(() => {
    const key = `${host.conv}|${seg.note}|${seg.side}`;
    const parsed = safeJsonParse<unknown>(localStorage.getItem(OPENED_KEY));
    const done = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
    if (done.includes(key)) return;
    try {
      localStorage.setItem(OPENED_KEY, JSON.stringify([...done, key].slice(-200)));
    } catch {}
    dispatchOpen(!!host.docked);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const openLabel = inEtudex
    ? locale.startsWith("pt")
      ? "Abrir no Caderno"
      : "Open in Notebook"
    : seg.side === "left"
      ? t("agent.rich.openedLeft")
      : seg.side === "top"
        ? t("agent.rich.openedTop")
        : seg.side === "bottom"
          ? t("agent.rich.openedBottom")
          : t("agent.rich.openedRight");
  return (
    <button
      type="button"
      onClick={() => dispatchOpen(false)}
      data-agent-open={seg.note}
      className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground outline-ring hover:text-foreground focus-visible:outline-2"
    >
      {inEtudex ? <BookOpen className="size-3.5" /> : <PanelRight className="size-3.5" />}
      {openLabel}
    </button>
  );
}

/** The things of a reply, in order: text runs as prose, the rest as their own blocks. */
function Segs({ segs }: { segs: Seg[] }) {
  return <>{segs.map((s, k) => (s.kind === "md" ? <RichMarkdown key={k} className="agent-prose" text={s.text} /> : <div key={k} className="achat-rich" data-agent-rich={s.kind}><RichBlock seg={s} /></div>))}</>;
}

/** A floated box (`:::aside … :::`) with the rest of the reply wrapping around it, like an encyclopedia's infobox. */
function Aside({ seg }: { seg: Extract<Seg, { kind: "aside" }> }) {
  return (
    <div className="achat-wrap">
      <div className="achat-flow">
        <aside className={cn("achat-aside", seg.side === "left" && "achat-aside-left")} style={{ width: seg.width }}>
          <Segs segs={seg.aside} />
        </aside>
        <Segs segs={seg.body} />
      </div>
    </div>
  );
}

/** Columns side by side (`:::row … :::col … :::`); they stack when the chat is too narrow for them. */
function Row({ seg }: { seg: Extract<Seg, { kind: "row" }> }) {
  return (
    <div className="achat-row-wrap">
      <div className="achat-row" data-cols={seg.cols.length} style={{ gridTemplateColumns: seg.widths.map((w) => `minmax(0, ${w}fr)`).join(" ") }}>
        {seg.cols.map((col, c) => (
          <div key={c} className="achat-col">
            <Segs segs={col} />
          </div>
        ))}
      </div>
    </div>
  );
}
