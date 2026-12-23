// Theme previews: a miniature of the app drawn in any theme's variables (for the gallery),
// and a sample card with controls for the editor.
import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CardFrame, type CardResult } from "@/components/card-frame";
import { useI18n, type TranslateFn } from "@/lib/i18n";
import type { Theme } from "@/lib/theme";
import { themeLabel } from "@/lib/theme-label";
import { cn } from "@/lib/utils";
import { builtinTheme } from "../../../src/core/themes.ts";

/** The five themes a phone offers, in order: how each is named and described there. */
export const PHONE_THEMES = [
  { id: "midnight", name: "settings.phone.theme.obsidian", hint: "settings.phone.theme.obsidianHint" },
  { id: "snow", name: "settings.phone.theme.snow", hint: "settings.phone.theme.snowHint" },
  { id: "paper", name: "settings.phone.theme.paper", hint: "settings.phone.theme.paperHint" },
  { id: "contrast", name: "settings.phone.theme.oled", hint: "settings.phone.theme.oledHint" },
  { id: "system", name: "settings.phone.theme.system", hint: "settings.phone.theme.systemHint" },
] as const;

/** A theme's name on phones. Custom and renamed themes keep their own. */
export function phoneThemeLabel(theme: Pick<Theme, "id" | "name"> & { builtin?: boolean }, t: TranslateFn): string {
  const spec = PHONE_THEMES.find((item) => item.id === theme.id);
  const shipped = theme.builtin !== false && builtinTheme(theme.id)?.name === theme.name;
  return spec && shipped ? t(spec.name) : themeLabel(theme, t);
}

/** A theme in one small tile: its canvas and a line of its ink. System shows both halves. */
export function PhoneThemeSample({ theme }: { theme: Theme }) {
  const pair = theme.pair && { light: builtinTheme(theme.pair.light), dark: builtinTheme(theme.pair.dark) };
  const canvas = theme.vars["--background"];
  return (
    <span
      aria-hidden="true"
      className="phone-theme-sample"
      style={{
        background: pair ? `linear-gradient(135deg, ${pair.light?.vars["--background"]} 50%, ${pair.dark?.vars["--background"]} 50%)` : canvas,
        color: pair ? "var(--muted-foreground)" : theme.vars["--foreground"],
      }}
    />
  );
}

/** Inline styles that make every theme token resolve to this theme's values inside the element. */
export function themeStyle(t: Theme): React.CSSProperties {
  return { ...(t.vars as React.CSSProperties), colorScheme: t.scheme };
}

