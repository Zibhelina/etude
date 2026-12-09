// Reports to the Etude team, written by the person: a content or translation error on a card from a Market deck (from
// the study screen), or an app bug or idea (Settings → About). `openFeedback()` from anywhere; <FeedbackHost /> in
// App renders the dialog. The engine builds and sends the report (src/core/feedback.ts); "What is sent" shows it
// exactly, from the same code path with `preview: true`.
import { useEffect, useMemo, useState } from "react";
import { Bug, ChevronRight, Flag, Languages, Lightbulb, Loader2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api, type FeedbackKind, type FeedbackPayload } from "@/lib/api";
import { currentLocale, useI18n } from "@/lib/i18n";
import { trackEvent } from "@/lib/telemetry";
import { cn } from "@/lib/utils";
import { useRetainedValue } from "@/lib/motion-presence";
import { SmoothFold } from "@/components/ui/smooth-fold";

export interface FeedbackCardContext {
  cardId: number;
  /** The Market slug of the deck it came from. */
  market: string;
  deck: string;
  title: string;
  side?: "front" | "back";
}

export interface FeedbackRequest {
  kind?: FeedbackKind;
  card?: FeedbackCardContext;
  screen?: string;
}

const OPEN = "etude:feedback";

/** Opens the feedback dialog: about a card (content, translation, bug) or about the app (bug, idea). */
export function openFeedback(req: FeedbackRequest = {}) {
  window.dispatchEvent(new CustomEvent<FeedbackRequest>(OPEN, { detail: req }));
}

export function FeedbackHost() {
  const [req, setReq] = useState<FeedbackRequest | null>(null);
  useEffect(() => {
    const h = (e: Event) => setReq((e as CustomEvent<FeedbackRequest>).detail ?? {});
    window.addEventListener(OPEN, h);
    return () => window.removeEventListener(OPEN, h);
  }, []);
  return <FeedbackDialog open={Boolean(req)} req={req} onClose={() => setReq(null)} />;
}

const KIND_ICON: Record<FeedbackKind, LucideIcon> = { content: Flag, translation: Languages, bug: Bug, idea: Lightbulb };

function defaultFeedbackKind(req: FeedbackRequest | null): FeedbackKind {
  const kinds: FeedbackKind[] = req?.card ? ["content", "translation", "bug"] : ["bug", "idea"];
  return req?.kind && kinds.includes(req.kind) ? req.kind : kinds[0];
}

