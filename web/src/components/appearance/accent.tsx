import { useEffect, useRef } from "react";
import { Check, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AccentWheel } from "@/components/accent-wheel";
import { Block, Group } from "@/components/settings-ui";
import { usePhone } from "@/lib/phone";
import { useI18n } from "@/lib/i18n";
import { ACCENTS, accentColor, resolveTheme, setAccent, toHex, useAccent, useScheme, type Theme } from "@/lib/theme";
import { themeLabel } from "@/lib/theme-label";
import { accentText } from "../../../../src/core/themes.ts";
import { cn } from "@/lib/utils";
import { ACCENT_LABEL_KEYS, useRevertibleSave } from "./theme-model.ts";

/** Accent color: one tap repaints buttons, the selected tab, links and charts over any theme. Synced. */
export function AccentGroup({ theme }: { theme: Theme }) {
  const { t } = useI18n();
  const phone = usePhone();
  const name = themeLabel(theme, t);
  const accent = useAccent();
  const scheme = useScheme();
  const own = resolveTheme(theme, scheme === "dark").vars["--highlight"];
  const custom = accent && !ACCENTS.some((a) => a.id === accent) ? accent : null;
  const accentLabel = (a: { id: string; name: string }) => (ACCENT_LABEL_KEYS[a.id] ? t(ACCENT_LABEL_KEYS[a.id]) : a.name);
  const preset = ACCENTS.find((a) => a.id === accent);
  const caption = preset ? accentLabel(preset) : custom ?? t("settings.appearance.accent.themeOwn");
  const timer = useRef<number | undefined>(undefined);
  const saver = useRevertibleSave(accent, (v) => void setAccent(v, { save: false }));
  const pick = (v: string | null, opts: { debounce?: boolean } = {}) => {
    const save = () =>
      saver.save(v, () => setAccent(v)).catch((e: Error) => {
        toast.error(t("settings.appearance.accent.saveFailed"), { description: e.message });
      });
    window.clearTimeout(timer.current);
    if (opts.debounce) {
      saver.hold();
      // Dragging in the color picker repaints live; it's saved once the hand stops.
      setAccent(v, { save: false });
      timer.current = window.setTimeout(save, 400);
    } else void save();
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const wheel = <AccentWheel value={custom} fallback={accentColor(accent && !custom ? accent : "blue", scheme)!} onChange={(h) => pick(h, { debounce: true })} onCommit={(h) => pick(h)} />;
  if (phone) {
    // The shipped themes are neutral ink on neutral paper, so their own accent reads as Monochrome.
    const monochrome = t("settings.phone.accent.monochrome");
    const labelOf = (id: string, fallback: string) => (id === "teal" ? t("settings.phone.accent.oruTeal") : ACCENT_LABEL_KEYS[id] ? t(ACCENT_LABEL_KEYS[id]) : fallback);
    const phonePreset = ACCENTS.find((a) => a.id === accent);
    return (
      <Group>
        <Block
          title={t("settings.appearance.accent.title")}
          aside={<span className="text-[14px] text-[var(--phone-muted)]" data-accent-name>{phonePreset ? labelOf(phonePreset.id, phonePreset.name) : custom ? t("settings.phone.accent.custom") : monochrome}</span>}
        >
          <div role="radiogroup" aria-label={t("settings.appearance.accent.title")} className="phone-accent-grid">
            <PhoneSwatch label={monochrome} color={own} selected={accent === null} onSelect={() => pick(null)} />
            {ACCENTS.map((a) => (
              <PhoneSwatch key={a.id} label={labelOf(a.id, a.name)} color={accentColor(a.id, scheme)!} selected={accent === a.id} onSelect={() => pick(a.id)} />
            ))}
            {wheel}
          </div>
          <p className="text-muted-foreground">{t("settings.appearance.accent.description")}</p>
        </Block>
      </Group>
    );
  }
  return (
    <Group
      title={t("settings.appearance.accent.title")}
      landmark
      note={t("settings.appearance.accent.description")}
      aside={accent !== null && (
        <Button variant="ghost" size="sm" className="phone:h-10 gap-1.5 h-7 px-2.5 text-xs text-muted-foreground" onClick={() => pick(null)} title={t("settings.appearance.accent.resetTitle", { name })}>
          <RotateCcw className="size-3.5" />{t("settings.common.reset")}
        </Button>
      )}
    >
      <Block className="py-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div role="radiogroup" aria-label={t("settings.appearance.accent.title")} className="flex flex-wrap items-center gap-2.5">
            <Swatch label={t("settings.appearance.accent.themeOwn")} hint={t("settings.appearance.accent.themeOwnTitle", { name })} color={`linear-gradient(135deg, ${own} 50%, var(--background) 50%)`} selected={accent === null} onSelect={() => pick(null)} />
            {ACCENTS.map((a) => (
              <Swatch key={a.id} label={accentLabel(a)} color={accentColor(a.id, scheme)!} selected={accent === a.id} onSelect={() => pick(a.id)} />
            ))}
            {wheel}
          </div>
          <strong className="text-[12.5px] font-[590] text-foreground">{caption}</strong>
        </div>
      </Block>
    </Group>
  );
}

function PhoneSwatch({ label, color, selected, onSelect }: { label: string; color: string; selected: boolean; onSelect(): void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      onClick={onSelect}
      className={cn(
        "flex size-9 items-center justify-center rounded-full outline-none transition-transform hover:scale-105 focus-visible:ring-[3px] focus-visible:ring-ring/50",
        selected ? "ring-2 ring-foreground ring-offset-2 ring-offset-card" : "ring-1 ring-foreground/15",
      )}
      style={{ background: color }}
    >
      {selected && <Check className="size-4" style={{ color: accentText(toHex(color)?.slice(0, 7) ?? "#000000") }} strokeWidth={3} />}
    </button>
  );
}

function Swatch({ label, hint, color, selected, onSelect }: { label: string; hint?: string; color: string; selected: boolean; onSelect(): void }) {
  return <button type="button" role="radio" aria-checked={selected} aria-label={label} title={hint ?? label} onClick={onSelect} className="settings-swatch" style={{ background: color }} />;
}
