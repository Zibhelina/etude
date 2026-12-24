import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, CircleCheck, FilePlus2, FileText, Pencil, Play, Plus, Search } from "lucide-react";
import { resolveSingleDeckCover, type DeckSkinSlot } from "@/lib/deck-skins";
import { useDeckCoverShape } from "@/lib/deck-cover-shape";
import { layoutKey, readLayout, type Layout } from "@/lib/desktop-home-layout";
import type { HomeDeckRow, HomeSummary } from "@/lib/home";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { LazyDesktopNotes, LazyDesktopActivity } from "@/lib/lazy-pages";
import { EtudeImg } from "@/lib/local-url";
import { openDeckFinder } from "./deck-finder";
import { DesktopAgenda } from "./desktop-agenda";
import { DesktopLayout } from "./desktop-layout";
import { HomeMeter, HomeTally } from "./home-primitives";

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

const art = (d: HomeDeckRow, slot: DeckSkinSlot = "square") =>
  resolveSingleDeckCover({ name: d.name, skin: d.skin, skinBundle: d.skinBundle }, slot, true);

function DeckShelf({ summary, decks, selected, onSelect, view, primary, onPrimary, onDeck, onAdd, onNote }: Pick<CanvasProps,
  "summary" | "decks" | "primary" | "onPrimary" | "onDeck" | "onAdd" | "onNote"> & {
  view: Layout["views"]["deck"]; selected?: HomeDeckRow; onSelect(id: string): void;
}) {
  const { t, fmtNumber } = useI18n();
  const [coverShape] = useDeckCoverShape();
  const { today, state, progress } = summary;
  const caughtUp = state === "caught_up";
  const returning = state === "returning";
  const regular = !caughtUp && !returning;
  const total = today.dueTotal;
  const due = (n: number) => t("decks.common.countDue", { n: fmtNumber(n), count: n });
  const cards = (n: number) => t("decks.common.cardsCount", { n: fmtNumber(n), count: n });
  const minutes = "≈ " + t("stats.duration.minutes", { count: today.estimatedMinutes, n: fmtNumber(today.estimatedMinutes) });
  const deckAction = t(caughtUp ? "notes.editor.cards.openDeck" : "home.returning.studyDeck");
  const latest = progress.latestNote;
  const add = <button type="button" className="dh-link dh-add" onClick={onAdd} aria-keyshortcuts="C"><Plus size={15} />{t("decks.detail.addCards")}</button>;
  const recentNote = caughtUp && latest && <button type="button" className="dh-link" onClick={() => onNote(latest.id)}>
    <FileText size={15} />{t("home.caughtUp.openRecentNote")}
  </button>;
  const studyAll = <button type="button" className="dh-pill" aria-keyshortcuts="R" data-study-primary onClick={onPrimary}>
    <Play size={13} fill="currentColor" />
    <span className="truncate">{t("home.desktop.studyAll")}</span>
    <span>· {fmtNumber(total)}</span>
  </button>;

  if (regular && view === "covers" && decks.length === 1 && state === "early" && selected) {
    return (
      <div className="dh-early-hero" data-shape={coverShape}>
        <button type="button" className="dh-early-cover" onClick={() => onDeck(selected)} aria-label={selected.name + " · " + due(selected.due)}>
          <span className="dh-aura" aria-hidden="true"><EtudeImg src={art(selected, coverShape)} alt="" /></span>
          <span className="dh-art">
            <EtudeImg src={art(selected, coverShape)} alt="" draggable={false} />
            <span className="dh-caption"><small>{cards(selected.cards)}</small><b>{selected.leaf}</b></span>
          </span>
        </button>
        <div className="dh-early-body">
          <span className="dh-early-kicker">{due(selected.due)} · {minutes}</span>
          <h3>{t("home.hero.earlyKicker")}</h3>
          <HomeTally news={selected.new} learning={selected.learning} review={selected.review} />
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

  if (view === "summary") {
    const reviewed = t("home.hero.reviewedToday", { count: today.done, n: fmtNumber(today.done) });
    const queueTitle = t(caughtUp ? "home.caughtUp.tomorrowLabel" : returning ? "home.returning.warmupLabel" : "home.hero.upNext");
    const Trigger = caughtUp ? ChevronRight : Play;
    return (
      <div className="dh-summary">
        <div className="dh-sum-card dh-sum-hero">
          <div className="dh-sum-head">
            <div className="dh-sum-count">
              <strong>{due(caughtUp ? today.tomorrowDue : total)}</strong>
              <span>{[caughtUp ? t("home.caughtUp.tomorrowLabel") : minutes, (!caughtUp || today.done > 0) && reviewed].filter(Boolean).join(" · ")}</span>
            </div>
            {regular ? studyAll : primary}
          </div>
          {today.done + total > 0 && <HomeMeter done={today.done} due={total} label={reviewed} />}
          <div className="dh-sum-foot">
            {!caughtUp && <HomeTally news={today.dueNew} learning={today.dueLearning} review={today.dueReview} />}
            {returning && <span>{t("home.returning.noNew")}</span>}
            {recentNote}
            {add}
          </div>
        </div>
        <div className="dh-sum-card dh-sum-queue" role="group" aria-label={queueTitle}>
          <span className="dh-sum-label" aria-hidden="true">{queueTitle}</span>
          {decks.slice(0, 3).map(d => (
            <button key={d.id} type="button" className="dh-sum-row" onClick={() => onDeck(d)} title={d.name}
              aria-label={`${deckAction} · ${d.name} · ${due(d.due)}`}>
              <span className="dh-thumb"><EtudeImg alt="" src={art(d)} draggable={false} /></span>
              <span className="dh-sum-name truncate">{d.leaf}</span>
              <span className="dh-due">{due(d.due)}</span>
              <span className="dh-sum-go" aria-hidden="true"><Trigger size={caughtUp ? 14 : 11} fill={caughtUp ? "none" : "currentColor"} /></span>
            </button>
          ))}
          {!decks.length && <p className="dh-sum-empty">{t(caughtUp ? "home.caughtUp.tomorrowEmpty" : "home.caughtUp.headlineIdle")}</p>}
        </div>
      </div>
    );
  }

  return <>
    {caughtUp && decks.length > 0 && <p className="dh-tomorrow">{t("home.caughtUp.tomorrowLabel")}</p>}
    {view === "covers" && decks.length > 0 && <div className="dh-covers" data-count={decks.length} data-shape={coverShape}>
      {selected && <span className="dh-aura" aria-hidden="true" style={{ gridColumn: `1 / span ${decks.length}` }}><EtudeImg src={art(selected, coverShape)} alt="" /></span>}
      {decks.map(d => {
        const isSelected = selected === d;
        return <div key={d.id} className="dh-cover" data-selected={isSelected || undefined}>
          <button type="button" className="dh-cover-hit" aria-pressed={isSelected} title={d.name}
            aria-label={d.name + " · " + due(d.due)}
            onClick={() => onSelect(d.id)} onDoubleClick={() => onDeck(d)}>
            <span className="dh-art">
              <EtudeImg src={art(d, coverShape)} alt="" draggable={false} />
              <span className="dh-caption">
                <small>{cards(d.cards)}</small><b>{d.leaf}</b><strong>{due(d.due)}</strong>
              </span>
            </span>
          </button>
          <button
            type="button"
            className="dh-cover-play"
            tabIndex={isSelected ? 0 : -1}
            aria-label={`${deckAction} · ${d.name}`}
            title={`${deckAction} · ${d.leaf}`}
            onClick={() => onDeck(d)}
          >
            <Play size={15} fill="currentColor" className="translate-x-px" />
          </button>
        </div>;
      })}
    </div>}
    {view === "list" && decks.length > 0 && <div className="dh-deck-list">
      {decks.map(d => {
        const parent = d.name.split("::").slice(0, -1).join(" › ");
        return <div key={d.id} className="dh-deck-row">
          <span className="dh-thumb"><EtudeImg alt="" src={art(d)} draggable={false} /></span>
          <span className="dh-deck-meta" title={d.name}>
            <strong className="truncate">{d.leaf}</strong>
            <small className="truncate">{parent && parent + " · "}{cards(d.cards)}</small>
          </span>
          <span className="dh-due">{due(d.due)}</span>
          <button type="button" className="dh-deck-go" onClick={() => onDeck(d)} aria-label={`${deckAction} · ${d.name}`}>{deckAction}</button>
        </div>;
      })}
    </div>}
    <div className="dh-study" aria-live="polite">
      {regular ? studyAll : primary}
      {regular && <HomeTally news={today.dueNew} learning={today.dueLearning} review={today.dueReview} />}
      {recentNote}
      {returning && <span>{t("home.returning.noNew")}</span>}
      {add}
    </div>
  </>;
}

export function DesktopCanvas(props: CanvasProps) {
  const { summary, decks, menu, notices, primary, suggestions, onPrimary, onNote, onCreate, onAdd } = props;
  const { today, state, lead, progress } = summary;
  const { t, fmtDate, fmtNumber } = useI18n();
  const [layout, setLayout] = useState(readLayout);
  const [editing, setEditing] = useState(false);
  const [blocks, setBlocks] = useState("");
  const [choice, setChoice] = useState<string>();
  const selected = decks.find(d => d.id === choice) ?? decks[0];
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
  return <div className="dh-canvas">
    {study && !caughtUp && !editing && selected && has("deck") && <div className="dh-top-aura" aria-hidden="true">
      <EtudeImg src={art(selected)} alt="" />
    </div>}
    <div className="dh-column">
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
          case "deck": return study ? <DeckShelf {...props} view={layout.views.deck} selected={selected} onSelect={setChoice} />
            : <button className="dh-pill" onClick={onAdd} aria-keyshortcuts="C"><Plus size={15} />{t("decks.detail.addCards")}</button>;
          case "agenda": return <DesktopAgenda summary={summary} view={layout.views.agenda} onStudy={onPrimary} onProgress={onProgress} />;
          case "notes": return <LazyDesktopNotes items={summary.jumpBackIn} onOpen={onNote}
            onCreate={onCreate} view={layout.views.notes} full={full} />;
          case "activity": return <LazyDesktopActivity summary={summary} />;
        }
      }}
    </DesktopLayout>
    {!editing && layout.sections.some(s => !s.hidden) && suggestions}
    </div>
  </div>;
}
