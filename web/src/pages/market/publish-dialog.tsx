import { Action, ChoiceContent, ChoiceTrigger, Field } from "@/components/ui/workspace";
import { useEffect, useState } from "react";
import { Download, ExternalLink, GitPullRequest, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";
import { Field as FormRow } from "@/components/page";
import { useI18n } from "@/lib/i18n";
import { download } from "@/components/type-editor/starter";
import { api, ApiError, type MarketKind, type PublishResult } from "@/lib/api";
import { withSlot } from "@/components/market-detail";
import { useRetainedValue } from "@/lib/motion-presence";
import { kb, KIND_ICON, kindLabel } from "@/lib/market-helpers";

// ------------------------------------------------------------------ publish

export function PublishDialog({ open, repo, onClose }: { open: boolean; repo: string; onClose(): void }) {
  const { t } = useI18n();
  const shownRepo = useRetainedValue(repo || null) ?? repo;
  const [kind, setKind] = useState<MarketKind>("deck");
  const [options, setOptions] = useState<Record<MarketKind, { value: string; label: string }[]> | null>(null);
  const [ref, setRef] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [version, setVersion] = useState("1");
  const [author, setAuthor] = useState("");
  const [gh, setGh] = useState<{ ok: boolean; login?: string; reason?: string } | null>(null);
  const [preview, setPreview] = useState<PublishResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<PublishResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setKind("deck");
    setOptions(null);
    setRef("");
    setName("");
    setDescription("");
    setTags("");
    setVersion("1");
    setAuthor("");
    setGh(null);
    setPreview(null);
    setProblem(null);
    setSending(false);
    setDone(null);
    let live = true;
    api.publishStatus().then((s) => live && setGh(s)).catch(() => live && setGh({ ok: false, reason: t("market.publish.ghCheckFailed") }));
    Promise.all([
      api.themes(),
      api.decks(),
      api.types(),
      api.plugins().catch(() => ({ plugins: [], bundled: [] })),
      api.courses().catch(() => ({ courses: [] })),
    ])
      .then(([th, d, ty, pl, co]) => {
        if (!live) return;
        setOptions({
          theme: th.themes.filter((x) => !x.builtin).map((x) => ({ value: x.id, label: x.name })),
          deck: d.filter((x) => x.cards > 0).map((x) => ({ value: x.name, label: `${"  ".repeat(x.depth)}${x.name.split("::").pop()}` })),
          type: ty.filter((x) => !x.builtin).map((x) => ({ value: x.id, label: `${x.name} (${x.id})` })),
          plugin: pl.plugins.map((x) => ({ value: x.id, label: `${x.manifest.name} (${x.id})` })),
          course: co.courses.map((x) => ({ value: x.id, label: `${x.manifest.name} (${x.id})` })),
        });
      })
      .catch((e) => {
        if (!live) return;
        setOptions({ theme: [], deck: [], type: [], plugin: [], course: [] });
        setProblem((e as Error).message || t("market.publish.loadFailed"));
      });
    return () => {
      live = false;
    };
  }, [open, t]);

  useEffect(() => {
    setRef("");
    setPreview(null);
    setProblem(null);
  }, [kind]);

  const input = () => ({ kind, ref, name: name || undefined, description: description || undefined, author: author || undefined, version: version || undefined, tags: tags.split(/[,\s]+/).filter(Boolean) });

  // Check the submission as it's filled in, so problems show before anything is sent.
  useEffect(() => {
    if (!open || !ref) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const r = await api.publish({ ...input(), dryRun: true });
        if (!live) return;
        setPreview(r);
        setProblem(null);
      } catch (e) {
        if (!live) return;
        setPreview(null);
        setProblem((e as Error).message);
      }
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, kind, ref, name, description, tags, version, author]);

  const send = async () => {
    setSending(true);
    try {
      const r = await api.publish(input());
      setDone(r);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : String(e);
      toast.error(t("market.publish.prFailed"), { description: msg });
    } finally {
      setSending(false);
    }
  };

  const saveFile = async () => {
    try {
      const r = await api.publish({ ...input(), dryRun: true, full: true });
      if (r.file) download(`${r.file.id}.json`, r.file);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : String(e);
      toast.error(t("market.publish.buildFileFailed"), { description: msg });
    }
  };

  const list = options?.[kind] ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {done ? (
        <DialogContent className="mk-dialog sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("market.publish.doneTitle")}</DialogTitle>
            <DialogDescription>
              {done.fork
                ? t("market.publish.doneDescFork", { name: done.entry.name, fork: done.fork })
                : t("market.publish.doneDesc", { name: done.entry.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Action variant="outline" onClick={onClose}>{t("market.action.close")}</Action>
            <Button className="gap-1.5" asChild>
              <a href={done.url} target="_blank" rel="noreferrer"><GitPullRequest className="size-4" /> {t("market.publish.seePr", { number: done.number })}</a>
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : (
        <DialogContent className="mk-dialog max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("market.publish.title")}</DialogTitle>
            <DialogDescription>
              {withSlot(t("market.publish.desc", { repo: "\0" }), <span className="text-foreground">{shownRepo}</span>)}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <ToggleGroup type="single" variant="outline" value={kind} onValueChange={(v) => v && setKind(v as MarketKind)} className="w-full">
              {(["deck", "course", "type", "theme"] as MarketKind[]).map((k) => {
                const Icon = KIND_ICON[k];
                return (
                  <ToggleGroupItem key={k} value={k} className="flex-1 gap-1.5 text-[13px]">
                    <Icon className="size-4" /> {kindLabel(k)}
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>

            <FormRow label={kindLabel(kind)} hint={list.length === 0 && options ? (kind === "theme" ? t("market.publish.emptyTheme") : kind === "course" ? t("market.publish.emptyCourse") : kind === "type" ? t("market.publish.emptyType") : t("market.publish.emptyDeck")) : undefined}>
              <Select value={ref} onValueChange={setRef} disabled={!list.length}>
                <ChoiceTrigger className="w-full"><SelectValue placeholder={options ? t("market.publish.chooseOne") : t("market.publish.loading")} /></ChoiceTrigger>
                <ChoiceContent>
                  {list.map((o) => <SelectItem key={o.value} value={o.value}><span className="whitespace-pre">{o.label}</span></SelectItem>)}
                </ChoiceContent>
              </Select>
            </FormRow>

            <FormRow label={t("market.form.name")} hint={t("market.publish.nameHint")}>
              <Field value={name} onChange={(e) => setName(e.target.value)} placeholder={preview?.entry.name} />
            </FormRow>
            <FormRow label={t("market.form.description")}>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={preview?.entry.description || t("market.publish.descriptionPlaceholder")} rows={3} />
            </FormRow>
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <FormRow label={t("market.form.tags")} hint={t("market.publish.tagsHint")}>
                <Field value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("market.publish.tagsPlaceholder")} />
              </FormRow>
              <FormRow label={t("market.detail.version")}>
                <Field value={version} onChange={(e) => setVersion(e.target.value)} className="w-20" />
              </FormRow>
            </div>
            <FormRow label={t("market.publish.creditAs")} hint={gh?.ok ? t("market.publish.creditHint", { login: gh.login }) : undefined}>
              <Field value={author} onChange={(e) => setAuthor(e.target.value)} placeholder={gh?.login ?? t("market.publish.creditPlaceholder")} />
            </FormRow>

            {problem && <p className="rounded-md border border-destructive/30 px-3 py-2 text-[13px] text-destructive">{problem}</p>}
            {preview && (
              <p className="text-[13px] text-muted-foreground">
                {withSlot(t("market.publish.addsFile", { path: "\0", size: kb(preview.bytes) }), <code className="text-foreground">{preview.path}</code>)}
              </p>
            )}
            {gh && !gh.ok && (
              <p className="rounded-md border px-3 py-2 text-[13px] text-muted-foreground">
                {t("market.publish.ghMissing", { reason: gh.reason })}
              </p>
            )}
          </div>

          <DialogFooter className="sticky -bottom-[calc(1.25rem+env(safe-area-inset-bottom))] -mx-5 -mb-[calc(1.25rem+env(safe-area-inset-bottom))] gap-2 border-t bg-background/95 px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] backdrop-blur sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6">
            <Action variant="ghost" onClick={onClose}>{t("market.action.cancel")}</Action>
            {preview && (
              <Action variant="outline" onClick={saveFile}>
                <Download className="size-4" /> {t("market.publish.saveFile")}
              </Action>
            )}
            {gh && !gh.ok && preview ? (
              <Button className="gap-1.5" asChild>
                <a href={preview.manualUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-4" /> {t("market.publish.addOnGithub")}</a>
              </Button>
            ) : (
              <Action disabled={!preview || sending || !gh?.ok} onClick={send}>
                {sending ? <Loader2 className="size-4 animate-spin" /> : <GitPullRequest className="size-4" />} {t("market.publish.openPr")}
              </Action>
            )}
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
