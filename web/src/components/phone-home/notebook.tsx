import { useEffect, useMemo, useState } from "react";
import { ChevronRight, FileText, Plus } from "lucide-react";
import { api, type NoteDoc, type NotePreview, type NoteSummary } from "@/lib/api";
import { BANNER_PRESETS } from "@/lib/banner";
import { haptic } from "@/lib/haptics";
import { homeShelfNotes } from "@/lib/home-notes";
import { useI18n } from "@/lib/i18n";
import { useEtudeSrc } from "@/lib/local-url";
import { PatternSvg } from "@/components/profile-header";
import { PhonePenIcon, PhonePinIcon } from "@/components/phone-icons";
import type { HomeRecentItem } from "@/lib/home";
import { cn } from "@/lib/utils";
import { PHONE_HOME_VIEW_OPTIONS, type PhoneHomeNotebookView } from "./layout";
import { PhoneSectionViewPicker } from "./view-picker";
import { useRelativeShort } from "./shared";

function flattenDocText(nodes?: NoteDoc[]): string {
  if (!nodes?.length) return "";
  const parts: string[] = [];
  for (const node of nodes) {
    if (node.type === "text" && node.text) {
      parts.push(node.text);
    } else if (node.type === "mathInline" && typeof node.attrs?.latex === "string") {
      parts.push(node.attrs.latex);
    } else if (node.content?.length) {
      const inner = flattenDocText(node.content);
      if (inner) parts.push(inner);
    }
  }
  return parts.join("").replace(/\s+/g, " ").trim();
}

function excerptFromPreview(title: string, preview: NotePreview | undefined, recent: HomeRecentItem | undefined): string {
  if (preview?.blocks?.length) {
    const lines: string[] = [];
    for (let i = 0; i < preview.blocks.length && lines.length < 3; i++) {
      const block = preview.blocks[i];
      const text = flattenDocText(block.content);
      if (!text) continue;
      if (i === 0 && block.type === "heading" && text.toLowerCase() === title.trim().toLowerCase()) continue;
      lines.push(text);
    }
    if (lines.length) return lines.join(" · ");
  }
  if (preview?.head) {
    const clean = preview.head.replace(/\s+/g, " ").trim();
    if (clean) return clean;
  }
  if (recent && (recent.kind === "page" || recent.kind === "database") && recent.excerpt) {
    return recent.excerpt;
  }
  return "";
}

type ShelfNoteRow = {
  id: string;
  title: string;
  updated: string;
  opened?: string | null;
  pinned?: string | null;
  look?: NoteSummary["look"];
};

function PhoneNotebookCard({
  note,
  excerpt,
  pinBusy,
  onOpen,
  onPin,
}: {
  note: ShelfNoteRow;
  excerpt: string;
  pinBusy: boolean;
  onOpen(id: string): void;
  onPin(id: string, next: boolean): void;
}) {
  const { t } = useI18n();
  const formatWhen = useRelativeShort();
  const title = note.title.trim() || t("notes.untitled.page");
  const pinned = Boolean(note.pinned);
  const cover = note.look?.cover;
  const coverImagePath = cover?.kind === "image" ? `/media/${cover.media}` : null;
  const coverImageUrl = useEtudeSrc(coverImagePath);
  const coverY = cover?.kind === "image" ? cover.y : 45;
  const presetCover =
    cover?.kind === "preset"
      ? (BANNER_PRESETS.find((x) => x.id === cover.id) ?? BANNER_PRESETS[0])
      : null;
  const hasCover = Boolean((cover?.kind === "image" && coverImageUrl) || presetCover);

  return (
    <div className={cn("home-p-note", hasCover ? "is-cover" : "is-plain")} data-phone-home-note={note.id}>
      <button type="button" className="home-p-note-btn" onClick={() => onOpen(note.id)}>
        {hasCover && (
          <span
            className="home-p-note-cover"
            aria-hidden="true"
            style={presetCover ? { background: presetCover.bg } : undefined}
          >
            {cover?.kind === "image" && coverImageUrl ? (
              <img
                src={coverImageUrl}
                alt=""
                draggable={false}
                style={{ objectPosition: `50% ${coverY}%` }}
              />
            ) : presetCover ? (
              <PatternSvg pattern={presetCover.pattern} ink={presetCover.ink} />
            ) : null}
          </span>
        )}
        <span className="home-p-note-body">
          {!hasCover && (
            <span className="home-p-note-kicker">
              <FileText className="size-[12px] shrink-0 opacity-75" strokeWidth={1.85} aria-hidden="true" />
              <span>{t("home.phone.noteKicker", { when: formatWhen(note.updated) })}</span>
            </span>
          )}
          <strong>{title}</strong>
          {excerpt && <span className="home-p-note-excerpt">{excerpt}</span>}
        </span>
      </button>
      <button
        type="button"
        className="home-p-note-pin"
        aria-pressed={pinned}
        aria-label={pinned ? t("notes.start.unpinAria", { title }) : t("notes.start.pinAria", { title })}
        disabled={pinBusy}
        onClick={() => {
          haptic("selection");
          onPin(note.id, !pinned);
        }}
      >
        <PhonePinIcon className="size-[13px]" active={pinned} />
      </button>
    </div>
  );
}

