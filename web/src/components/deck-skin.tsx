import { useEffect, useRef, useState } from "react";
import { Check, ImagePlus, Pencil, Snowflake, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { DECK_SKINS, getAnimatedSkinFx, getPhoneDeckHeaderStyle, isAnimatedSkin, setPhoneDeckHeaderStyle, skinUrl } from "@/lib/deck-skins";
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

interface SkinDialogProps {
  deck: string;
  skin?: string | null;
  open: boolean;
  onOpenChange(open: boolean): void;
  onSaved(skin: string | null): void;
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
      <DialogContent className="max-w-[800px]">
        <SkinGallery {...props} saving={saving} setSaving={setSaving} />
      </DialogContent>
    </Dialog>
  );
}

type SkinPickerProps = SkinDialogProps & { saving: boolean; setSaving(value: boolean): void };

const groupLabel = (group: (typeof groups)[number]) =>
  group === "studio" || group === "mythic" || group === "editorial" ? `decks.skin.group.${group}` : `decks.skin.${group}`;

/** The draft choice, an uploaded image included, and saving it. Shared by the dialog and the phone sheet. */
function useSkinDraft({ deck, onOpenChange, onSaved, saving, setSaving }: SkinPickerProps, initial: string) {
  const { t } = useI18n();
  const [pick, setPick] = useState<string | File>(initial);
  const [validating, setValidating] = useState(false);
  const [local, setLocal] = useState<string>();
  const selected = typeof pick === "string" ? pick : undefined;
  const stored = useEtudeSrc(skinUrl(selected));
  const preview = selected === undefined ? local : stored;
  const busy = saving || validating;

  useEffect(() => {
    if (typeof pick === "string") return;
    const url = URL.createObjectURL(pick);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [pick]);

  const chooseFile = async (file?: File) => {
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
      setPick(file);
    } catch {
      toast.error(t("decks.skin.invalid"));
    } finally {
      URL.revokeObjectURL(url);
      setValidating(false);
    }
  };

  const save = async (value: string | File | null) => {
    setSaving(true);
    try {
      let next: string | null;
      if (value instanceof File) {
        const media = await api.uploadMedia(value);
        if (media.kind !== "image") throw new Error(t("decks.skin.invalid"));
        next = `media:${media.file}`;
      } else next = value;
      const updated = await api.updateDeck(deck, { skin: next });
      onSaved(updated.config.skin ?? null);
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return { pick, setPick, selected, preview, busy, chooseFile, save };
}

const skinGroup = (skin?: string | null) => groups.find((group) => DECK_SKINS[group].some((id) => skin === `skin:${id}`)) ?? groups[0];

/** The phone's skin sheet: header style, groups, and a three-column gallery that starts with the user's own image. */
function PhoneSkinSheet(props: SkinPickerProps) {
  const { deck, skin, open, onOpenChange, saving } = props;
  const { t } = useI18n();
  const fileInput = useRef<HTMLInputElement>(null);
  const current = skin && skinUrl(skin) ? skin : "";
  const { pick, setPick, selected, preview, busy, chooseFile, save } = useSkinDraft(props, current);
  const [group, setGroup] = useState(() => skinGroup(skin));
  const [header, setHeader] = useState(getPhoneDeckHeaderStyle);
  const own = selected === undefined || selected.startsWith("media:");
  const changed = pick !== current;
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
            <button key={id} type="button" disabled={busy} aria-pressed={pick === value} onClick={() => { haptic("selection"); setPick(value); }}>
              <span className="pdr-skin-art">
                <img src={skinUrl(value)} alt="" loading="lazy" draggable={false} />
                {isAnimatedSkin(id) && <WinterSkinFx skin={value} mode="thumb" />}
                {pick === value && <i aria-hidden><Check className="size-3.5" strokeWidth={2.6} /></i>}
              </span>
              <span>{t(`decks.skin.art.${id}`)}</span>
            </button>
          );
        })}
      </div>
      {current && <button type="button" className="pdr-skin-remove" disabled={busy} onClick={() => void save(null)}><Trash2 className="size-4" aria-hidden />{t("decks.skin.remove")}</button>}
    </PhoneSheet>
  );
}

// Mounted with the dialog content: closing discards drafts without writing unused media.
function SkinGallery(props: SkinPickerProps) {
  const { deck, skin, onOpenChange, saving } = props;
  const { t } = useI18n();
  const fileInput = useRef<HTMLInputElement>(null);
  const { pick, setPick, selected, preview, busy, chooseFile, save } = useSkinDraft(props, skin && skinUrl(skin) ? skin : `skin:${DECK_SKINS.winter[0]}`);
  const edition = getAnimatedSkinFx(selected)?.edition;
  const tilt = useSkinFoilTilt(!!edition);
  const name = selected?.startsWith("skin:") ? t(`decks.skin.art.${selected.slice(5)}`) : t("decks.icon.tabImage");

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(skin ? "decks.skin.change" : "decks.skin.add")}</DialogTitle>
        <DialogDescription className="truncate">{leafOf(deck)}</DialogDescription>
      </DialogHeader>
      <div className="skin-gallery" onDragOver={(e) => e.preventDefault()} onDrop={(e) => {
        e.preventDefault();
        void chooseFile(e.dataTransfer.files[0]);
      }}>
        <div className="skin-preview" data-edition={edition}>
          <div className="skin-preview-stage" ref={tilt}>
            <div className="skin-face">
              {preview && <img src={preview} alt={name} draggable={false} />}
              {edition && <WinterSkinFx key={selected} skin={selected} mode="preview" />}
            </div>
          </div>
          <div className="flex min-w-0 flex-col items-center gap-3">
            <span className="text-center text-sm font-medium" aria-live="polite">
              {name}
              {edition && <span className="skin-edition">
                <Sparkles aria-hidden className="size-3" />
                {edition === "mythic" ? t("decks.skin.mythicEvent") : t("decks.skin.winterEvent")}
              </span>}
            </span>
            <input ref={fileInput} type="file" hidden accept={formats} onChange={(e) => {
              void chooseFile(e.target.files?.[0]);
              e.target.value = "";
            }} />
            <Button size="sm" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}>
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
                const label = t(`decks.skin.art.${id}`);
                return (
                  <button type="button" className="skin-face" key={id} aria-label={label} title={label} aria-pressed={value === pick}
                    aria-current={value === skin} disabled={busy} onClick={() => setPick(value)}>
                    <img src={skinUrl(value)} alt="" draggable={false} />
                    {isAnimatedSkin(id) && <WinterSkinFx skin={value} mode="thumb" />}
                    {value === skin && <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-white text-black shadow-sm"><Check className="size-3.5" /></span>}
                  </button>
                );
              })}
            </TabsContent>
          ))}
        </Tabs>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1 border-t pt-4">
        {skin && <Button variant="ghost" className="mr-auto px-2 text-destructive" disabled={busy} onClick={() => save(null)}><Trash2 />{t("decks.skin.remove")}</Button>}
        <Button variant="ghost" className="max-[480px]:hidden" disabled={saving} onClick={() => onOpenChange(false)}>{t("decks.common.cancel")}</Button>
        <Button disabled={busy || pick === skin} onClick={() => save(pick)}>{t("decks.common.save")}</Button>
      </div>
    </>
  );
}
