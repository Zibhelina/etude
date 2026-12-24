// Sub-cards for Quick AI Connect: Detected Local Agents, Direct API Key inline paste bar, and Local Models.
import {
  Check,
  CircleAlert,
  CircleCheck,
  Copy,
  Cpu,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { canShowPurchases } from "@/lib/platform";
import {
  QUICK_API_PROVIDERS,
  QUICK_LOCAL_PRESETS,
  type ApiQuickState,
  type DetectedLocalAgentItem,
  type LocalModelQuickState,
  type QuickApiProviderId,
  type QuickApiProviderSpec,
  type QuickStatus,
} from "./ai-quick-connect-model";

export function StatusBadge({ status }: { status: QuickStatus }) {
  const { t } = useI18n();
  const labelKey =
    status === "connected"
      ? "settings.ai.quick.badge.connected"
      : status === "detected"
        ? "settings.ai.quick.badge.detected"
        : status === "needs_adapter"
          ? "settings.ai.quick.badge.needsAdapter"
          : "settings.ai.quick.badge.setup";
  return (
    <span className="qc-badge" data-status={status}>
      <span className="qc-badge-dot" aria-hidden="true" />
      {t(labelKey)}
    </span>
  );
}

export function LocalAgentsQuickCard({
  agents,
  checking,
  busyId,
  onRecheck,
  onConnect,
  onCopy,
}: {
  agents: DetectedLocalAgentItem[];
  checking: boolean;
  busyId: string | null;
  onRecheck(): void;
  onConnect(item: DetectedLocalAgentItem): void;
  onCopy(cmd: string): void;
}) {
  const { t } = useI18n();
  const overallStatus: QuickStatus = agents.some((a) => a.status === "connected")
    ? "connected"
    : agents.some((a) => a.ready)
      ? "detected"
      : "setup";
  return (
    <div className="qc-card qc-card-wide" data-quick-card="local-agents">
      <div className="qc-card-top">
        <div className="qc-card-id">
          <span className="qc-icon" aria-hidden="true">
            <Terminal strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <div className="qc-card-title">{t("settings.ai.quick.localAgents.title")}</div>
            <p className="qc-card-desc">{t("settings.ai.quick.localAgents.description")}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <StatusBadge status={overallStatus} />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs text-muted-foreground"
            disabled={checking || busyId !== null}
            onClick={onRecheck}
            aria-label={t("localAgents.recheck")}
          >
            <RefreshCw className={`size-3.5 ${checking ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>
      {agents.length === 0 ? (
        <p className="qc-card-desc">{t("settings.ai.quick.localAgents.empty")}</p>
      ) : (
        <div className="qc-agent-grid">
          {agents.map((item) => (
            <div key={item.id} className="qc-agent-tile" data-local-agent={item.id} data-has-cmd={item.needs ? "true" : undefined}>
              <div className="qc-agent-meta">
                <div className="qc-agent-name-row">
                  <span className="qc-agent-name">{item.label}</span>
                  {item.status !== "detected" && <StatusBadge status={item.status} />}
                </div>
                {item.needs && (
                  <>
                    <span className="text-xs text-muted-foreground">{t("localAgents.adapter")}</span>
                    <code className="qc-agent-cmd">{item.needs}</code>
                  </>
                )}
              </div>
              {item.needs ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 shrink-0 gap-1.5 text-xs"
                  onClick={() => onCopy(item.needs!)}
                >
                  <Copy className="size-3.5" />
                  {t("settings.common.copy")}
                </Button>
              ) : item.status === "connected" ? (
                <span role="status" className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success">
                  <Check className="size-3.5" />
                  {t("localAgents.connected")}
                </span>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 shrink-0 text-xs"
                  aria-label={`${t("localAgents.connect")} · ${item.label}`}
                  disabled={busyId !== null || checking}
                  onClick={() => onConnect(item)}
                >
                  {busyId === item.id ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  {t("localAgents.connect")}
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ApiKeyQuickCard({
  state,
  keyStatus,
  open,
  provider,
  selectedSpec,
  value,
  busy,
  feedback,
  onToggle,
  onSelectProvider,
  onChangeValue,
  onSaveAndTest,
  onRemove,
}: {
  state: ApiQuickState;
  keyStatus: Record<string, boolean>;
  open: boolean;
  provider: QuickApiProviderId;
  selectedSpec: QuickApiProviderSpec;
  value: string;
  busy: boolean;
  feedback: { tone: "ok" | "error"; text: string } | null;
  onToggle(): void;
  onSelectProvider(id: QuickApiProviderId): void;
  onChangeValue(val: string): void;
  onSaveAndTest(): void;
  onRemove(): void;
}) {
  const { t } = useI18n();
  const connectedLabels = state.connectedIds
    .map((id) => QUICK_API_PROVIDERS.find((p) => p.id === id)?.shortLabel ?? id)
    .join(", ");
  return (
    <div className="qc-card" data-quick-card="api" data-expanded={open ? "true" : undefined}>
      <div className="qc-card-top">
        <div className="qc-card-id">
          <span className="qc-icon" aria-hidden="true">
            <KeyRound strokeWidth={1.75} />
          </span>
          <div className="qc-card-title">{t("settings.ai.quick.api.title")}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <StatusBadge status={state.status} />
          {open && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-muted-foreground"
              aria-expanded={open}
              onClick={onToggle}
              data-quick-action="api"
            >
              {t("settings.common.cancel")}
            </Button>
          )}
        </div>
      </div>
      <p className="qc-card-desc">
        {state.connectedIds.length > 0
          ? t("settings.ai.quick.api.connectedList", { providers: connectedLabels })
          : t("settings.ai.quick.api.description")}
      </p>
      {!open && (
        <div className="qc-card-actions">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            aria-expanded={open}
            onClick={onToggle}
            data-quick-action="api"
          >
            {state.connectedIds.length > 0
              ? t("settings.ai.quick.api.manage")
              : t("settings.ai.quick.api.addKey")}
          </Button>
        </div>
      )}
      <SmoothFold open={open} unmountWhenClosed>
        <div className="qc-inline-box" data-quick-api-panel>
          <div className="qc-chips" role="group" aria-label={t("settings.ai.quick.api.chooseProvider")}>
            {QUICK_API_PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="qc-chip"
                aria-pressed={provider === p.id}
                onClick={() => onSelectProvider(p.id)}
                data-quick-api-provider={p.id}
              >
                {keyStatus[p.env] && <span className="qc-chip-dot" aria-hidden="true" />}
                {p.shortLabel}
              </button>
            ))}
          </div>
          <div className="qc-input-row">
            <Input
              type="password"
              aria-label={t("settings.ai.keys.inputAria", { name: selectedSpec.env })}
              autoComplete="off"
              spellCheck={false}
              placeholder={
                keyStatus[selectedSpec.env]
                  ? t("settings.ai.keys.placeholderReplace")
                  : t("settings.ai.quick.api.placeholder", { prefix: selectedSpec.placeholder })
              }
              className="font-mono"
              value={value}
              onChange={(e) => onChangeValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && value.trim() && !busy) onSaveAndTest();
              }}
              data-quick-api-input
            />
            <Button
              type="button"
              size="sm"
              className="h-9 shrink-0 gap-1.5 px-3.5 text-xs"
              disabled={busy || !value.trim()}
              onClick={onSaveAndTest}
              data-quick-api-save
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {busy ? t("settings.ai.quick.api.testing") : t("settings.ai.quick.api.saveAndTest")}
            </Button>
            {keyStatus[selectedSpec.env] && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 shrink-0 text-xs"
                disabled={busy}
                onClick={onRemove}
              >
                {t("settings.common.remove")}
              </Button>
            )}
          </div>
          {feedback && (
            <div className="qc-feedback" data-tone={feedback.tone} role="status">
              {feedback.tone === "ok" ? <CircleCheck /> : <CircleAlert />}
              <span>{feedback.text}</span>
            </div>
          )}
          {canShowPurchases() && (
            <div>
              <a
                href={selectedSpec.docsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                {t("settings.ai.quick.api.getKeyFor", { provider: selectedSpec.label })}
                <ExternalLink className="size-3" />
              </a>
            </div>
          )}
        </div>
      </SmoothFold>
    </div>
  );
}

export function LocalModelsQuickCard({
  state,
  open,
  preset,
  url,
  busy,
  feedback,
  onToggle,
  onPickPreset,
  onChangeUrl,
  onCheckConnect,
}: {
  state: LocalModelQuickState;
  open: boolean;
  preset: "ollama" | "lmstudio";
  url: string;
  busy: boolean;
  feedback: { tone: "ok" | "error" | "info"; text: string } | null;
  onToggle(): void;
  onPickPreset(id: "ollama" | "lmstudio", chatUrl: string): void;
  onChangeUrl(val: string): void;
  onCheckConnect(targetUrl?: string): void;
}) {
  const { t } = useI18n();
  return (
    <div className="qc-card" data-quick-card="local" data-expanded={open ? "true" : undefined}>
      <div className="qc-card-top">
        <div className="qc-card-id">
          <span className="qc-icon" aria-hidden="true">
            <Cpu strokeWidth={1.75} />
          </span>
          <div className="qc-card-title">{t("settings.ai.quick.local.title")}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <StatusBadge status={state.status} />
          {open && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-muted-foreground"
              aria-expanded={open}
              onClick={onToggle}
              data-quick-action="local"
            >
              {t("settings.common.cancel")}
            </Button>
          )}
        </div>
      </div>
      <p className="qc-card-desc">
        {state.reachableServer
          ? state.modelCount > 0
            ? t("settings.ai.quick.local.detectedSummary", {
                server: state.reachableServer.label,
                count: state.modelCount,
                n: fmtNumber(state.modelCount),
              })
            : t("settings.ai.quick.local.detectedRunning", { server: state.reachableServer.label })
          : t("settings.ai.quick.local.description")}
      </p>
      {!open && (
        <div className="qc-card-actions">
          {state.status === "detected" && state.reachableServer ? (
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={busy}
              onClick={() => onCheckConnect(state.reachableServer!.chatUrl)}
              data-quick-action="local-connect"
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {t("settings.ai.quick.local.connectServer", { server: state.reachableServer.label })}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            aria-expanded={open}
            onClick={onToggle}
            data-quick-action="local"
          >
            {state.status === "connected"
              ? t("settings.ai.quick.local.manage")
              : t("settings.ai.quick.local.setup")}
          </Button>
        </div>
      )}
      <SmoothFold open={open} unmountWhenClosed>
        <div className="qc-inline-box" data-quick-local-panel>
          <div className="qc-chips" role="group" aria-label={t("settings.ai.quick.local.chooseServer")}>
            {QUICK_LOCAL_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="qc-chip"
                aria-pressed={preset === p.id}
                onClick={() => onPickPreset(p.id, p.chatUrl)}
                data-quick-local-preset={p.id}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="qc-input-row">
            <Input
              aria-label={t("settings.ai.field.url")}
              spellCheck={false}
              autoComplete="off"
              placeholder={QUICK_LOCAL_PRESETS[0].chatUrl}
              className="font-mono"
              value={url}
              onChange={(e) => onChangeUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && url.trim() && !busy) onCheckConnect(url);
              }}
              data-quick-local-url
            />
            <Button
              type="button"
              size="sm"
              className="h-9 shrink-0 gap-1.5 px-3.5 text-xs"
              disabled={busy || !url.trim()}
              onClick={() => onCheckConnect(url)}
              data-quick-local-check
            >
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {busy ? t("settings.ai.local.detecting") : t("settings.ai.quick.local.checkConnect")}
            </Button>
          </div>
          {feedback && (
            <div className="qc-feedback" data-tone={feedback.tone} role="status">
              {feedback.tone === "ok" ? <CircleCheck /> : <CircleAlert />}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </SmoothFold>
    </div>
  );
}
