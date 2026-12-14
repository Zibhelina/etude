import { useEffect, useRef, useState } from "react";
import { Check, ImagePlus, Pencil, Snowflake, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { DECK_SKINS, getAnimatedSkinFx, isAnimatedSkin, skinUrl } from "@/lib/deck-skins";
import { useI18n } from "@/lib/i18n";
import { useEtudeSrc } from "@/lib/local-url";
import { leafOf } from "@/components/move-deck";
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

const groups = ["winter", "mythic", "engraved", "subjects", "collectibles"] as const;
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
  return (
    <Dialog open={props.open} onOpenChange={(open) => { if (!saving) props.onOpenChange(open); }}>
      <DialogContent className="max-w-2xl">
        <SkinGallery {...props} saving={saving} setSaving={setSaving} />
      </DialogContent>
    </Dialog>
  );
}

// Mounted with the dialog content: closing discards drafts without writing unused media.
function SkinGallery({ deck, skin, onOpenChange, onSaved, saving, setSaving }: SkinDialogProps & {
  saving: boolean; setSaving(value: boolean): void;
}) {
  const { t } = useI18n();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pick, setPick] = useState<string | File>(() => skin && skinUrl(skin) ? skin : `skin:${DECK_SKINS.winter[0]}`);
  const [validating, setValidating] = useState(false);
  const [local, setLocal] = useState<string>();
  const selected = typeof pick === "string" ? pick : undefined;
  const stored = useEtudeSrc(skinUrl(selected));
  const preview = selected === undefined ? local : stored;
  const edition = getAnimatedSkinFx(selected)?.edition;
  const tilt = useSkinFoilTilt(!!edition);
  const busy = saving || validating;
  const initialTab = groups.find((group) => DECK_SKINS[group].some((id) => skin === `skin:${id}`)) ?? groups[0];
  const name = selected?.startsWith("skin:") ? t(`decks.skin.art.${selected.slice(5)}`) : t("decks.icon.tabImage");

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
        <Tabs defaultValue={initialTab} className="min-w-0 gap-3">
          <TabsList className="skin-tabs w-full">
            {groups.map((group) => (
              <TabsTrigger key={group} value={group} data-winter-tab={group === "winter" || undefined}
                data-mythic-tab={group === "mythic" || undefined} className="px-1.5 text-[13px]">
                {group === "winter" && <Snowflake aria-hidden className="size-3.5 shrink-0" />}
                {group === "mythic" ? t("decks.skin.group.mythic") : t(`decks.skin.${group}`)}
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