export function FeedbackDialog({ open, req, onClose }: { open?: boolean; req: FeedbackRequest | null; onClose(): void }) {
  const { t } = useI18n();
  const isOpen = open ?? Boolean(req);
  const shownReq = useRetainedValue(req) ?? {};
  const card = shownReq.card;
  const kinds: FeedbackKind[] = card ? ["content", "translation", "bug"] : ["bug", "idea"];
  const [kind, setKind] = useState<FeedbackKind>(() => defaultFeedbackKind(req));
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<FeedbackPayload | null>(null);
  const [showSent, setShowSent] = useState(false);
  const screen = shownReq.screen ?? (card ? "study" : "settings");

  useEffect(() => {
    if (!isOpen || !req) return;
    setKind(defaultFeedbackKind(req));
    setMessage("");
    setContact("");
    setSending(false);
    setError(null);
    setPreview(null);
    setShowSent(false);
  }, [isOpen, req]);

  const input = useMemo(
    () => ({ kind, message: message.trim().length >= 3 ? message : "…".repeat(3), contact: contact.trim() || undefined, cardId: card?.cardId, side: card?.side, screen, locale: currentLocale() }),
    [kind, message, contact, card, screen],
  );

  useEffect(() => {
    if (!isOpen || !showSent) return;
    let live = true;
    const id = setTimeout(() => {
      api.feedbackPreview({ ...input, contact: undefined }).then((r) => live && setPreview(r.sent), () => live && setPreview(null));
    }, 150);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [isOpen, showSent, input]);

  const emailOk = !contact.trim() || /^[^\s@<>"']{1,64}@[^\s@<>"']{1,180}\.[a-z]{2,24}$/i.test(contact.trim());
  const canSend = message.trim().length >= 3 && emailOk && !sending;

  const send = async () => {
    if (!canSend || !isOpen) return;
    setSending(true);
    setError(null);
    try {
      const r = await api.feedbackSend({ ...input, message: message.trim() });
      trackEvent("ui.click", { screen, target: `feedback.sent.${kind}` });
      toast.success(t("feedback.sent"), { description: t("feedback.sentRef", { id: r.id }) });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const placeholder = t(`feedback.placeholder.${kind}`);
  const fieldEntries = preview?.card ? Object.entries(preview.card.fields) : [];

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && !sending && onClose()}>
      <DialogContent className="gap-5 sm:max-w-lg" data-feedback-dialog={card ? "card" : "app"}>
        <DialogHeader>
          <DialogTitle>{card ? t("feedback.cardTitle") : t("feedback.appTitle")}</DialogTitle>
          <DialogDescription>{card ? t("feedback.cardDescription") : t("feedback.appDescription")}</DialogDescription>
        </DialogHeader>

        {card && (
          <div className="flex items-center gap-3 rounded-xl border bg-muted/40 px-3.5 py-2.5" data-feedback-card>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card text-[13px] font-medium text-muted-foreground">{card.title.trim().slice(0, 1) || "·"}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-medium">{card.title || t("feedback.thisCard")}</div>
              <div className="truncate text-[12px] text-muted-foreground">{card.deck.split("::").join(" › ")}</div>
            </div>
            <span className="shrink-0 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">Market</span>
          </div>
        )}

        <div role="radiogroup" aria-label={t("feedback.kindLabel")} className={cn("grid gap-2", kinds.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
          {kinds.map((k) => {
            const Icon = KIND_ICON[k];
            const on = k === kind;
            return (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={on}
                data-kind={k}
                onClick={() => setKind(k)}
                className={cn(
                  "flex flex-col items-start gap-1.5 rounded-xl border px-3 py-2.5 text-left transition-colors",
                  on ? "border-highlight bg-highlight/10 text-foreground" : "bg-card text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <Icon className={cn("size-4", on && "text-highlight")} />
                <span className="text-[13px] font-medium leading-tight">{t(`feedback.kind.${k}`)}</span>
              </button>
            );
          })}
        </div>

        <div className="grid gap-1.5">
          <label htmlFor="feedback-message" className="text-[13px] font-medium">{t("feedback.messageLabel")}</label>
          <Textarea id="feedback-message" autoFocus value={message} maxLength={2000} rows={5} placeholder={placeholder} onChange={(e) => setMessage(e.target.value)} onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && void send()} />
        </div>

        <div className="grid gap-1.5">
          <label htmlFor="feedback-contact" className="text-[13px] font-medium">
            {t("feedback.contactLabel")} <span className="font-normal text-muted-foreground">{t("feedback.optional")}</span>
          </label>
          <Input id="feedback-contact" type="email" inputMode="email" autoComplete="email" value={contact} placeholder={t("feedback.contactPlaceholder")} aria-invalid={!emailOk} onChange={(e) => setContact(e.target.value)} />
          {!emailOk && <p className="text-[12px] text-danger">{t("feedback.contactInvalid")}</p>}
        </div>

        <div className="rounded-xl border">
          <button type="button" className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-[13px] text-muted-foreground hover:text-foreground" aria-expanded={showSent} onClick={() => setShowSent((v) => !v)}>
            <ChevronRight className={cn("size-4 transition-transform", showSent && "rotate-90")} />
            {t("feedback.whatIsSent")}
          </button>
          <SmoothFold open={showSent} unmountWhenClosed>
            <div className="grid gap-2 border-t px-3.5 py-3 text-[12px] text-muted-foreground" data-feedback-preview>
              <p>{card ? t("feedback.sentCard") : t("feedback.sentApp")}</p>
              {preview && (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt>{t("feedback.preview.version")}</dt>
                  <dd className="font-mono text-foreground/85">{preview.version} · {preview.platform}{preview.os ? ` · ${preview.os}` : ""}</dd>
                  {preview.locale && (<><dt>{t("feedback.preview.language")}</dt><dd className="font-mono text-foreground/85">{preview.locale}</dd></>)}
                  {preview.card && (
                    <>
                      <dt>{t("feedback.preview.deck")}</dt>
                      <dd className="font-mono text-foreground/85">{preview.card.deckId}{preview.card.deckVersion ? ` ${preview.card.deckVersion}` : ""}</dd>
                      {fieldEntries.slice(0, 6).map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt className="max-w-[9rem] truncate">{k}</dt>
                          <dd className="line-clamp-2 break-words text-foreground/85">{v}</dd>
                        </div>
                      ))}
                    </>
                  )}
                </dl>
              )}
              <p>{t("feedback.notSent")}</p>
            </div>
          </SmoothFold>
        </div>

        {error && <p className="text-[13px] text-danger" role="alert">{error}</p>}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={sending}>{t("feedback.cancel")}</Button>
          <Button onClick={() => void send()} disabled={!canSend} data-feedback-send>
            {sending && <Loader2 className="size-4 animate-spin" />}
            {t("feedback.send")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
