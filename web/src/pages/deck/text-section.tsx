import { useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { Action, Panel, ViewTabs } from "@/components/ui/workspace";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { Markdown } from "@/components/markdown";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Section } from "@/components/page";
import { usePhone } from "@/lib/phone";
import { haptic } from "@/lib/haptics";

export function TextSection({ drafts, draftKey, title, help, empty, value, markdown, mono, onSave }: { title: string; help?: React.ReactNode; empty: string; value: string; markdown?: boolean; mono?: boolean; drafts: Map<string, string>; draftKey: string; onSave(v: string): Promise<void> }) {
  const { t } = useI18n();
  const phone = usePhone();
  const [editing, setEditing] = useState(() => drafts.has(draftKey));
  const [text, setText] = useState(() => drafts.get(draftKey) ?? value);
  const write = (next: string) => { drafts.set(draftKey, next); setText(next); };
  const cancel = () => { drafts.delete(draftKey); setText(value); setEditing(false); };
  const [tab, setTab] = useState("write");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!editing) setText(value);
  }, [value, editing]);
  const save = async () => {
    setBusy(true);
    try {
      await onSave(text);
      // Typing can go on while the save is in flight; only what was sent is finished.
      if ((drafts.get(draftKey) ?? text) === text) {
        drafts.delete(draftKey);
        setEditing(false);
      }
      toast.success(t("decks.detail.sectionSaved", { title }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (phone && !editing) {
    return (
      <section className="pdr-note-section">
        <div className="flex items-center justify-between gap-3">
          <h2 className="pdr-overview-heading">{title}</h2>
          <button
            type="button"
            className="-my-2 -mr-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-end px-2 text-[13.5px] font-medium text-muted-foreground active:text-foreground"
            onClick={() => { setEditing(true); setTab("write"); }}
          >
            {t("decks.common.edit")}
          </button>
        </div>
        {help && <p className="mb-2 text-[12.5px] text-muted-foreground">{help}</p>}
        {value.trim() ? (
          <div className={cn("pdr-note-copy", mono && "font-mono text-[13px] whitespace-pre-wrap")}>
            {markdown ? <Markdown>{value}</Markdown> : value}
          </div>
        ) : (
          <button
            type="button"
            className="pdr-note-copy w-full text-left text-muted-foreground/80 active:text-foreground"
            onClick={() => setEditing(true)}
          >
            {empty}
          </button>
        )}
      </section>
    );
  }
  if (phone) {
    return (
      <section className="pdr-note-section">
        <div className="flex items-end justify-between gap-3">
          <h2 className="pdr-overview-heading">{title}</h2>
          {markdown && (
            <div className="pdr-choice -mb-1" role="group" aria-label={title}>
              {(["write", "preview"] as const).map((id) => (
                <button key={id} type="button" aria-pressed={tab === id} onClick={() => { haptic("selection"); setTab(id); }}>{t(id === "write" ? "decks.detail.tabWrite" : "decks.detail.tabPreview")}</button>
              ))}
            </div>
          )}
        </div>
        {help && <p className="mb-2 text-[12.5px] text-muted-foreground">{help}</p>}
        {markdown && tab === "preview" ? (
          <div className="pdr-note-copy min-h-36">{text.trim() ? <Markdown>{text}</Markdown> : t("decks.detail.nothingToPreview")}</div>
        ) : (
          <textarea autoFocus value={text} onChange={(e) => write(e.target.value)} aria-label={title} placeholder={markdown ? t("decks.detail.markdownPlaceholder") : undefined} className={cn("pdr-textarea", mono && "font-mono")} />
        )}
        <div className="mt-3 flex gap-2.5">
          <button type="button" className="pdr-btn flex-1" disabled={busy} onClick={cancel}>{t("decks.common.cancel")}</button>
          <button type="button" className="pdr-btn is-primary flex-1" disabled={busy || text === value} onClick={() => void save()}>{t("decks.common.save")}</button>
        </div>
      </section>
    );
  }
  return (
    <Section
      bare
      title={title}
      description={help}
      aside={
        !editing && (
          <Action variant="ghost" className="-my-1.5 -mr-2" onClick={() => { setEditing(true); setTab("write"); }}>
            <Pencil className="size-3.5" />{t("decks.common.edit")}
          </Action>
        )
      }
    >
      {editing ? (
        <Panel>
          {markdown ? (
            <Tabs value={tab} onValueChange={setTab}>
              <ViewTabs className="mb-3">
                <TabsTrigger value="write">{t("decks.detail.tabWrite")}</TabsTrigger>
                <TabsTrigger value="preview">{t("decks.detail.tabPreview")}</TabsTrigger>
              </ViewTabs>
              <TabsContent value="write">
                <Textarea autoFocus value={text} onChange={(e) => write(e.target.value)} className="min-h-40" placeholder={t("decks.detail.markdownPlaceholder")} />
              </TabsContent>
              <TabsContent value="preview">
                <div className="min-h-40 rounded-[14px] border border-[var(--et-tile-border)] px-3.5 py-2.5 text-sm">{text.trim() ? <Markdown>{text}</Markdown> : <span className="text-muted-foreground">{t("decks.detail.nothingToPreview")}</span>}</div>
              </TabsContent>
            </Tabs>
          ) : (
            <Textarea autoFocus value={text} onChange={(e) => write(e.target.value)} className={cn("min-h-32", mono && "font-mono text-[13px]")} />
          )}
          <div className="mt-3 flex justify-end gap-2">
            <Action variant="ghost" onClick={cancel}>{t("decks.common.cancel")}</Action>
            <Action disabled={busy || text === value} onClick={save}>{t("decks.common.save")}</Action>
          </div>
        </Panel>
      ) : value.trim() ? (
        <Panel className={cn("text-sm", mono && "font-mono text-[13px] whitespace-pre-wrap")}>{markdown ? <Markdown>{value}</Markdown> : value}</Panel>
      ) : (
        <button className="w-full rounded-[22px] border border-dashed border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]/50 px-5 py-4 text-left text-sm text-muted-foreground transition-colors hover:bg-[var(--et-tile-bg)] hover:text-foreground" onClick={() => setEditing(true)}>
          {empty}
        </button>
      )}
    </Section>
  );
}
