// A page's icon: an illustration from the deck-icon library, an emoji, or a picture of your own (in the
// collection's media, so it syncs later with the rest). Old pages stored a bare emoji; that still shows.
import { useMemo, useRef, useState } from "react";
import { ImagePlus, Search } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { artUrl, DECK_ART, EMOJI_SUGGESTIONS, parseDeckIcon, type DeckIconValue } from "@/lib/deck-icons";
import { isValidEmojiIcon, sanitizeBareNoteIcon } from "@/lib/note-icon-sanitize";
import { useEtudeSrc } from "@/lib/local-url";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";

const ART_GROUP_KEYS: Record<string, string> = {
  "Languages & writing": "decks.icon.artGroup.languages",
  Math: "decks.icon.artGroup.math",
  Science: "decks.icon.artGroup.science",
  "Body & medicine": "decks.icon.artGroup.body",
  Computing: "decks.icon.artGroup.computing",
  "Arts & music": "decks.icon.artGroup.arts",
  "History & society": "decks.icon.artGroup.history",
  "Geography & travel": "decks.icon.artGroup.geography",
  Nature: "decks.icon.artGroup.nature",
  "Games, sport & life": "decks.icon.artGroup.games",
  Study: "decks.icon.artGroup.study",
};

/** Resolves a stored note icon (`art:<id>`, `emoji:<emoji>`, `media:files/<image>`, or a valid bare emoji/symbol). */
export function resolveNoteIcon(icon: string | null | undefined): DeckIconValue {
  if (!icon) return null;
  const parsed = parseDeckIcon(icon);
  if (parsed) return parsed;
  const bare = sanitizeBareNoteIcon(icon);
  return bare ? { kind: "emoji", emoji: bare } : null;
}

/** The icon at `size` px, or a page glyph when the page has none or the icon is unrecognized (`fallback`). */
export function NoteIcon({ icon, size = 18, fallback = "📄", className }: { icon: string | null | undefined; size?: number; fallback?: string | null; className?: string }) {
  const v = resolveNoteIcon(icon);
  const media = useEtudeSrc(v?.kind === "media" ? v.src : null);
  const box = { width: size, height: size, maxWidth: size, maxHeight: size };
  if (!v) {
    return fallback ? (
      <span
        aria-hidden
        className={cn("av-emoji-glyph inline-flex shrink-0 items-center justify-center overflow-hidden leading-none select-none whitespace-nowrap", className)}
        style={{ ...box, fontSize: Math.round(size * 0.86) }}
      >
        {fallback}
      </span>
    ) : null;
  }
  return (
    <span aria-hidden className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden select-none whitespace-nowrap", className)} style={box}>
      {v.kind === "art" ? (
        <img src={v.src} alt="" draggable={false} className="size-full object-contain" />
      ) : v.kind === "media" ? (
        media && <img src={media} alt="" draggable={false} className="size-full rounded-[22%] object-cover" />
      ) : (
        <span className="av-emoji-glyph max-w-full overflow-hidden leading-none" style={{ fontSize: Math.round(size * 0.86) }}>{v.emoji}</span>
      )}
    </span>
  );
}

type Tab = "emoji" | "art" | "image";
const tabOf = (icon: string | null): Tab => (icon?.startsWith("art:") ? "art" : icon?.startsWith("media:") ? "image" : "emoji");

