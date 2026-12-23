import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, CircleCheck, FilePlus2, FileText, Pencil, Play, Plus, Search } from "lucide-react";
import { defaultEditorialSkin, skinUrl } from "@/lib/deck-skins";
import { layoutKey, readLayout, type Layout } from "@/lib/desktop-home-layout";
import type { HomeDeckRow, HomeSummary } from "@/lib/home";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { LazyDesktopNotes, LazyDesktopActivity } from "@/lib/lazy-pages";
import { EtudeImg } from "@/lib/local-url";
import { openDeckFinder } from "./deck-finder";
import { DesktopAgenda } from "./desktop-agenda";
import { DesktopLayout } from "./desktop-layout";
import { HomeBreakdown, HomeProgress } from "./home-primitives";

interface CanvasProps {
  summary: HomeSummary;
  decks: HomeDeckRow[];
  menu: ReactNode;
  primary: ReactNode;
  notices: ReactNode;
  suggestions: ReactNode;
  onPrimary(): void;
  onDeck(deck: HomeDeckRow): void;
  onNote(id: string): void;
  onCreate(): void;
  onAdd(): void;
}

function DeckShelf({ summary, decks, view, primary, onPrimary, onDeck, onAdd, onNote }: Pick<CanvasProps,
  "summary" | "decks" | "primary" | "onPrimary" | "onDeck" | "onAdd" | "onNote"> & { view: Layout["views"]["deck"] }) {
  const { t, fmtNumber } = useI18n();
  const [choice, setChoice] = useState<string>();
  const selected = decks.find(d => d.id === choice) ?? decks[0];
  const { today, state, progress } = summary;
  const caughtUp = state === "caught_up";
  const returning = state === "returning";
  const regular = !caughtUp && !returning;
  const total = today.dueTotal;
  const studySelected = regular && view === "covers" && !!selected;
  const art = (d: HomeDeckRow) => skinUrl(d.skin) ?? skinUrl(defaultEditorialSkin(d.name));
  const due = (n: number) => t("decks.common.countDue", { n: fmtNumber(n), count: n });
  const latest = progress.latestNote;

  const singleEarly = regular && view === "covers" && decks.length === 1 && state === "early" && !!selected;

  if (singleEarly) {
    return (
      <div className="dh-early-hero">
        <button type="button" className="dh-early-cover" onClick={() => onDeck(selected)} aria-label={selected.name + " · " + due(selected.due)}>
          <EtudeImg className="dh-aura" src={art(selected)} alt="" />
          <EtudeImg src={art(selected)} alt="" draggable={false} />
        </button>
        <div className="dh-early-body">
          <span className="dh-early-kicker">
            ≈ {t("stats.duration.minutes", { count: today.estimatedMinutes, n: fmtNumber(today.estimatedMinutes) })}
          </span>
          <h3>{selected.leaf}</h3>
          <HomeBreakdown review={selected.review} learning={selected.learning} news={selected.new} />
          <div className="dh-early-actions">
            <button type="button" className="dh-pill" aria-keyshortcuts="R" data-study-primary onClick={() => onDeck(selected)}>
              <Play size={13} fill="currentColor" />
              <span>{t("home.returning.studyDeck")} · {fmtNumber(selected.due)}</span>
            </button>
            <button type="button" className="dh-ghost" onClick={onAdd} aria-keyshortcuts="C">
              <Plus size={15} />{t("decks.detail.addCards")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>
    {caughtUp && decks.length > 0 && <p className="dh-tomorrow">{t("home.caughtUp.tomorrowLabel")}
      {view === "summary" && " · " + due(today.tomorrowDue)}
    </p>}
    {view === "covers" && decks.length > 0 && <div className="dh-covers">
      {decks.map(d => <button key={d.id} className="dh-cover" aria-pressed={selected === d} title={d.name}
        aria-label={d.name + " · " + due(d.due)}
        onClick={() => setChoice(d.id)} onDoubleClick={() => onDeck(d)}>
        <span className="dh-art">
          {selected === d && <EtudeImg className="dh-aura" src={art(d)} alt="" />}
          <EtudeImg src={art(d)} alt="" draggable={false} />
          <span aria-hidden>{fmtNumber(d.due)}</span>
        </span>
        <strong className="truncate">{d.leaf}</strong>
        <small>{due(d.due)}</small>
      </button>)}
    </div>}
    {view === "list" && decks.map(d => <div key={d.id} className="dh-deck-row">
      <EtudeImg width="38" height="38" alt="" src={art(d)} />
      <strong className="truncate" title={d.name}>{d.leaf}</strong>
      <span>{due(d.due)}</span>
      <HomeBreakdown review={d.review} learning={d.learning} news={d.new} />
      <button className="dh-pill" onClick={() => onDeck(d)}>
        {t(caughtUp ? "notes.editor.cards.openDeck" : "home.returning.studyDeck")}
      </button>
    </div>)}
    {view === "summary" && !caughtUp && <div className="dh-summary">
      <strong>{due(total)}</strong>
      <span>≈ {t("stats.duration.minutes", { count: today.estimatedMinutes, n: fmtNumber(today.estimatedMinutes) })}</span>
      <HomeBreakdown review={today.dueReview} learning={today.dueLearning} news={today.dueNew} />
      <HomeProgress done={today.done} due={total} />
    </div>}
    <div className="dh-study" aria-live="polite">
      {regular ? <button className="dh-pill" aria-keyshortcuts="R" data-study-primary
        onClick={() => studySelected ? onDeck(selected) : onPrimary()}>
        <Play size={13} fill="currentColor" />
        <span className="truncate">{studySelected ? t("home.returning.studyDeck") + " " + selected.leaf : t("home.desktop.studyAll")}</span>
        <span>· {fmtNumber(studySelected ? selected.due : total)}</span>
      </button> : primary}
      {studySelected && <>
        <HomeBreakdown review={selected.review} learning={selected.learning} news={selected.new} />
        {total > selected.due && <button className="dh-link" onClick={onPrimary}>
          {t("home.desktop.orStudyAll", { n: fmtNumber(total), count: total })}<ChevronRight size={14} />
        </button>}
      </>}
      {caughtUp && latest && <button className="dh-link" onClick={() => onNote(latest.id)}>
        <FileText size={15} />{t("home.caughtUp.openRecentNote")}
      </button>}
      {returning && <span>{t("home.returning.noNew")}</span>}
      <button className="dh-link dh-add" onClick={onAdd} aria-keyshortcuts="C"><Plus size={15} />{t("decks.detail.addCards")}</button>
    </div>
  </>;
}

export function DesktopCanvas(props: CanvasProps) {
  const { summary, menu, notices, primary, suggestions, onPrimary, onNote, onCreate, onAdd } = props;
  const { today, state, lead, progress } = summary;
  const { t, fmtDate, fmtNumber } = useI18n();
  const [layout, setLayout] = useState(readLayout);
  const [editing, setEditing] = useState(false);
  const [blocks, setBlocks] = useState("");
  const edit = useRef<HTMLButtonElement>(null);
  const onProgress = useCallback((done: number, total: number) =>
    setBlocks(total ? t("home.desktop.blocks", { done: fmtNumber(done), total: fmtNumber(total), count: total }) : ""), [t, fmtNumber]);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === layoutKey) setLayout(readLayout());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const change = (next: Layout) => {
    setLayout(next);
    try { localStorage.setItem(layoutKey, JSON.stringify(next)); } catch { /* Keep session layout. */ }
  };
  const now = new Date();
  const hour = now.getHours();
  const caughtUp = state === "caught_up";
  const returning = state === "returning";
  const study = lead === "study";
  const has = (id: string) => layout.sections.some(s => s.id === id && !s.hidden);
  const title = lead === "notes" ? progress.latestNote?.title || t("shell.nav.notebook")
    : lead === "agenda" ? t("shell.nav.agenda") : lead === "archive" ? t("shell.nav.archive")
    : lead === "watch" ? summary.watchDeck : lead === "course" ? summary.course?.name
    : caughtUp ? t(today.done ? "home.caughtUp.headlineDone" : "home.caughtUp.headlineIdle")
    : returning ? t("home.returning.headlineA")
    : t(hour < 12 ? "home.greeting.morning" : hour < 18 ? "home.greeting.afternoon" : "home.greeting.evening");
  const status = caughtUp ? [
    today.done > 0 && t("home.caughtUp.reviewedCount", { count: today.done, n: fmtNumber(today.done) }),
    today.tomorrowDue ? t("home.caughtUp.tomorrowScheduled", { count: today.tomorrowDue, n: fmtNumber(today.tomorrowDue) })
      : t("home.caughtUp.tomorrowEmpty"),
  ] : returning ? [t("home.returning.headlineB"), t("home.returning.warmupMinutes")]
    : [study && t("stats.forecast.tipDue", { count: today.dueTotal, n: fmtNumber(today.dueTotal) }), has("agenda") && blocks];
  return <div className="dh-column">
    <header className="dh-pulse">
      <div>
        <button className="dh-date" onClick={() => navigate("/agenda")} title={t("shell.nav.agenda")}>
          {fmtDate(now, { weekday: "long", month: "short", day: "numeric" })}
        </button>
        <h1>{caughtUp && <CircleCheck size={30} />}{title}</h1>
        <p>{status.filter(Boolean).join(" · ")}</p>
      </div>
      <div className="dh-actions">
        <button className="dh-ghost" onClick={() => openDeckFinder()} aria-keyshortcuts="Meta+K Control+K">
          <Search size={15} />{t("home.header.search")}
        </button>
        <button className="dh-ghost" onClick={onCreate} aria-keyshortcuts="N" title={t("home.notesOnly.newNote")}>
          <FilePlus2 size={15} />{t("home.actions.note")}
        </button>
        <button className="dh-ghost" ref={edit} aria-pressed={editing} onClick={() => setEditing(!editing)}>
          <Pencil size={15} />{t("decks.common.edit")}
        </button>
        {menu}
      </div>
    </header>
    {notices}
    {!study && <div className="dh-context">{primary}</div>}
    <DesktopLayout layout={layout} change={change} editing={editing} onEdit={on => {
      setEditing(on);
      if (!on) edit.current?.focus({ preventScroll: true });
    }}>
      {(id, full) => {
        switch (id) {
          case "deck": return study ? <DeckShelf {...props} view={layout.views.deck} />
            : <button className="dh-pill" onClick={onAdd} aria-keyshortcuts="C"><Plus size={15} />{t("decks.detail.addCards")}</button>;
          case "agenda": return <DesktopAgenda summary={summary} view={layout.views.agenda} onStudy={onPrimary} onProgress={onProgress} />;
          case "notes": return <LazyDesktopNotes items={summary.jumpBackIn} onOpen={onNote}
            onCreate={onCreate} view={layout.views.notes} full={full} />;
          case "activity": return <LazyDesktopActivity summary={summary} />;
        }
      }}
    </DesktopLayout>
    {!editing && layout.sections.some(s => !s.hidden) && suggestions}
  </div>;
}
