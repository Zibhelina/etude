import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Loader2, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CodeEditor } from "@/components/code-editor";
import { Block, rich } from "@/components/settings-ui";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { ThemeSample } from "@/components/settings-theme-preview";
import { api } from "@/lib/api";
import { applyTheme, setPreviewing, toHex, type Theme } from "@/lib/theme";
import { themeLabel } from "@/lib/theme-label";
import { BUILTIN_THEMES, MAX_THEME_CSS, THEME_GROUPS, freeThemeId, sanitizeCss } from "../../../../src/core/themes.ts";
import { cn } from "@/lib/utils";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { type Editing, themeGroupTitle, themeVarLabel } from "./theme-model.ts";

// ------------------------------------------------------------------ editor

/** A value the browser accepts for this kind of variable. */
function validValue(kind: "color" | "length" | "font" | undefined, v: string): boolean {
  if (!v.trim() || /[;{}<>\\]/.test(v) || /url\s*\(/i.test(v)) return false;
  if (kind === "length") return CSS.supports("border-radius", v);
  if (kind === "font") return CSS.supports("font-family", v);
  return CSS.supports("color", v);
}

const OPEN_GROUPS = new Set(["Surfaces", "Text", "Controls", "Accent and status"]);

export function ThemeEditor({ editing, takenIds, restore, onCancel, onSaved }: {
  editing: Editing;
  takenIds: string[];
  /** The saved theme to put back if the edit is cancelled. */
  restore: Theme;
  onCancel(): void;
  onSaved(t: Theme): void;
}) {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState<Theme>(editing.draft);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("colors");
  const [open, setOpen] = useState<Set<string>>(() => new Set(OPEN_GROUPS));
  const savedRef = useRef(false);
  const top = useRef<HTMLDivElement>(null);
  const isNew = editing.editId === null;

  const dirty = JSON.stringify(draft) !== editing.initial || isNew;
  const css = draft.css ?? "";
  const sanitized = useMemo(() => {
    try {
      return { ...sanitizeCss(css), error: null as string | null };
    } catch (e) {
      return { css: "", removed: [] as string[], error: (e as Error).message };
    }
  }, [css]);

  const bad = useMemo(() => {
    const out: string[] = [];
    for (const g of THEME_GROUPS) for (const v of g.vars) if (!validValue(v.kind, draft.vars[v.name] ?? "")) out.push(themeVarLabel(v.name, v.label, t));
    return out;
  }, [draft.vars, t, locale]);
  const tooBig = css.length > MAX_THEME_CSS;
  const nameOk = draft.name.trim().length > 0;
  const canSave = nameOk && !bad.length && !tooBig && !sanitized.error && !saving;

  // Live preview on the whole page; put the saved theme back when leaving without saving.
  useEffect(() => {
    setPreviewing(true);
    return () => {
      setPreviewing(false);
      if (!savedRef.current) applyTheme(restore);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const valid: Record<string, string> = {};
    for (const [k, v] of Object.entries(draft.vars)) {
      const spec = THEME_GROUPS.flatMap((g) => g.vars).find((x) => x.name === k);
      valid[k] = !spec || validValue(spec.kind, v) ? v : (editing.draft.vars[k] ?? v);
    }
    applyTheme({ ...draft, id: draft.id || "draft", vars: valid, css: sanitized.css }, { persist: false, pure: true });
  }, [draft, sanitized.css, editing.draft.vars]);

  useEffect(() => {
    top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const save = useCallback(async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const id = isNew ? freeThemeId(draft.name, takenIds) : editing.editId!;
      const r = await api.saveTheme({ ...draft, id, name: draft.name.trim() });
      await api.selectTheme(id);
      savedRef.current = true;
      setPreviewing(false);
      applyTheme(r.theme);
      if (r.removed.length) {
        toast.warning(t("settings.appearance.editor.savedRemovedRefs", { count: r.removed.length, n: fmtNumber(r.removed.length) }), {
          description: r.removed.slice(0, 3).join("\n"),
        });
      } else {
        toast.success(isNew ? t("settings.appearance.editor.createdAndSwitched", { name: r.theme.name }) : t("settings.appearance.editor.saved", { name: r.theme.name }));
      }
      onSaved(r.theme);
    } catch (e) {
      toast.error(t("settings.appearance.editor.saveFailed"), { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }, [canSave, draft, isNew, editing.editId, takenIds, onSaved, t]);

  // Ctrl+S saves the theme, not the rest of the settings page.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopImmediatePropagation();
        save();
      }
    };
    window.addEventListener("keydown", h, { capture: true });
    return () => window.removeEventListener("keydown", h, { capture: true });
  }, [save]);

  const setVar = (name: string, value: string) => setDraft((d) => ({ ...d, vars: { ...d.vars, [name]: value } }));
  const base = BUILTIN_THEMES.find((item) => item.id === draft.base);

  return (
    <div ref={top} className="scroll-mt-24">
      <Block>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <label htmlFor="theme-name" className="text-xs font-medium text-muted-foreground">{isNew ? t("settings.appearance.theme.newButton") : t("settings.appearance.editor.editingLabel")}</label>
            <Input id="theme-name" value={draft.name} maxLength={60} aria-invalid={!nameOk} className="phone:h-10 text-base font-medium h-9" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t("settings.appearance.editor.colorScheme")}</span>
            <ToggleGroup type="single" variant="outline" value={draft.scheme} onValueChange={(v) => v && setDraft({ ...draft, scheme: v as Theme["scheme"] })}>
              <ToggleGroupItem value="dark" className="phone:h-10 px-4 h-9">{t("settings.appearance.scheme.dark")}</ToggleGroupItem>
              <ToggleGroupItem value="light" className="phone:h-10 px-4 h-9">{t("settings.appearance.scheme.light")}</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {base
            ? t("settings.appearance.editor.liveHelpBasedOn", { base: themeLabel(base, t) })
            : t("settings.appearance.editor.liveHelp")}
        </p>
      </Block>

      <Block className="pb-6">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Tabs value={tab} onValueChange={setTab} className="min-w-0">
            <TabsList className="w-full">
              <TabsTrigger value="colors" className="h-9 flex-1">{t("settings.appearance.editor.tabVariables")}</TabsTrigger>
              <TabsTrigger value="css" className="h-9 flex-1">{t("settings.appearance.editor.tabCss")}{css.trim() ? <span className="ml-1 size-1.5 rounded-full bg-highlight" /> : null}</TabsTrigger>
              <TabsTrigger value="preview" className="h-9 flex-1 lg:hidden">{t("settings.appearance.editor.tabPreview")}</TabsTrigger>
            </TabsList>

            <TabsContent value="colors" className="mt-4 flex flex-col gap-2">
              {THEME_GROUPS.map((g) => {
                const isOpen = open.has(g.title);
                return (
                  <div key={g.title} className="rounded-[12px] bg-foreground/[0.04]">
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center gap-3 px-3.5 text-left text-sm font-medium"
                      aria-expanded={isOpen}
                      onClick={() => setOpen((s) => {
                        const n = new Set(s);
                        if (n.has(g.title)) n.delete(g.title);
                        else n.add(g.title);
                        return n;
                      })}
                    >
                      <span className="flex-1">{themeGroupTitle(g.title, t)}</span>
                      {!isOpen && (
                        <span className="flex -space-x-1" aria-hidden="true">
                          {g.vars.filter((v) => !v.kind).slice(0, 6).map((v) => <span key={v.name} className="size-3 rounded-full border border-black/15" style={{ background: draft.vars[v.name] }} />)}
                        </span>
                      )}
                      <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                    </button>
                    <SmoothFold open={isOpen} unmountWhenClosed>
                      <div className="grid gap-x-5 gap-y-3 border-t px-3.5 py-3.5 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
                        {g.vars.map((v) => (
                          <VarRow
                            key={v.name}
                            name={v.name}
                            label={themeVarLabel(v.name, v.label, t)}
                            kind={v.kind}
                            value={draft.vars[v.name] ?? ""}
                            original={editing.draft.vars[v.name]}
                            onChange={(val) => setVar(v.name, val)}
                          />
                        ))}
                      </div>
                    </SmoothFold>
                  </div>
                );
              })}
            </TabsContent>

            <TabsContent value="css" className="mt-4 flex flex-col gap-2">
              <CodeEditor
                lang="css"
                value={css}
                minHeight={240}
                placeholder={t("settings.appearance.editor.cssPlaceholder")}
                onChange={(v) => setDraft({ ...draft, css: v })}
              />
              <div className="flex flex-wrap items-start gap-x-4 gap-y-1 text-xs">
                <p className="min-w-0 flex-1 leading-relaxed text-muted-foreground">
                  {rich(t("settings.appearance.editor.cssNote"), {
                    c1: (c) => <code className="font-mono">{c}</code>,
                    c2: (c) => <code className="font-mono">{c}</code>,
                    c3: (c) => <code className="font-mono">{c}</code>,
                  })}
                </p>
                <span className={cn("tabular shrink-0", tooBig ? "text-destructive" : "text-muted-foreground")}>
                  {fmtNumber(css.length)} / {fmtNumber(MAX_THEME_CSS)}
                </span>
              </div>
              {sanitized.error && <p className="text-xs text-destructive">{sanitized.error}</p>}
              {sanitized.removed.length > 0 && (
                <div className="rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-xs">
                  <div className="text-warning">{t("settings.appearance.editor.willBeRemoved")}</div>
                  <ul className="mt-1 flex flex-col gap-0.5 font-mono text-[12px] text-foreground/80">
                    {sanitized.removed.map((r, i) => <li key={i} className="[overflow-wrap:anywhere]">{r}</li>)}
                  </ul>
                </div>
              )}
            </TabsContent>

            <TabsContent value="preview" className="mt-4 lg:hidden">
              <ThemeSample />
            </TabsContent>
          </Tabs>

          <div className="hidden lg:block">
            <div className="sticky top-20 flex flex-col gap-2 pb-16">
              <div className="text-xs font-medium text-muted-foreground">{t("settings.appearance.editor.tabPreview")}</div>
              <ThemeSample />
            </div>
          </div>
        </div>
      </Block>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 rounded-b-[16px] border-t border-[var(--et-hairline)] bg-[var(--et-matte)] px-4 py-3 phone:bottom-[calc(4rem+env(safe-area-inset-bottom))] sm:px-5">
        <span className="min-w-0 flex-1 truncate text-sm">
          {!nameOk ? <span className="text-destructive">{t("settings.validation.nameRequired")}</span>
            : bad.length ? <span className="text-destructive">{bad.length === 1 ? t("settings.appearance.editor.fixOne", { label: bad[0] }) : t("settings.appearance.editor.fixMany", { count: bad.length, n: fmtNumber(bad.length) })}</span>
            : tooBig ? <span className="text-destructive">{t("settings.appearance.editor.cssTooLong")}</span>
            : dirty ? <span className="text-muted-foreground">{isNew ? t("settings.appearance.editor.notSavedYet") : t("settings.appearance.editor.unsavedChanges")}</span>
            : <span className="text-muted-foreground">{t("settings.appearance.editor.noChanges")}</span>}
        </span>
        <Button variant="ghost" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={onCancel}>
          <RotateCcw className="size-4" />{t("settings.common.cancel")}
        </Button>
        <Button size="sm" className="phone:h-10 gap-1.5 h-8" onClick={save} disabled={!canSave || (!dirty && !isNew)}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{isNew ? t("settings.appearance.editor.saveAndUse") : t("settings.common.save")}
        </Button>
      </div>
    </div>
  );
}