/** Customizable Notebook module: Cards rail, List rows, or Expanded stack with quick actions. */
export function PhoneNotebookRail({
  items,
  view,
  onChangeView,
  onOpenNote,
  onOpenNotebook,
  onCreateNote,
}: {
  items: HomeRecentItem[];
  view: PhoneHomeNotebookView;
  onChangeView(next: PhoneHomeNotebookView): void;
  onOpenNote(id: string): void;
  onOpenNotebook(): void;
  onCreateNote(): void;
}) {
  const { t } = useI18n();
  const formatWhen = useRelativeShort();
  const [attempt, setAttempt] = useState(0);
  const [notes, setNotes] = useState<NoteSummary[] | null>(null);
  const [notesUnavailable, setNotesUnavailable] = useState(false);
  const [previews, setPreviews] = useState<Map<string, NotePreview>>(new Map());
  const [busy, setBusy] = useState<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    void Promise.allSettled([api.pinnedNotes(), api.recentNotes(12)]).then(([pinsRes, recentRes]) => {
      if (!live) return;
      const merged = new Map<string, NoteSummary>();
      if (recentRes.status === "fulfilled") {
        for (const n of recentRes.value) merged.set(n.id, n);
      }
      if (pinsRes.status === "fulfilled") {
        for (const n of pinsRes.value) merged.set(n.id, n);
      }
      const failed = pinsRes.status === "rejected" || recentRes.status === "rejected";
      setNotesUnavailable(failed);
      setNotes((prev) => failed && prev?.length ? prev : [...merged.values()]);
    });
    return () => {
      live = false;
    };
  }, [items, attempt]);

  const recentById = useMemo(() => {
    const map = new Map<string, HomeRecentItem>();
    for (const item of items) {
      if (item.kind === "page" || item.kind === "database" || item.kind === "canvas" || item.kind === "pdf") {
        map.set(item.id, item);
      }
    }
    return map;
  }, [items]);

  const cards = useMemo<ShelfNoteRow[]>(() => {
    if (!notes) return [];
    const pins = notes
      .filter((n) => n.pinned)
      .sort((a, b) => (a.pinned ?? "").localeCompare(b.pinned ?? ""));
    const opened = notes
      .filter((n) => n.opened && !n.pinned && n.kind !== "folder")
      .sort((a, b) => (b.opened ?? "").localeCompare(a.opened ?? ""));
    const combined = homeShelfNotes(pins, items, opened, 10);
    const byId = new Map(notes.map((n) => [n.id, n]));
    return combined.map((entry) => {
      const full = byId.get(entry.id);
      return {
        id: entry.id,
        title: full?.title ?? entry.title,
        updated: full?.updated ?? entry.updated,
        opened: full?.opened,
        pinned: full?.pinned,
        look: full?.look,
      };
    });
  }, [notes, items]);

  const previewKey = cards.map((c) => `${c.id}@${c.updated}`).join(",");
  useEffect(() => {
    if (!cards.length) return;
    let live = true;
    void api.notePreviews(cards.map((c) => c.id)).then(
      (list) => live && setPreviews(new Map(list.map((p) => [p.id, p]))),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [previewKey]);

  const togglePin = async (id: string, next: boolean) => {
    if (busy.has(id)) return;
    setBusy((prev) => new Set(prev).add(id));
    try {
      const updated = await api.pinNote(id, next);
      setNotes((prev) => [...(prev ?? []).filter((n) => n.id !== id), updated]);
    } catch {
      // Keep previous pin state if save failed.
    } finally {
      setBusy((prev) => {
        const nextSet = new Set(prev);
        nextSet.delete(id);
        return nextSet;
      });
    }
  };

  return (
    <section className="home-p-mod" aria-label={t("notes.notebook")}>
      <div className="home-p-mod-head">
        <div className="home-p-head-left">
          <h2>{t("notes.notebook")}</h2>
          <button
            type="button"
            className="home-p-mod-add"
            aria-label={t("notes.menu.newPage")}
            title={t("notes.menu.newPage")}
            onClick={() => {
              haptic("light");
              onCreateNote();
            }}
          >
            <Plus className="size-[15px]" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
        <div className="home-p-head-right">
          <PhoneSectionViewPicker
            sectionLabel={t("notes.notebook")}
            value={view}
            options={PHONE_HOME_VIEW_OPTIONS.notebook}
            onChange={onChangeView}
          />
          <button type="button" className="home-p-mod-link" onClick={onOpenNotebook}>
            {t("home.market.seeAll")}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      {!notes ? (
        <div
          className={view === "cards" ? "home-p-note-rail" : view === "list" ? "home-p-note-list" : "home-p-note-stack"}
          role="status"
          aria-label={t("decks.common.loading")}
        >
          {(view === "expanded" ? [0] : view === "cards" ? [0, 1] : [0, 1, 2]).map((i) => (
            <span key={i} className={cn("m-shimmer block shrink-0", view === "list" ? "my-2 h-[34px] rounded-[var(--et-r-sm)]" : "home-p-note")} />
          ))}
        </div>
      ) : !cards.length ? (
        <button
          type="button"
          className="home-p-note-empty"
          onClick={() => {
            haptic("light");
            if (notesUnavailable) {
              setNotes(null);
              setAttempt((n) => n + 1);
            } else onCreateNote();
          }}
        >
          <span className="home-p-note-empty-ic" aria-hidden="true">
            <PhonePenIcon className="size-[17px]" />
          </span>
          <span className="home-p-note-empty-copy">
            <strong>{notesUnavailable ? t("notes.graph.loadError") : t("home.phone.noNotes")}</strong>
            <small>{notesUnavailable ? t("home.error.tryAgain") : t("home.phone.noNotesHint")}</small>
          </span>
          <ChevronRight className="size-[15px] shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      ) : view === "list" ? (
        <div className="home-p-note-list">
          {cards.slice(0, 6).map((note) => (
            <button
              key={note.id}
              type="button"
              className="home-p-note-row"
              onClick={() => {
                haptic("light");
                onOpenNote(note.id);
              }}
            >
              {note.pinned ? (
                <PhonePinIcon className="size-[17px] shrink-0" />
              ) : (
                <FileText className="size-[17px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span className="home-p-note-row-main">
                <strong>{note.title.trim() || t("notes.untitled.page")}</strong>
                {note.updated && <small>{formatWhen(note.updated)}</small>}
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground/65" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <div
          className={cn(view === "expanded" ? "home-p-note-stack" : "home-p-note-rail")}
          data-no-swipe={view === "expanded" ? undefined : ""}
        >
          {cards.map((note) => (
            <PhoneNotebookCard
              key={note.id}
              note={note}
              excerpt={excerptFromPreview(note.title, previews.get(note.id), recentById.get(note.id))}
              pinBusy={busy.has(note.id)}
              onOpen={onOpenNote}
              onPin={(id, next) => void togglePin(id, next)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
