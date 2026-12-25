// What the phone Ask screen shows when it can't answer yet, when a reply failed, and where the chat was opened from.
import { useSyncExternalStore } from "react";
import { CalendarDays, RotateCw, X } from "lucide-react";
import { AiQuickConnect } from "@/components/ai-quick-connect";
import { Logo } from "@/components/logo";
import type { AskOrigin } from "@/components/phone-ask-context";
import { PhoneFlashcardsIcon, PhoneNotebookIcon } from "@/components/phone-icons";
import type { AgentReadiness } from "@/lib/agent";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import type { RemoteAgentState } from "@/lib/remote-agent";
import { cn } from "@/lib/utils";

const onlineChanges = (fn: () => void) => {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
};
export const useOnline = () => useSyncExternalStore(onlineChanges, () => navigator.onLine !== false);

export type AskBlock = "offline" | "off" | "unconfigured" | "consent" | "error" | "agent";

/** Why a message can't go right now; null when it can, or while that is still being checked. */
export function askBlock(readiness: AgentReadiness, online: boolean): AskBlock | null {
  const { status, reason } = readiness;
  if (status === "off" || status === "unconfigured") return status;
  if (status === "unavailable") return reason === "ai_consent" ? "consent" : "agent";
  if (status === "error") return online ? "error" : "offline";
  return online ? null : "offline";
}

export function PhoneAskBlocked({ kind, compact, onSettings, onRetry, onConsent }: {
  kind: AskBlock;
  /** One slim line above the composer, once the chat has messages. */
  compact?: boolean;
  onSettings(): void;
  onRetry(): void;
  onConsent(): void;
}) {
  const { t } = useI18n();
  const action =
    kind === "consent"
      ? { label: t("agent.phone.state.consentAction"), run: onConsent }
      : kind === "off" || kind === "unconfigured" || kind === "agent"
        ? { label: t("agent.phone.state.openSettings"), run: onSettings }
        : { label: t("compose.retry"), run: onRetry };
  const go = () => {
    haptic("light");
    action.run();
  };
  if (compact)
    return (
      <div role="status" data-ask-blocked={kind} className="m-ask-banner">
        <span className="min-w-0 flex-1">{t(`agent.phone.state.${kind}Title`)}</span>
        <button type="button" onClick={go}>{action.label}</button>
      </div>
    );
  if (kind === "off" || kind === "unconfigured")
    return (
      <div role="status" data-ask-blocked={kind} data-agent-empty className="m-reveal mx-auto my-auto w-full max-w-[640px] py-4">
        <AiQuickConnect variant="stage" onConnected={onRetry} onOpenSettings={onSettings} />
      </div>
    );
  return (
    <div role="status" data-ask-blocked={kind} data-agent-empty className="m-reveal m-ask-blocked">
      <Logo className="size-11 text-current" />
      <h1>{t(`agent.phone.state.${kind}Title`)}</h1>
      <p>{t(`agent.phone.state.${kind}Body`)}</p>
      <button type="button" onClick={go} className="m-ask-btn is-primary">{action.label}</button>
    </div>
  );
}

export function PhoneAskRetry({ onRetry }: { onRetry(): void }) {
  const { t } = useI18n();
  return (
    <div role="alert" data-ask-retry className="m-ask-banner">
      <span className="min-w-0 flex-1">{t("agent.phone.reply.failed")}</span>
      <button
        type="button"
        onClick={() => {
          haptic("light");
          onRetry();
        }}
      >
        <RotateCw className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
        {t("compose.retry")}
      </button>
    </div>
  );
}

export function PhoneAskRemoteBanner({
  remote,
  retrying,
  onRetry,
  onSettings,
}: {
  remote: RemoteAgentState;
  retrying: boolean;
  onRetry(): void;
  onSettings(): void;
}) {
  const { t } = useI18n();
  const checking = retrying || remote.status === "checking";
  const unauthorized = !!remote.unauthorized && !checking;
  const label = checking
    ? "Connecting to host…"
    : unauthorized
      ? remote.error || "Unauthorized — check your access token."
      : "Remote host offline";
  return (
    <div role="status" data-ask-blocked="remote-host" data-remote-status={remote.status} className="m-ask-banner">
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {unauthorized ? (
        <button
          type="button"
          onClick={() => {
            haptic("light");
            onSettings();
          }}
        >
          {t("agent.phone.state.openSettings")}
        </button>
      ) : (
        <button
          type="button"
          disabled={checking}
          onClick={() => {
            haptic("light");
            onRetry();
          }}
        >
          <RotateCw className={cn("size-3.5", checking && "animate-spin")} strokeWidth={2.2} aria-hidden="true" />
          {checking ? "Connecting…" : t("compose.retry")}
        </button>
      )}
    </div>
  );
}

const ORIGIN_ICON = { deck: PhoneFlashcardsIcon, study: PhoneFlashcardsIcon, note: PhoneNotebookIcon, agenda: CalendarDays };
const ORIGIN_KIND = { deck: "agent.phone.context.deck", study: "agent.phone.context.study", note: "agent.phone.context.note", agenda: "shell.nav.agenda" };

export function PhoneAskOriginChip({ origin, onClear }: { origin: AskOrigin; onClear(): void }) {
  const { t } = useI18n();
  const Icon = ORIGIN_ICON[origin.kind];
  const kind = t(ORIGIN_KIND[origin.kind]);
  return (
    <div className="m-ask-origin" data-ask-origin={origin.kind}>
      <Icon className="size-[15px] shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">
        {kind}
        {origin.title && <b>{origin.title}</b>}
      </span>
      <button
        type="button"
        aria-label={t("agent.phone.context.removeAria", { name: origin.title || kind })}
        onClick={() => {
          haptic("light");
          onClear();
        }}
      >
        <X className="size-3.5" strokeWidth={2.2} />
      </button>
    </div>
  );
}
