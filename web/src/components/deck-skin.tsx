import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ImagePlus, Pencil, Plus, Snowflake, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import {
  DECK_SKINS,
  catalogueSkinBundle,
  catalogueSkinSlots,
  classifyImageAspectRatio,
  getAnimatedSkinFx,
  getPhoneDeckHeaderStyle,
  isAnimatedSkin,
  setPhoneDeckHeaderStyle,
  skinSlotUrl,
  skinUrl,
  type DeckSkinBundle,
  type DeckSkinSlot,
} from "@/lib/deck-skins";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useEtudeSrc } from "@/lib/local-url";
import { usePhone } from "@/lib/phone";
import { leafOf } from "@/components/move-deck";
import { PhoneSheet } from "@/components/phone-decks-sheets";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSkinFoilTilt, WinterSkinFx } from "./winter-skin-fx";
import "./deck-skin.css";

export function SkinCard({ src, skin, onClick, onError }: {
  src: string; skin?: string | null; onClick(): void; onError(): void;
}) {
  const { t } = useI18n();
  const label = t("decks.skin.change");
  const fx = getAnimatedSkinFx(skin);
  const tilt = useSkinFoilTilt(!!fx);
  return (
    <button type="button" ref={tilt} className="skin-card" data-animated-skin={fx?.kind} aria-label={label} title={label} onClick={onClick}>
      <span className="skin-face">
        <img src={src} alt="" draggable={false} onError={onError} />
        {fx && <WinterSkinFx skin={skin} mode="card" />}
        <span className="skin-edit"><Pencil className="size-3.5" />{label}</span>
      </span>
    </button>
  );
}

export function SkinButton({ skin, onClick }: { skin?: string | null; onClick(): void }) {
  const { t } = useI18n();
  const label = t(skin ? "decks.skin.change" : "decks.skin.add");
  return (
    <Button variant="ghost" size="icon" className="size-10 shrink-0 text-muted-foreground hover:text-foreground" aria-label={label} title={label} onClick={onClick}>
      <ImagePlus className="size-4 phone:size-[18px]" />
    </Button>
  );
}

const groups = ["editorial", "studio", "winter", "mythic", "engraved", "subjects", "collectibles"] as const;
const formats = ".png,.jpg,.jpeg,.webp,.gif,.avif";
const SLOT_ORDER: readonly DeckSkinSlot[] = ["banner", "card", "square"];
const SLOT_LABELS: Record<DeckSkinSlot, string> = { banner: "Banner", card: "Card", square: "Square" };

type CustomDraftSlots = Partial<Record<DeckSkinSlot, string | File>>;
type SkinDraftPick =
  | { kind: "builtin"; id: string }
  | { kind: "custom"; slots: CustomDraftSlots };

interface SkinDialogProps {
  deck: string;
  skin?: string | null;
  skinBundle?: DeckSkinBundle | null;
  open: boolean;
  onOpenChange(open: boolean): void;
  onSaved(skin: string | null, skinBundle?: DeckSkinBundle | null): void;
}

export function SkinDialog(props: SkinDialogProps) {
  const [saving, setSaving] = useState(false);
  // Always mounted on a phone, so the sheet can animate away; a new key per opening drops the draft.
  const [visit, setVisit] = useState(0);
  const phone = usePhone();
  const { open } = props;
  useEffect(() => { if (open) setVisit((n) => n + 1); }, [open]);
  if (phone) return visit ? <PhoneSkinSheet key={visit} {...props} saving={saving} setSaving={setSaving} /> : null;
  return (
    <Dialog open={props.open} onOpenChange={(open) => { if (!saving) props.onOpenChange(open); }}>
      <DialogContent className="max-w-[820px]">
        <SkinGallery {...props} saving={saving} setSaving={setSaving} />
      </DialogContent>
    </Dialog>
  );
}

type SkinPickerProps = SkinDialogProps & { saving: boolean; setSaving(value: boolean): void };

const groupLabel = (group: (typeof groups)[number]) =>
  group === "studio" || group === "mythic" || group === "editorial" ? `decks.skin.group.${group}` : `decks.skin.${group}`;

