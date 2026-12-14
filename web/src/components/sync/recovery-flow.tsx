import { Check, Copy, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { Block } from "@/components/settings-ui";
import type { SyncStatus } from "./flow.ts";
import { Notice, StepTitle, TextInput, withInline } from "./controls.tsx";
import type { SyncState } from "./use-sync-state.ts";

export function RecoveryFlow({
  status, setError, busy, password, setPassword, confirm, setConfirm, useRecovery, setUseRecovery,
  recoveryInput, setRecoveryInput, recoveryKey, recoveryConfirmed, setRecoveryConfirmed, copied,
  setWithPassword, unlock, signOut, copyRecovery, finishRecovery, newVault, serverVault, noPasswordStart,
  problem, flow,
}: SyncState["recovery"] & { status: SyncStatus }) {
  const { t } = useI18n();
  return (
    <>
      {flow === "password" && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void unlock(noPasswordStart || serverVault);
          }}
        >
          <StepTitle
            title={noPasswordStart || serverVault ? t("sync.unlock.startSyncing") : newVault ? t("sync.unlock.createPasswordTitle") : t("sync.unlock.title")}
            lead={
              serverVault
                ? status.email
                  ? withInline(t("sync.unlock.serverVaultAsLead", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{status.email}</span>)
                  : t("sync.unlock.serverVaultLead")
                : noPasswordStart
                  ? t("sync.unlock.noPasswordLead")
                  : newVault && status.passwordOptional
                    ? t("sync.unlock.newVaultOptionalLead")
                    : newVault
                      ? t("sync.unlock.newVaultLead")
                      : status.email
                        ? withInline(t("sync.unlock.existingVaultAsLead", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{status.email}</span>)
                        : t("sync.unlock.existingVaultLead")
            }
          />
          {noPasswordStart || serverVault ? (
            <>
              {problem && <Notice>{problem}</Notice>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                  {busy === "unlock" && <Loader2 className="size-4 animate-spin" />}
                  {t("sync.unlock.startSyncing")}
                </Button>
                {noPasswordStart && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="phone:h-10 gap-1.5 h-8"
                    disabled={!!busy}
                    onClick={() => {
                      setWithPassword(true);
                      setError(null);
                    }}
                  >
                    {t("sync.unlock.usePasswordInstead")}
                  </Button>
                )}
              </div>
            </>
          ) : status.hasKeys && useRecovery ? (
            <>
              <TextInput label={t("sync.field.recoveryKey")} value={recoveryInput} onChange={setRecoveryInput} autoComplete="off" mono placeholder={t("sync.field.recoveryKeyPlaceholder")} />
              {problem && <Notice>{problem}</Notice>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                  {busy === "unlock" && <Loader2 className="size-4 animate-spin" />}
                  {t("sync.unlock.unlockButton")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="phone:h-10 gap-1.5 h-8"
                  disabled={!!busy}
                  onClick={() => {
                    setUseRecovery(false);
                    setRecoveryInput("");
                    setError(null);
                  }}
                >
                  {t("sync.unlock.usePassword")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <TextInput label={newVault ? t("sync.field.syncPassword") : t("sync.field.password")} type="password" value={password} onChange={setPassword} autoComplete={newVault ? "new-password" : "current-password"} />
              {newVault && <TextInput label={t("sync.field.confirmPassword")} type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />}
              {problem && <Notice>{problem}</Notice>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                  {busy === "unlock" && <Loader2 className="size-4 animate-spin" />}
                  {newVault ? t("sync.unlock.startSyncing") : t("sync.unlock.unlockButton")}
                </Button>
                {newVault && status.passwordOptional && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="phone:h-10 gap-1.5 h-8"
                    disabled={!!busy}
                    onClick={() => {
                      setWithPassword(false);
                      setPassword("");
                      setConfirm("");
                      setError(null);
                    }}
                  >
                    {t("sync.unlock.syncWithoutPassword")}
                  </Button>
                )}
                {status.hasKeys && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="phone:h-10 gap-1.5 h-8"
                    disabled={!!busy}
                    onClick={() => {
                      setUseRecovery(true);
                      setPassword("");
                      setConfirm("");
                      setError(null);
                    }}
                  >
                    {t("sync.unlock.forgotUseRecovery")}
                  </Button>
                )}
              </div>
            </>
          )}
          {status.kind === "cloud" && (
            <p className="text-xs text-muted-foreground">
              {withInline(
                t("sync.unlock.notYouSignOut", { action: "\u0000" }),
                "\u0000",
                <button type="button" className="underline underline-offset-2 hover:text-foreground" disabled={!!busy} onClick={() => void signOut()}>
                  {t("sync.action.signOut")}
                </button>,
              )}
            </p>
          )}
        </form>
      )}
      {status && flow === "recovery" && recoveryKey && (
        <Block title={t("sync.recovery.title")} description={t("sync.recovery.description")}>
          <div className="rounded-lg border border-warning/40 bg-warning/5 p-3.5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <code className="min-w-0 flex-1 select-all font-mono text-[13px] leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{recoveryKey}</code>
              <Button type="button" variant="outline" size="sm" className="phone:h-10 shrink-0 gap-1.5 h-8" onClick={() => void copyRecovery()}>
                {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
                {copied ? t("sync.action.copied") : t("sync.action.copy")}
              </Button>
            </div>
          </div>
          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--highlight)]"
              checked={recoveryConfirmed}
              onChange={(e) => setRecoveryConfirmed(e.target.checked)}
            />
            <span>{t("sync.recovery.confirmSaved")}</span>
          </label>
          <div>
            <Button type="button" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!recoveryConfirmed} onClick={finishRecovery}>
              {t("sync.action.continue")}
            </Button>
          </div>
        </Block>
      )}
    </>
  );
}
