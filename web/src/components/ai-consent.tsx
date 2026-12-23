// Third-party AI (App Review 5.1.2(i)), in the iPhone app only: before Etude sends anything to an AI provider (cards and
// answers for grading, messages for Ask), the person agrees to it, once per provider, by name. One OK covers both. There
// the engine sends nothing to a provider missing from settings.aiConsent (requireAiConsent, set by
// src/browser/worker-core.ts). It's asked once at launch for AI set up before this was asked (AiConsentAtLaunch).
// The dialogs on a key
// save, ChatGPT sign-in, the test and an Ask message (agent-panel.tsx), and Settings → AI grading, are the fallback.
// Everywhere else nothing here shows and every action runs at once.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fmtDate, fmtList, t as translate, useI18n } from "@/lib/i18n";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, type AiConsentStatus } from "@/lib/api";
import { isIOSApp } from "@/lib/platform";
import { launchAsks, putOffList } from "@/lib/consent-launch";
import { aiProviderId, aiProviderName } from "@/components/settings-model";
import { Block } from "@/components/settings-ui";
import { profilesApi } from "@/lib/agent-profiles";
import { useRetainedValue } from "@/lib/motion-presence";
import { clearRemoteAgent, remoteAgentNow, useRemoteAgent } from "@/lib/remote-agent";

/** Whether the person is asked before anything goes to an AI provider: only in the iPhone app. */
export const asksAiConsent = () => isIOSApp();

const CHANGED = "etude:ai-consent";
const names = (ids: string[]) => fmtList(ids.map(aiProviderName));
const day = (iso: string) => fmtDate(iso, { month: "short", day: "numeric", year: "numeric" });

/** What Etude sends a provider, grading and Ask alike. */
export const whatIsSent = () => translate("settings.ai.consent.whatIsSent");

/** The sentence the person agrees to. */
export const consentSentence = (ids: string[]) => translate("settings.ai.consent.sentence", { what: whatIsSent(), providers: names(ids) });

/** The small print under it. */
const fine = (ids: string[]) =>
  ids.includes("etude-cloud")
    ? translate("settings.ai.consent.fineHosted")
    : translate("settings.ai.consent.fineDirect", { count: ids.length });