/** The app in miniature: sidebar, a card, rating colors. Drawn with the theme's own variables. */
export function ThemeMiniature({ theme, className }: { theme: Theme; className?: string }) {
  return (
    <div style={themeStyle(theme)} className={cn("flex aspect-[16/10] overflow-hidden rounded-[calc(var(--radius)-2px)] border bg-background font-sans text-foreground", className)} aria-hidden="true">
      <div className="flex w-[22%] flex-col gap-1.5 border-r border-sidebar-border bg-sidebar p-2">
        <div className="mb-1 h-1.5 w-3/5 rounded-full bg-highlight" />
        <div className="h-1.5 w-full rounded-full bg-sidebar-accent" />
        <div className="h-1.5 w-4/5 rounded-full bg-muted-foreground/35" />
        <div className="h-1.5 w-3/4 rounded-full bg-muted-foreground/35" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-2 p-2.5">
        <div className="rounded-[calc(var(--radius)-4px)] border bg-card px-2.5 py-2">
          <div className="text-[15px] leading-none font-semibold text-card-foreground">Aa</div>
          <div className="mt-1.5 h-1 w-4/5 rounded-full bg-muted-foreground/45" />
          <div className="mt-1 h-1 w-3/5 rounded-full bg-muted-foreground/30" />
        </div>
        <div className="grid grid-cols-4 gap-1">
          {(["again", "hard", "good", "easy"] as const).map((r) => (
            <div key={r} className="h-2 rounded-full" style={{ background: `var(--${r})` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** The gallery's small plate: rail, heading and one card. Two themes (System) share it side by side. */
export function ThemePlate({ themes }: { themes: Theme[] }) {
  return (
    <div className="settings-plate" aria-hidden="true">
      {themes.map((theme) => (
        <div key={theme.scheme} style={themeStyle(theme)}>
          <div className="settings-plate-rail"><i /><i /><i /></div>
          <div className="settings-plate-body">
            <i />
            <div className="settings-plate-card"><i /><i /><i /></div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** The theme's accent and status colors, each ringed so it reads on any surface. */
export function ThemeSwatches({ theme, className }: { theme: Theme; className?: string }) {
  const keys = ["--highlight", "--again", "--hard", "--good", "--easy"];
  return (
    <div className={cn("flex gap-1", className)} aria-hidden="true">
      {keys.map((k) => (
        <span key={k} className="size-2.5 rounded-full ring-1 ring-foreground/15" style={{ background: theme.vars[k] }} />
      ))}
    </div>
  );
}

const RATINGS = [
  { key: "settings.appearance.preview.ratingAgain", cls: "text-again border-again/30 hover:bg-again/10" },
  { key: "settings.appearance.preview.ratingHard", cls: "text-hard border-hard/30 hover:bg-hard/10" },
  { key: "settings.appearance.preview.ratingGood", cls: "text-good border-good/30 hover:bg-good/10" },
  { key: "settings.appearance.preview.ratingEasy", cls: "text-easy border-easy/30 hover:bg-easy/10" },
];

/** What the editor shows beside the variables: a real card in a frame and the common controls. */
export function ThemeSample() {
  const { t, locale, fmtNumber } = useI18n();
  const view = useMemo(
    () => ({
      prompt: t("settings.appearance.preview.samplePrompt"),
      multiple: false,
      options: [
        { id: "o0", text: t("settings.appearance.preview.sampleOptionVenus") },
        { id: "o1", text: t("settings.appearance.preview.sampleOptionMercury") },
        { id: "o2", text: t("settings.appearance.preview.sampleOptionMars") },
      ],
    }),
    [t, locale],
  );
  const result = useMemo<CardResult>(
    () => ({
      grade: { score: 0, verdict: "incorrect", suggested: 1, grader: { kind: "script" } },
      key: {
        correct: ["o1"],
        why: { o1: t("settings.appearance.preview.sampleWhyMercury") },
        explanation: t("settings.appearance.preview.sampleExplanation"),
      },
      answer: ["o0"],
    }),
    [t, locale],
  );
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-xl border bg-card px-4 py-4 text-card-foreground sm:px-5">
        <CardFrame frameKey={`theme-sample-${locale}`} src="/frame/mcq" view={view} mode="result" answer={result.answer} result={result} minHeight={180} autoFocus={false} />
        <div className="mt-4 grid grid-cols-4 gap-1.5">
          {RATINGS.map((r) => (
            <button key={r.key} type="button" tabIndex={-1} className={cn("h-10 rounded-md border text-sm font-medium transition-colors", r.cls)}>
              {t(r.key)}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" tabIndex={-1}>{t("settings.appearance.preview.btnPrimary")}</Button>
        <Button size="sm" variant="outline" tabIndex={-1}>{t("settings.appearance.preview.btnOutline")}</Button>
        <Button size="sm" variant="ghost" tabIndex={-1}>{t("settings.appearance.preview.btnGhost")}</Button>
        <Button size="sm" variant="destructive" tabIndex={-1}>{t("settings.common.delete")}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge variant="outline" className="border-new/40 text-new">{t("settings.appearance.preview.badgeNew", { count: 12, n: fmtNumber(12) })}</Badge>
        <Badge variant="outline" className="border-learn/40 text-learn">{t("settings.appearance.preview.badgeLearning", { count: 3, n: fmtNumber(3) })}</Badge>
        <Badge variant="outline" className="border-review/40 text-review">{t("settings.appearance.preview.badgeDue", { count: 41, n: fmtNumber(41) })}</Badge>
        <span className="text-highlight">{t("settings.appearance.preview.statusAccent")}</span>
        <span className="text-success">{t("settings.appearance.preview.statusSuccess")}</span>
        <span className="text-warning">{t("settings.appearance.preview.statusWarning")}</span>
        <span className="text-danger">{t("settings.appearance.preview.statusDanger")}</span>
      </div>
      <Input tabIndex={-1} placeholder={t("settings.appearance.preview.inputPlaceholder")} className="phone:h-10 h-9" />
      <div className="flex gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-8 flex-1 rounded" style={{ background: `var(--chart-${i})` }} />
        ))}
      </div>
    </div>
  );
}