function initialDraft(skin?: string | null, skinBundle?: DeckSkinBundle | null, fallbackBuiltin?: string): SkinDraftPick {
  if (skinBundle && Object.keys(skinBundle).length > 0) {
    const slots: CustomDraftSlots = {};
    for (const slot of SLOT_ORDER) {
      if (skinBundle[slot]) slots[slot] = skinBundle[slot];
    }
    if (Object.keys(slots).length > 0) return { kind: "custom", slots };
  }
  if (skin?.startsWith("media:") && skinUrl(skin)) {
    return { kind: "custom", slots: { card: skin } };
  }
  if (skin?.startsWith("skin:") && skinUrl(skin)) {
    return { kind: "builtin", id: skin };
  }
  return { kind: "builtin", id: fallbackBuiltin ?? "" };
}

function sameDraft(a: SkinDraftPick, b: SkinDraftPick): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "builtin" && b.kind === "builtin") return a.id === b.id;
  if (a.kind === "custom" && b.kind === "custom") {
    return SLOT_ORDER.every((s) => a.slots[s] === b.slots[s]);
  }
  return false;
}

/** Shared bundle-aware draft state for both desktop gallery and phone sheet. */
function useSkinDraft(
  { deck, skin, skinBundle, onOpenChange, onSaved, saving, setSaving }: SkinPickerProps,
  fallbackBuiltin?: string,
) {
  const { t } = useI18n();
  const initial = useMemo(() => initialDraft(skin, skinBundle, fallbackBuiltin), [skin, skinBundle, fallbackBuiltin]);
  const [pick, setPick] = useState<SkinDraftPick>(initial);
  const [validating, setValidating] = useState(false);
  const [previewSlot, setPreviewSlot] = useState<DeckSkinSlot>(() => {
    if (initial.kind === "custom") {
      return initial.slots.card ? "card" : initial.slots.square ? "square" : "banner";
    }
    return "card";
  });
  const [objectUrls, setObjectUrls] = useState<Partial<Record<DeckSkinSlot, string>>>({});

  // Create and revoke blob URLs for any local File entries in custom slots.
  useEffect(() => {
    if (pick.kind !== "custom") {
      setObjectUrls({});
      return;
    }
    const created: Partial<Record<DeckSkinSlot, string>> = {};
    for (const slot of SLOT_ORDER) {
      const val = pick.slots[slot];
      if (val instanceof File) created[slot] = URL.createObjectURL(val);
    }
    setObjectUrls(created);
    return () => {
      for (const u of Object.values(created)) if (u) URL.revokeObjectURL(u);
    };
  }, [pick]);

  const builtinId = pick.kind === "builtin" ? pick.id : undefined;
  const builtinSlots = useMemo(() => (builtinId ? catalogueSkinBundle(builtinId) : {}), [builtinId]);

  const availableSlots: DeckSkinSlot[] = useMemo(() => {
    if (pick.kind === "builtin") {
      return SLOT_ORDER.filter((s) => Boolean(builtinSlots[s]));
    }
    return SLOT_ORDER.filter((s) => Boolean(pick.slots[s]));
  }, [pick, builtinSlots]);

  const activeSlot: DeckSkinSlot = availableSlots.includes(previewSlot)
    ? previewSlot
    : (availableSlots.includes("card") ? "card" : (availableSlots[0] ?? "card"));

  const activeRawRef = pick.kind === "builtin"
    ? undefined
    : typeof pick.slots[activeSlot] === "string"
      ? (pick.slots[activeSlot] as string)
      : undefined;
  const storedCustom = useEtudeSrc(activeRawRef ? skinSlotUrl(activeRawRef, activeSlot) ?? skinUrl(activeRawRef) : undefined);
  const preview = pick.kind === "builtin"
    ? (builtinSlots[activeSlot] ?? builtinSlots.card ?? builtinSlots.square ?? builtinSlots.banner)
    : (objectUrls[activeSlot] ?? storedCustom);

  const busy = saving || validating;

  const chooseFile = async (file?: File, targetSlot?: DeckSkinSlot) => {
    if (!file || busy) return;
    if (!/\.(png|jpe?g|webp|gif|avif)$/i.test(file.name) || !file.size || file.size > 8 * 1024 * 1024) {
      return void toast.error(t("decks.skin.invalid"));
    }
    setValidating(true);
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const slot = targetSlot ?? classifyImageAspectRatio(img.naturalWidth, img.naturalHeight);
      setPick((prev) => ({
        kind: "custom",
        slots: { ...(prev.kind === "custom" ? prev.slots : {}), [slot]: file },
      }));
      setPreviewSlot(slot);
    } catch {
      toast.error(t("decks.skin.invalid"));
    } finally {
      URL.revokeObjectURL(url);
      setValidating(false);
    }
  };

  const clearCustomSlot = (slot: DeckSkinSlot) => {
    setPick((prev) => {
      if (prev.kind !== "custom") return prev;
      const next: CustomDraftSlots = { ...prev.slots };
      delete next[slot];
      if (!Object.keys(next).length) {
        return { kind: "builtin", id: fallbackBuiltin ?? "" };
      }
      return { kind: "custom", slots: next };
    });
  };

  const selectBuiltin = (id: string) => {
    setPick({ kind: "builtin", id });
    const nextSlots = catalogueSkinBundle(id);
    if (!nextSlots[previewSlot]) {
      setPreviewSlot(nextSlots.card ? "card" : nextSlots.square ? "square" : "banner");
    }
  };

  const save = async (nextDraft: SkinDraftPick | null) => {
    setSaving(true);
    try {
      if (nextDraft === null) {
        const updated = await api.updateDeck(deck, { skin: null });
        onSaved(updated.config.skin ?? null, updated.config.skinBundle ?? null);
        onOpenChange(false);
        return;
      }
      if (nextDraft.kind === "builtin") {
        const updated = await api.updateDeck(deck, { skin: nextDraft.id || null });
        onSaved(updated.config.skin ?? null, updated.config.skinBundle ?? null);
        onOpenChange(false);
        return;
      }
      const resolvedBundle: DeckSkinBundle = {};
      for (const slot of SLOT_ORDER) {
        const entry = nextDraft.slots[slot];
        if (!entry) continue;
        if (entry instanceof File) {
          const media = await api.uploadMedia(entry);
          if (media.kind !== "image") throw new Error(t("decks.skin.invalid"));
          resolvedBundle[slot] = `media:${media.file}`;
        } else {
          resolvedBundle[slot] = entry;
        }
      }
      const updated = await api.updateDeck(deck, { skinBundle: resolvedBundle });
      onSaved(updated.config.skin ?? null, updated.config.skinBundle ?? null);
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const changed = !sameDraft(pick, initial);
  return {
    pick,
    builtinId,
    availableSlots,
    activeSlot,
    setPreviewSlot,
    preview,
    busy,
    changed,
    chooseFile,
    clearCustomSlot,
    selectBuiltin,
    save,
  };
}

const skinGroup = (skin?: string | null) => groups.find((group) => DECK_SKINS[group].some((id) => skin === `skin:${id}`)) ?? groups[0];

/** The phone's skin sheet: header style, groups, and a three-column gallery that starts with the user's own image. */
function PhoneSkinSheet(props: SkinPickerProps) {
  const { deck, skin, skinBundle, open, onOpenChange, saving } = props;
  const { t } = useI18n();
  const fileInput = useRef<HTMLInputElement>(null);
  const { pick, builtinId, preview, busy, changed, chooseFile, selectBuiltin, save } = useSkinDraft(props, "");
  const [group, setGroup] = useState(() => skinGroup(skin));
  const [header, setHeader] = useState(getPhoneDeckHeaderStyle);
  const own = pick.kind === "custom";
  const hasExisting = Boolean(skin || (skinBundle && Object.keys(skinBundle).length > 0));
  return (
    <PhoneSheet
      open={open}
      onClose={() => onOpenChange(false)}
      busy={saving}
      tall
      title={t("decks.skin.change")}
      description={leafOf(deck)}
      action={changed ? <button type="button" disabled={busy} onClick={() => { haptic("light"); void save(pick); }}>{t("decks.common.save")}</button> : undefined}
    >
      <div className="pdr-skin-header">
        <span id="pdr-skin-header">{t("decks.skin.headerStyle")}</span>
        <div className="pdr-choice" role="group" aria-labelledby="pdr-skin-header">
          {([["full-bleed", "decks.skin.headerFullBleed"], ["aura-stack", "decks.skin.headerAuraStack"]] as const).map(([style, label]) => (
            <button key={style} type="button" aria-pressed={header === style} onClick={() => {
              haptic("selection");
              setHeader(style);
              setPhoneDeckHeaderStyle(style);
            }}>{t(label)}</button>
          ))}
        </div>
      </div>
      <div className="pdr-skin-groups" role="group" aria-label={t("decks.skin.change")}>
        {groups.map((id) => (
          <button key={id} type="button" aria-pressed={group === id} onClick={() => { haptic("selection"); setGroup(id); }}>{t(groupLabel(id))}</button>
        ))}
      </div>
      <input ref={fileInput} type="file" hidden accept={formats} onChange={(e) => {
        void chooseFile(e.target.files?.[0]);
        e.target.value = "";
      }} />
      <div className="pdr-skin-grid">
        <button type="button" disabled={busy} aria-pressed={own} onClick={() => fileInput.current?.click()}>
          <span className={cn("pdr-skin-art", !(own && preview) && "is-upload")}>
            {own && preview ? <img src={preview} alt="" draggable={false} /> : <ImagePlus className="size-5" aria-hidden />}
          </span>
          <span>{t("decks.skin.upload")}</span>
        </button>
        {DECK_SKINS[group].map((id) => {
          const value = `skin:${id}`;
          return (
            <button key={id} type="button" disabled={busy} aria-pressed={builtinId === value} onClick={() => { haptic("selection"); selectBuiltin(value); }}>
              <span className="pdr-skin-art">
                <img src={skinUrl(value)} alt="" loading="lazy" draggable={false} />
                {isAnimatedSkin(id) && <WinterSkinFx skin={value} mode="thumb" />}
                {builtinId === value && <i aria-hidden><Check className="size-3.5" strokeWidth={2.6} /></i>}
              </span>
              <span>{t(`decks.skin.art.${id}`)}</span>
            </button>
          );
        })}
      </div>
      {hasExisting && <button type="button" className="pdr-skin-remove" disabled={busy} onClick={() => void save(null)}><Trash2 className="size-4" aria-hidden />{t("decks.skin.remove")}</button>}
    </PhoneSheet>
  );
}

// Mounted with the dialog content: closing discards drafts without writing unused media.
function SkinGallery(props: SkinPickerProps) {
  const { deck, skin, skinBundle, onOpenChange, saving } = props;
  const { t } = useI18n();
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadTargetSlot = useRef<DeckSkinSlot | undefined>(undefined);
  const fallback = `skin:${DECK_SKINS.studio[0]}`;
  const {
    pick,
    builtinId,
    availableSlots,
    activeSlot,
    setPreviewSlot,
    preview,
    busy,
    changed,
    chooseFile,
    clearCustomSlot,
    selectBuiltin,
    save,
  } = useSkinDraft(props, fallback);
  const edition = getAnimatedSkinFx(builtinId)?.edition;
  const tilt = useSkinFoilTilt(!!edition);
  const name = builtinId?.startsWith("skin:") ? t(`decks.skin.art.${builtinId.slice(5)}`) : t("decks.icon.tabImage");
  const hasExisting = Boolean(skin || (skinBundle && Object.keys(skinBundle).length > 0));
  const openUploadFor = (slot?: DeckSkinSlot) => {
    uploadTargetSlot.current = slot;
    fileInput.current?.click();
  };
  const slotSummary = availableSlots.map((s) => SLOT_LABELS[s]).join(" · ");

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(hasExisting ? "decks.skin.change" : "decks.skin.add")}</DialogTitle>
        <DialogDescription className="truncate">{leafOf(deck)}</DialogDescription>
      </DialogHeader>
      <div className="skin-gallery" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
        e.preventDefault();
        void chooseFile(e.dataTransfer.files[0]);
      }}>
        <div className="skin-preview" data-edition={edition}>
          <div className="skin-preview-stage" data-slot={activeSlot} ref={tilt}>
            <div className="skin-face" data-slot={activeSlot}>
              {preview && <img src={preview} alt={name} draggable={false} />}
              {edition && activeSlot === "card" && <WinterSkinFx key={builtinId} skin={builtinId} mode="preview" />}
            </div>
          </div>

          {pick.kind === "builtin" && availableSlots.length > 1 && (
            <div className="skin-slot-seg" role="group" aria-label="Preview format">
              {availableSlots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  aria-pressed={activeSlot === slot}
                  onClick={() => setPreviewSlot(slot)}
                >
                  {SLOT_LABELS[slot]}
                </button>
              ))}
            </div>
          )}

          {pick.kind === "custom" && (
            <div className="skin-custom-slots" role="group" aria-label="Bundle images">
              {SLOT_ORDER.map((slot) => {
                const filled = Boolean(pick.slots[slot]);
                return (
                  <div key={slot} className={cn("skin-slot-chip", filled && "is-filled", activeSlot === slot && "is-active")}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => (filled ? setPreviewSlot(slot) : openUploadFor(slot))}
                      title={filled ? `${SLOT_LABELS[slot]} (click to preview)` : `Add ${SLOT_LABELS[slot]} image`}
                    >
                      {filled ? <Check className="size-3" /> : <Plus className="size-3" />}
                      <span>{SLOT_LABELS[slot]}</span>
                    </button>
                    {filled && (
                      <button
                        type="button"
                        className="skin-slot-clear"
                        aria-label={`Remove ${SLOT_LABELS[slot]}`}
                        disabled={busy}
                        onClick={() => clearCustomSlot(slot)}
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex min-w-0 flex-col items-center gap-2">
            <span className="text-center text-sm font-medium" aria-live="polite">
              {name}
              {edition && <span className="skin-edition">
                <Sparkles aria-hidden className="size-3" />
                {edition === "mythic" ? t("decks.skin.mythicEvent") : t("decks.skin.winterEvent")}
              </span>}
            </span>
            {slotSummary && (
              <span className="skin-bundle-meta">{slotSummary}</span>
            )}
            <input ref={fileInput} type="file" hidden accept={formats} onChange={(e) => {
              void chooseFile(e.target.files?.[0], uploadTargetSlot.current);
              uploadTargetSlot.current = undefined;
              e.target.value = "";
            }} />
            <Button size="sm" variant="outline" disabled={busy} onClick={() => openUploadFor(pick.kind === "custom" ? activeSlot : undefined)}>
              <ImagePlus className="size-4" />{t("decks.skin.upload")}
            </Button>
          </div>
        </div>
        <Tabs defaultValue={skinGroup(skin)} className="min-w-0 gap-3">
          <TabsList className="skin-tabs w-full">
            {groups.map((group) => (
              <TabsTrigger key={group} value={group} data-winter-tab={group === "winter" || undefined}
                data-mythic-tab={group === "mythic" || undefined} className="px-2 text-[12.5px]">
                {group === "winter" && <Snowflake aria-hidden className="size-3.5 shrink-0" />}
                {t(groupLabel(group))}
              </TabsTrigger>
            ))}
          </TabsList>
          {groups.map((group) => (
            <TabsContent key={group} value={group} className="skin-grid">
              {DECK_SKINS[group].map((id) => {
                const value = `skin:${id}`;
                const slots = catalogueSkinSlots(value);
                const label = t(`decks.skin.art.${id}`);
                const title = slots.length > 1
                  ? `${label} (${slots.map((s) => SLOT_LABELS[s]).join(" · ")})`
                  : `${label} (Card)`;
                return (
                  <button type="button" className="skin-face" key={id} aria-label={label} title={title} aria-pressed={builtinId === value}
                    aria-current={value === skin && !skinBundle} disabled={busy} onClick={() => selectBuiltin(value)}>
                    <img src={skinUrl(value)} alt="" draggable={false} />
                    {isAnimatedSkin(id) && <WinterSkinFx skin={value} mode="thumb" />}
                    {slots.length > 1 && (
                      <span className="skin-bundle-badge" aria-hidden>{slots.length}×</span>
                    )}
                    {value === skin && !skinBundle && <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-white text-black shadow-sm"><Check className="size-3.5" /></span>}
                  </button>
                );
              })}
            </TabsContent>
          ))}
        </Tabs>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1 border-t pt-4">
        {hasExisting && <Button variant="ghost" className="mr-auto px-2 text-destructive" disabled={busy} onClick={() => save(null)}><Trash2 />{t("decks.skin.remove")}</Button>}
        <Button variant="ghost" className="max-[480px]:hidden" disabled={saving} onClick={() => onOpenChange(false)}>{t("decks.common.cancel")}</Button>
        <Button disabled={busy || !changed} onClick={() => save(pick)}>{t("decks.common.save")}</Button>
      </div>
    </>
  );
}