function VarRow({ name, label, kind, value, original, onChange }: {
  name: string;
  label: string;
  kind?: "color" | "length" | "font";
  value: string;
  original?: string;
  onChange(v: string): void;
}) {
  const { t } = useI18n();
  const valid = validValue(kind, value);
  const hex = useMemo(() => (kind ? null : toHex(value)), [kind, value]);
  const changed = original !== undefined && original !== value;
  return (
    <div className="flex min-w-0 items-center gap-3">
      {kind ? (
        <div className="flex size-10 shrink-0 items-center justify-center rounded-md border text-[11px] text-muted-foreground" aria-hidden="true">
          {kind === "length" ? <span className="size-5 border-t-2 border-l-2 border-foreground/70" style={{ borderTopLeftRadius: valid ? value : 0 }} /> : <span style={{ fontFamily: valid ? value : undefined }} className="text-base text-foreground">Aa</span>}
        </div>
      ) : (
        <label className="relative size-10 shrink-0 cursor-pointer overflow-hidden rounded-md ring-1 ring-foreground/20" title={t("settings.appearance.editor.pickColorTitle", { label: label.toLowerCase() })} style={{ background: "repeating-conic-gradient(#8884 0 25%, transparent 0 50%) 50% / 10px 10px" }}>
          <span className="absolute inset-0 rounded-md" style={{ background: valid ? value : "transparent" }} />
          <input
            type="color"
            aria-label={t("settings.appearance.editor.colorAria", { label })}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            value={hex ? hex.slice(0, 7) : "#000000"}
            onChange={(e) => onChange(e.target.value + (hex && hex.length === 9 ? hex.slice(7) : ""))}
          />
        </label>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline gap-2 text-xs">
          <span className="truncate font-medium text-foreground/90">{label}</span>
          <code className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">{name}</code>
          {changed && (
            <button type="button" className="ml-auto shrink-0 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => onChange(original!)}>
              {t("settings.appearance.editor.varReset")}
            </button>
          )}
        </div>
        <Input
          value={value}
          spellCheck={false}
          autoComplete="off"
          aria-label={t("settings.appearance.editor.valueAria", { label })}
          aria-invalid={!valid}
          className="h-9 font-mono text-[13px] md:text-[13px]"
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}