export function NoteIconPicker({ icon, onPick, onRemove }: { icon: string | null; onPick(icon: string): void; onRemove(): void }) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<Tab>(tabOf(icon));
  const [q, setQ] = useState("");
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    return DECK_ART.map((g) => {
      const groupName = ART_GROUP_KEYS[g.name] ? t(ART_GROUP_KEYS[g.name]) : g.name;
      return {
        ...g,
        displayName: groupName,
        icons: g.icons
          .map((i) => ({ ...i, displayLabel: t(`decks.icon.art.${i.id}`) }))
          .filter(
            (i) =>
              !s ||
              i.displayLabel.toLowerCase().includes(s) ||
              i.label.toLowerCase().includes(s) ||
              i.id.includes(s) ||
              groupName.toLowerCase().includes(s) ||
              g.name.toLowerCase().includes(s),
          ),
      };
    }).filter((g) => g.icons.length);
  }, [q, locale, t]);
  const upload = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      const m = await api.uploadMedia(f);
      if (m.kind !== "image") throw new Error(t("notes.editor.icon.notPictureError"));
      onPick(`media:${m.file}`);
    } catch (e) {
      toast.error(t("notes.editor.icon.usePictureError", { error: (e as Error).message }));
    } finally {
      setBusy(false);
    }
  };
  const tabs: [Tab, string][] = [["emoji", t("notes.editor.icon.tabEmoji")], ["art", t("notes.editor.icon.tabIllustration")], ["image", t("notes.editor.icon.tabImage")]];
  return (
    <div className="flex w-[20rem] flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <div role="tablist" className="flex gap-0.5 rounded-[8px] bg-muted p-0.5 text-[12.5px]">
          {tabs.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn("h-7 rounded-[6px] px-2.5 transition-colors", tab === k ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}>
              {l}
            </button>
          ))}
        </div>
        {icon && <button type="button" onClick={onRemove} className="h-7 rounded-[8px] px-2.5 text-[12.5px] text-muted-foreground hover:bg-accent hover:text-foreground">{t("notes.editor.common.remove")}</button>}
      </div>
      {tab === "emoji" && (
        <>
          <div className="grid grid-cols-8 gap-0.5">
            {EMOJI_SUGGESTIONS.map((e) => (
              <button key={e} type="button" aria-label={e} onClick={() => onPick(`emoji:${e}`)} className="av-emoji-glyph flex aspect-square items-center justify-center rounded-[7px] text-[20px] hover:bg-accent">{e}</button>
            ))}
          </div>
          <input
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              const trimmed = custom.trim();
              if (isValidEmojiIcon(trimmed)) onPick(`emoji:${trimmed}`);
            }}
            placeholder={t("notes.editor.icon.customEmojiPlaceholder")}
            aria-label={t("notes.editor.icon.customEmojiAria")}
            className="note-cards-input h-9"
          />
        </>
      )}
      {tab === "art" && (
        <>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("notes.editor.icon.searchIllustrations")} aria-label={t("notes.editor.icon.searchIllustrations")} className="note-cards-input h-9 !rounded-full" style={{ paddingLeft: 34, paddingRight: 14 }} />
          </div>
          <div className="max-h-72 overflow-y-auto pr-1">
            {groups.map((g) => (
              <div key={g.name} className="mb-2">
                <div className="note-fmt-head px-0.5">{g.displayName}</div>
                <div className="grid grid-cols-6 gap-0.5">
                  {g.icons.map((i) => (
                    <button key={i.id} type="button" title={i.displayLabel} aria-label={i.displayLabel} onClick={() => onPick(`art:${i.id}`)} className={cn("flex aspect-square items-center justify-center rounded-[9px] p-1 hover:bg-accent", icon === `art:${i.id}` && "bg-accent ring-2 ring-foreground/60")}>
                      <img src={artUrl(i.id)} alt="" draggable={false} className="size-full object-contain" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {!groups.length && <p className="py-5 text-center text-[13px] text-muted-foreground">{t("notes.editor.icon.noMatch", { query: q })}</p>}
          </div>
        </>
      )}
      {tab === "image" && (
        <>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => (void upload(e.target.files?.[0]), (e.target.value = ""))} />
          <button
            type="button"
            disabled={busy}
            onClick={() => file.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => (e.preventDefault(), void upload(e.dataTransfer.files?.[0]))}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border px-4 py-7 text-center hover:border-muted-foreground/60 hover:bg-accent/40"
          >
            {icon?.startsWith("media:") ? <NoteIcon icon={icon} size={56} /> : <ImagePlus className="size-7 text-muted-foreground" />}
            <span className="text-[13.5px] font-medium">{busy ? t("notes.editor.icon.adding") : t("notes.editor.icon.choosePicture")}</span>
            <span className="text-[12px] text-muted-foreground">{t("notes.editor.icon.dropHint")}</span>
          </button>
        </>
      )}
    </div>
  );
}
