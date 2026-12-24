import { useEffect, useState } from "react";
import { Check, Gift, Minus, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { BigSwitch, Block } from "@/components/settings-ui";
import { usePhone } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { getPhoneDeckHeaderStyle, setPhoneDeckHeaderStyle, type PhoneDeckHeaderStyle } from "@/lib/deck-skins";
import { playSound, setSounds, useSounds } from "@/lib/sounds";
import { setReduceMotion, useReduceMotion, type ReduceMotionPref } from "@/lib/reduce-motion";
import { openWinterGreeting, useComposerSnow } from "@/lib/winter";
import { APP_ZOOM_MAX, APP_ZOOM_MIN, APP_ZOOM_PRESETS, stepAppZoom, useAppZoom } from "@/lib/app-zoom";
import { PSEUDO_LOCALE, fmtFixedPercent, useI18n, type LocalePreference } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useRevertibleSave } from "./theme-model.ts";

const PHONE_DECK_HEADER_CHOICES: { id: PhoneDeckHeaderStyle; label: string }[] = [
  { id: "full-bleed", label: "settings.phone.deckHeader.poster" },
  { id: "aura-stack", label: "settings.phone.deckHeader.aura" },
];

/** Phone-only Deck Detail header style selector: Full bleed poster top vs Adaptive top aura + card stack. */
export function PhoneDeckHeaderBlock() {
  const { t } = useI18n();
  const [style, setStyle] = useState<PhoneDeckHeaderStyle>(() => getPhoneDeckHeaderStyle());

  useEffect(() => {
    const sync = () => setStyle(getPhoneDeckHeaderStyle());
    window.addEventListener("etude:phone-deck-header-style", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("etude:phone-deck-header-style", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const choose = (next: PhoneDeckHeaderStyle) => {
    if (next === style) return;
    haptic("selection");
    setPhoneDeckHeaderStyle(next);
    setStyle(next);
  };

  return (
    <Block title={t("settings.phone.deckHeader.title")} description={t("settings.phone.deckHeader.description")}>
      <div role="radiogroup" aria-label={t("settings.phone.deckHeader.title")} data-phone-deck-header-style className="grid grid-cols-2 gap-3">
        {PHONE_DECK_HEADER_CHOICES.map((opt) => (
          <button key={opt.id} type="button" role="radio" aria-checked={style === opt.id} data-deck-header={opt.id} onClick={() => choose(opt.id)} className="phone-deck-header-choice">
            {/* A tiny deck screen: artwork, then the title, the button and two rows. */}
            <span className="phone-deck-header-art" aria-hidden="true">
              <i data-part="art" />
              <i data-part="title" />
              <i data-part="cta" />
              <i data-part="row" />
              <i data-part="row" />
            </span>
            <span className="phone-deck-header-label">
              {t(opt.label)}
              <Check className={cn("size-4 shrink-0 transition-opacity", style !== opt.id && "opacity-0")} strokeWidth={2.4} aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>
    </Block>
  );
}

export function WinterComposerSnowBlock() {
  const { t } = useI18n();
  const [enabled, setEnabled] = useComposerSnow();
  const title = t("settings.appearance.winter.composerSnowTitle");
  return (
    <Block
      title={title}
      description={t("settings.appearance.winter.composerSnowDescription")}
      aside={<BigSwitch id="winter-composer-snow" checked={enabled} onCheckedChange={setEnabled} aria-label={title} />}
    >
      <Button id="winter-open-greeting" variant="outline" size="sm" className="self-start" onClick={openWinterGreeting}>
        <Gift />{t("settings.appearance.winter.openGreeting")}
      </Button>
    </Block>
  );
}

/** Sounds: the pop when a to-do is ticked and the chime when a list is done. Saved with the collection. */
export function SoundsBlock() {
  const { t } = useI18n();
  const on = useSounds();
  const saver = useRevertibleSave(on, (v) => void setSounds(v, { save: false }));
  const flip = async (v: boolean) => {
    try {
      await saver.save(v, () => setSounds(v));
      if (v) playSound("tick");
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    }
  };
  return (
    <Block
      title={t("settings.appearance.sounds.title")}
      description={t("settings.appearance.sounds.description")}
      aside={<BigSwitch id="sounds" checked={on} onCheckedChange={flip} aria-label={t("settings.appearance.sounds.title")} />}
    />
  );
}

/** Reduce motion: follow OS ("system"), force reduced ("on"), or keep full motion ("off"). Saved with the collection. */
export function ReduceMotionBlock() {
  const { t } = useI18n();
  const phone = usePhone();
  const pref = useReduceMotion();
  const saver = useRevertibleSave(pref, (v) => void setReduceMotion(v, { save: false }));
  const pick = async (next: ReduceMotionPref) => {
    if (next === pref) return;
    try {
      await saver.save(next, () => setReduceMotion(next));
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    }
  };
  const opts: { id: ReduceMotionPref; label: string }[] = [
    { id: "system", label: t("settings.appearance.reduceMotion.system") },
    { id: "on", label: t("settings.appearance.reduceMotion.on") },
    { id: "off", label: t("settings.appearance.reduceMotion.off") },
  ];
  return (
    <Block
      title={t("settings.appearance.reduceMotion.title")}
      description={t("settings.appearance.reduceMotion.description")}
      stackAside={phone}
      aside={
        <div
          role="radiogroup"
          aria-label={t("settings.appearance.reduceMotion.title")}
          className={phone ? "inline-flex items-center gap-1.5" : "settings-seg"}
        >
          {opts.map((o) => {
            const active = pref === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => void pick(o.id)}
                className={
                  phone
                    ? cn(
                        "h-9 rounded-[var(--et-r-control)] border-0 px-3.5 text-[13px] transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                        active
                          ? "bg-primary font-semibold text-primary-foreground"
                          : "bg-[var(--phone-wash,var(--secondary))] font-medium text-muted-foreground hover:text-foreground",
                      )
                    : undefined
                }
              >
                {o.label}
              </button>
            );
          })}
        </div>
      }
    />
  );
}

/** Device-local interface language picker (Automatic follows system/browser locale). */
export function LanguageBlock() {
  const { pref, systemLocale, setLocalePref, availableLocales, showPseudo, localeName, t } = useI18n();
  const autoLabel = t("settings.language.auto", { language: localeName(systemLocale) });
  return (
    <Block
      title={t("settings.language.title")}
      description={t("settings.language.description")}
      stackAside
      aside={
        <Select value={pref} onValueChange={(v) => setLocalePref(v as LocalePreference)}>
          <SelectTrigger aria-label={t("settings.language.ariaLabel")} className="w-full sm:w-[220px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="auto">{autoLabel}</SelectItem>
            {availableLocales.map((l) => (
              <SelectItem key={l.id} value={l.id}>
                {l.nativeName}
              </SelectItem>
            ))}
            {showPseudo && <SelectItem value={PSEUDO_LOCALE}>{t("settings.language.pseudo")}</SelectItem>}
          </SelectContent>
        </Select>
      }
    />
  );
}

/** Global zoom level: scales the whole app on this device (native WebContents zoom in desktop, CSS zoom in browsers). */
export function ZoomBlock() {
  const phone = usePhone();
  const { t } = useI18n();
  const [zoom, setZoom] = useAppZoom();
  const pct = Math.round(zoom * 100);
  return (
    <Block
      title={t("settings.appearance.zoom.title")}
      description={
        phone
          ? "Scales the interface on this device."
          : t("settings.appearance.zoom.description")
      }
      stackAside={!phone}
      aside={
        <div className="flex items-center gap-1.5">
          {pct !== 100 && (
            <Button variant="ghost" size="sm" className={cn("h-8 gap-1 px-2 text-xs text-muted-foreground", phone && "rounded-full")} onClick={() => setZoom(1)}>
              <RotateCcw className="size-3.5" />{t("settings.common.reset")}
            </Button>
          )}
          <div className={phone ? "flex items-center rounded-full border border-border/60 bg-foreground/[0.06] p-0.5 px-1" : "flex items-center settings-seg"}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(phone ? "size-8 rounded-full" : "size-7")}
              aria-label={t("settings.appearance.zoom.outAria")}
              disabled={zoom <= APP_ZOOM_MIN + 0.005}
              onClick={() => setZoom(stepAppZoom(zoom, -1))}
            >
              <Minus className="size-3.5" />
            </Button>
            <span data-app-zoom-value className="min-w-[3.25rem] text-center text-xs font-semibold tabular-nums">
              {fmtFixedPercent(pct / 100, 0)}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(phone ? "size-8 rounded-full" : "size-7")}
              aria-label={t("settings.appearance.zoom.inAria")}
              disabled={zoom >= APP_ZOOM_MAX - 0.005}
              onClick={() => setZoom(stepAppZoom(zoom, 1))}
            >
              <Plus className="size-3.5" />
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <Slider
          aria-label={t("settings.appearance.zoom.sliderAria")}
          min={Math.round(APP_ZOOM_MIN * 100)}
          max={Math.round(APP_ZOOM_MAX * 100)}
          step={5}
          value={[pct]}
          onValueChange={([v]) => typeof v === "number" && setZoom(v / 100)}
        />
        <div className={phone ? "grid grid-cols-6 gap-1.5" : "settings-seg self-start"}>
          {APP_ZOOM_PRESETS.map((p) => {
            const label = fmtFixedPercent(p, 0);
            const active = Math.abs(zoom - p) < 0.005;
            return (
              <button
                key={p}
                type="button"
                aria-pressed={active}
                onClick={() => setZoom(p)}
                className={
                  phone
                    ? cn(
                        "h-8 rounded-full text-[11.5px] font-medium tabular-nums transition-colors",
                        active
                          ? "bg-primary font-semibold text-primary-foreground"
                          : "bg-foreground/[0.06] text-foreground/85 active:bg-foreground/12",
                      )
                    : undefined
                }
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </Block>
  );
}