/** The one dialog: who, what, and Not now / I agree. `intro` comes before the sentence (the launch sheet says why it asks). */
function ConsentDialog({ open, ids, intro, onAgree, onCancel }: { open: boolean; ids: string[] | null; intro?: string; onAgree(): void; onCancel(): void }) {
  const { t } = useI18n();
  const shownIds = useRetainedValue(ids) ?? [];
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="sm:max-w-md" data-ai-consent={shownIds.join(" ")}>
        <DialogHeader>
          <DialogTitle>{t("settings.ai.consent.dialogTitle", { providers: names(shownIds) })}</DialogTitle>
          <DialogDescription>{intro ? `${intro} ` : ""}{consentSentence(shownIds)}</DialogDescription>
        </DialogHeader>
        <p className="text-[13px] leading-relaxed text-muted-foreground">{fine(shownIds)}</p>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel} data-ai-not-now>{t("settings.ai.consent.notNow")}</Button>
          <Button onClick={onAgree} data-ai-agree>{t("settings.ai.consent.agree")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * `confirm(providers, action)` runs `action` right away when every provider was agreed to, or once the person taps
 * I agree and it's saved; not at all if they don't. Render `dialog`. `agree(providers)` records the OK without a dialog,
 * for a button that says it agrees (first-run setup). `missing(providers)` lists the ones still to agree to.
 */
export function useAiConsent() {
  const asks = asksAiConsent();
  const [agreed, setAgreed] = useState<Record<string, string> | null>(asks ? null : {});
  const [asking, setAsking] = useState<{ ids: string[]; action(): void } | null>(null);
  const load = useCallback(() => api.aiConsent().then((s) => setAgreed(s.agreed), () => setAgreed({})), []);
  useEffect(() => {
    if (!asks) return;
    void load();
    const h = () => void load();
    window.addEventListener(CHANGED, h);
    return () => window.removeEventListener(CHANGED, h);
  }, [load, asks]);

  const missing = useCallback(
    (providers: (string | null | undefined)[]) => (asks ? [...new Set(providers.filter((p): p is string => !!p))].filter((p) => !agreed?.[p]) : []),
    [asks, agreed],
  );
  /** `ask`: the engine said these aren't agreed to; ask whatever this window last heard. */
  const confirm = useCallback(
    (providers: (string | null | undefined)[], action: () => void, ask = false) => {
      if (!asks) return action();
      const ids = ask ? [...new Set(providers.filter((p): p is string => !!p))] : missing(providers);
      if (!ids.length) return action();
      setAsking({ ids, action });
    },
    [asks, missing],
  );
  const agree = useCallback(
    async (providers: (string | null | undefined)[]) => {
      const ids = missing(providers);
      if (!ids.length) return true;
      const ok = await recordConsent(ids);
      await load();
      return ok;
    },
    [missing, load],
  );
  const dialog = useMemo(
    () => (
      <ConsentDialog
        open={Boolean(asking)}
        ids={asking?.ids ?? null}
        onCancel={() => setAsking(null)}
        onAgree={() => {
          if (!asking) return;
          const { ids, action } = asking;
          setAsking(null);
          // Saved first, so what the action sends finds the OK there.
          void recordConsent(ids).then((ok) => {
            if (ok) {
              const now = new Date().toISOString();
              setAgreed((prev) => ({ ...(prev ?? {}), ...Object.fromEntries(ids.map((id) => [id, now])) }));
              action();
            }
            void load();
          });
        }}
      />
    ),
    [asking, load],
  );
  return useMemo(() => ({ asks, agreed, missing, confirm, agree, dialog }), [asks, agreed, missing, confirm, agree, dialog]);
}

async function recordConsent(ids: string[]): Promise<boolean> {
  try {
    for (const id of ids) await api.agreeToAi(id);
    return true;
  } catch (e) {
    toast.error(translate("settings.ai.consent.saveOkFailed"), { description: (e as Error).message });
    return false;
  } finally {
    window.dispatchEvent(new Event(CHANGED));
  }
}

// ------------------------------------------------------------------ at launch

/** Providers this device said Not now to at launch: the launch sheet doesn't ask about them again. */
export const LATER_KEY = "etude.aiConsent.later";
const later = (): string[] => {
  try {
    return putOffList(localStorage.getItem(LATER_KEY));
  } catch {
    return [];
  }
};
const keepLater = (ids: string[]) => {
  try {
    localStorage.setItem(LATER_KEY, JSON.stringify([...new Set([...later(), ...ids])]));
  } catch {
    // Private mode or blocked storage: the sheet may ask again next launch.
  }
};

/**
 * In the iPhone app, once per launch once the collection is ready and first-run setup isn't showing: AI set up before the
 * app asked (an earlier version) gets the same question, in one sheet for every provider in use.
 */
export function AiConsentAtLaunch({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const [ids, setIds] = useState<string[] | null>(null);
  const checked = useRef(false);
  useEffect(() => {
    if (!enabled || checked.current || !asksAiConsent()) return;
    checked.current = true;
    api.aiConsent().then(
      (st) => {
        const need = launchAsks(st, later());
        if (need.length) setIds(need);
      },
      () => {},
    );
  }, [enabled]);
  return (
    <ConsentDialog
      open={Boolean(ids)}
      ids={ids}
      intro={t("settings.ai.consent.launchIntro")}
      onCancel={() => {
        if (!ids) return;
        keepLater(ids);
        setIds(null);
      }}
      onAgree={() => {
        if (!ids) return;
        void recordConsent(ids).then(() => setIds(null));
      }}
    />
  );
}

// ------------------------------------------------------------------ Settings

/** Settings → AI grading, in the iPhone app: who grading and the assistant send to, and your OK for each. */
export function AiConsentBlocks(props: { savedAi: unknown }) {
  return asksAiConsent() ? <ConsentList {...props} /> : null;
}

function ConsentList({ savedAi }: { savedAi: unknown }) {
  const { t } = useI18n();
  const [st, setSt] = useState<AiConsentStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const remote = useRemoteAgent();
  const key = JSON.stringify(savedAi);
  const load = useCallback(() => api.aiConsent().then(setSt, () => setSt(null)), []);
  useEffect(() => {
    void load();
    const h = () => void load();
    window.addEventListener(CHANGED, h);
    return () => window.removeEventListener(CHANGED, h);
  }, [load, key]);
  const act = async (id: string, agree: boolean) => {
    setBusy(id);
    try {
      setSt(agree ? await api.agreeToAi(id) : await api.withdrawAiConsent(id));
      if (!agree) {
        const remoteUrl = remoteAgentNow()?.url;
        const remoteId = remoteUrl ? aiProviderId({ kind: "openai-chat", url: remoteUrl }) : null;
        if (remoteId && remoteId === id) {
          clearRemoteAgent();
          void profilesApi.load().catch(() => {});
        }
      }
      window.dispatchEvent(new Event(CHANGED));
    } catch (e) {
      toast.error(t("settings.ai.consent.saveFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const listed = st?.providers ?? [];
  const seen = new Set(listed.map((p) => p.id));
  const extra = Object.entries(st?.agreed ?? {})
    .filter(([id, when]) => !!id.trim() && !!when && !seen.has(id))
    .map(([id, agreed]) => ({ id, name: aiProviderName(id), for: [] as ("grading" | "assistant")[], ready: false, agreed }));
  for (const p of extra) seen.add(p.id);
  const remoteUrl = remote.url ?? remoteAgentNow()?.url;
  const remoteId = remoteUrl ? aiProviderId({ kind: "openai-chat", url: remoteUrl }) : null;
  const remoteRow =
    remoteId && !seen.has(remoteId)
      ? [{ id: remoteId, name: aiProviderName(remoteId), for: ["assistant"] as ("grading" | "assistant")[], ready: true, agreed: st?.agreed?.[remoteId] ?? null }]
      : [];
  const rows = [...listed, ...extra, ...remoteRow];
  return (
    <>
      {rows.map((p) => (
        <Block
          key={p.id}
          title={p.agreed ? t("settings.ai.consent.sendingToTitle", { name: p.name }) : t("settings.ai.consent.dialogTitle", { providers: p.name })}
          description={
            p.agreed
              ? t("settings.ai.consent.rowDescriptionAgreed", { sentence: consentSentence([p.id]), date: day(p.agreed) })
              : t("settings.ai.consent.rowDescriptionPending", { sentence: consentSentence([p.id]) })
          }
          stackAside
          aside={
            p.agreed ? (
              <Button size="sm" variant="ghost" className="phone:h-10 h-8 text-muted-foreground" disabled={busy === p.id} onClick={() => void act(p.id, false)}>{t("settings.ai.consent.withdraw")}</Button>
            ) : (
              <Button size="sm" className="phone:h-10 h-8" disabled={busy === p.id} onClick={() => void act(p.id, true)} data-ai-agree={p.id}>{t("settings.ai.consent.agree")}</Button>
            )
          }
        />
      ))}
    </>
  );
}

/** An Ask message the engine held back: it would go to a provider the person hasn't agreed to (iPhone app). */
export const consentProvider = (e: unknown): string | null => {
  const x = e as { code?: unknown; provider?: unknown } | null;
  return x?.code === "ai_consent" && typeof x.provider === "string" ? x.provider : null;
};
