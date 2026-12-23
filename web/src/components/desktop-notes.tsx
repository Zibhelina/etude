import { memo, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { api, type LibraryStats, type NoteLook, type NoteSummary } from "@/lib/api";
import { BANNER_PRESETS } from "@/lib/banner";
import { defaultEditorialSkin, skinUrl } from "@/lib/deck-skins";
import type { HomeRecentItem, HomeSummary } from "@/lib/home";
import { useI18n } from "@/lib/i18n";
import { EtudeImg } from "@/lib/local-url";
import { navigate } from "@/lib/router";
import { addDaysKey, fromDayKey } from "@/pages/calendar/calendar-utils";
import { display } from "@/pages/notes/helpers";
import { useHomeShelf } from "./home-shelf";
import { ago, KindIcon, NotePreviewCard, type PreviewNote } from "./note-start";
import "./desktop-notes.css";

function NoteArt({ id, cover }: { id: string; cover?: NoteLook["cover"] }) {
  if (cover?.kind === "image") return <EtudeImg src={`/media/${cover.media}`} alt="" style={{ objectPosition: `50% ${cover.y}%` }} />;
  if (cover?.kind === "preset") {
    const preset = BANNER_PRESETS.find(p => p.id === cover.id);
    if (preset) return <div style={{ background: preset.bg }} />;
  }
  return <img alt="" src={skinUrl(defaultEditorialSkin(id))} loading="lazy" />;
}

type Shelf = ReturnType<typeof useHomeShelf>;

function NotesGroup({ notes, cards, limit, label, shelf, byId, items }: {
  notes: PreviewNote[];
  cards: boolean;
  limit: number;
  label?: string;
  shelf: Shelf;
  byId: Map<string, NoteSummary>;
  items: HomeRecentItem[];
}) {
  const { t, fmtNumber } = useI18n();
  const [expanded, setExpanded] = useState(false);
  if (!notes.length) return null;
  const visible = expanded ? notes : notes.slice(0, limit);
  return <div className="dh-notes-group">
    {label && <h3>{label}</h3>}
    <div className={cards ? "dh-note-cards" : "dh-note-files"}>
      {visible.map(note => {
        const row = byId.get(note.id);
        const parent = row?.parentId && byId.get(row.parentId);
        const where = parent ? display(parent) : undefined;
        const item = items.find(i => i.id === note.id);
        const time = note.opened ?? note.updated;
        return <NotePreviewCard key={note.id} note={note} where={where} onOpen={shelf.open}
          onPin={on => shelf.pin(note.id, on)} pinBusy={shelf.busy.has(note.id)}>
          {cards ? <div className="dh-note-card" aria-hidden="true">
            <div className="dh-note-art"><NoteArt id={note.id} cover={row?.look?.cover} /></div>
            <div className="dh-note-body">
              <b>{display(note)}</b>
              {item && "excerpt" in item && item.excerpt && <span>{item.excerpt}</span>}
              <small className="truncate">{where || ago(time)}</small>
            </div>
          </div> : <div className="dh-note-file" aria-hidden="true">
            <KindIcon n={note} />
            <span className="truncate">{display(note)}</span>
            {where && <small className="truncate">{where}</small>}
            <time dateTime={time}>{ago(time)}</time>
          </div>}
        </NotePreviewCard>;
      })}
    </div>
    {notes.length > limit && <button type="button" className="dh-note-more" aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}>
      {expanded ? t("stats.action.showFewer") : t("decks.detail.showMore", { n: fmtNumber(notes.length - limit) })}
    </button>}
  </div>;
}

export function DesktopNotes({ items, onOpen, onCreate, view, full }: {
  items: HomeRecentItem[];
  onOpen(id: string): void;
  onCreate(): void;
  view: "both" | "cards" | "list";
  full: boolean;
}) {
  const { t } = useI18n();
  const shelf = useHomeShelf(items, onOpen);
  const { list, pins, recent, unavailable, inNotebook } = shelf;
  const byId = useMemo(() => new Map(list?.map(n => [n.id, n])), [list]);
  // Imported pages may have no visit history yet.
  const files = useMemo(() => {
    const live = inNotebook ? recent.filter(n => byId.has(n.id)) : recent;
    if (!list || live.length >= 12) return live;
    const included = new Set(live.map(n => n.id));
    const other = list.filter(n => !n.pinned && n.kind !== "folder" && !included.has(n.id))
      .sort((a, b) => b.updated.localeCompare(a.updated));
    return [...live, ...other.slice(0, 12 - live.length)];
  }, [list, byId, recent, inNotebook]);
  if (!list) return <div className="dh-notes-empty" aria-busy="true">{t("decks.common.loading")}</div>;
  if (!pins.length && !files.length) return <div className="dh-notes-empty">
    {unavailable ? <>
      {t("notes.database.unavailable")}
      <button type="button" onClick={() => navigate("/notes")}>{t("settings.onboarding.openNotebook")}</button>
    </> : <>
      {t("home.desktop.noNotes")}
      <button type="button" onClick={onCreate}><Plus size={14} />{t("notes.menu.newPage")}</button>
    </>}
  </div>;
  const group = { shelf, byId, items };
  return <div className="dh-notes" data-full={full}>
    {view === "both" ? <>
      <NotesGroup {...group} key="pins" notes={pins} cards limit={full ? 4 : 2} label={t("notes.start.pinned")} />
      <NotesGroup {...group} key="files" notes={files} cards={false} limit={full ? 6 : 5} label={t("stats.activity.group.files")} />
    </> : <NotesGroup {...group} key={view} notes={[...pins, ...files]} cards={view === "cards"}
      limit={full ? 8 : view === "cards" ? 4 : 6} />}
  </div>;
}

const weeks = 26;
const days = weeks * 7;

export const DesktopActivity = memo(function DesktopActivity({ summary }: { summary: HomeSummary }) {
  const { t, fmtDate, fmtNumber } = useI18n();
  const [stats, setStats] = useState<LibraryStats | null>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    void api.libraryStats(days).then(data => {
      if (live) setStats(data);
    }, () => {
      if (live) setStats(null);
    });
    return () => { live = false; };
  }, [summary, retry]);

  if (stats === undefined) return <div className="dh-activity" aria-busy="true">{t("decks.common.loading")}</div>;
  if (!stats) return <button className="dh-note-more" type="button" onClick={() => {
    setStats(undefined);
    setRetry(n => n + 1);
  }}>{t("notes.database.unavailable")} · {t("home.error.tryAgain")}</button>;
  const counts = new Map(stats.days.map(d => [d.day, d.reviews]));
  const cells = Array.from({ length: days }, (_, i) => {
    const day = addDaysKey(stats.today.day, i - days + 1);
    return { day, reviews: counts.get(day) ?? 0 };
  });
  const max = Math.max(1, ...cells.map(c => c.reviews));
  const total = cells.reduce((sum, c) => sum + c.reviews, 0);
  const reviews = (count: number) => t("editor.common.reviewCount", { count, n: fmtNumber(count) });
  const label = `${t("stats.span.weeks", { count: weeks, n: fmtNumber(weeks) })} · ${reviews(total)}`;
  return <div className="dh-activity">
    <p>{label}</p>
    <div className="dh-activity-grid" role="img" aria-label={label}>
      {cells.map(c => <i key={c.day} title={`${fmtDate(fromDayKey(c.day), { month: "short", day: "numeric" })} · ${reviews(c.reviews)}`}
        style={{ opacity: c.reviews ? 0.24 + 0.76 * Math.sqrt(c.reviews / max) : 0.09 }} />)}
    </div>
  </div>;
});
