import type { ReactNode } from "react";
import { ChevronRight, Loader2, Lock, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { fmtDateTime, fmtFixedPercent, fmtNumber, localizedStoreSafeMessage, useI18n } from "@/lib/i18n";
import { Block } from "@/components/settings-ui";
import { relative } from "@/lib/api";
import { cn } from "@/lib/utils";
import { bytes } from "@/lib/account";
import { haptic } from "@/lib/haptics";
import { isNativeApp } from "@/lib/platform";
import { DEFAULT_SERVER, type SyncStatus, type SyncProgress } from "./flow.ts";
import { Notice, StepTitle, SyncRow, TextInput } from "./controls.tsx";
import type { SyncState } from "./use-sync-state.ts";

export function ReadyPanel({
  status, plan, phone = false, phonePlan, phonePlanChooser, acct, error, setError, busy, password, setPassword, confirm, setConfirm, confirmOff,
  setConfirmOff, protecting, setProtecting, changingPassword, setChangingPassword, currentPassword,
  setCurrentPassword, withRecovery, setWithRecovery, confirmUnprotect, setConfirmUnprotect, protect,
  changePassword, unprotect, syncNow, signOut, endToEnd, syncing, problem, stateLabel, billingOn, planActive,
  cloud,
}: SyncState["ready"] & { status: SyncStatus; plan: ReactNode; phone?: boolean; phonePlan?: ReactNode; phonePlanChooser?: ReactNode }) {
  const { t } = useI18n();
  return (
    <>
      {phone ? (
        <div className="flex flex-col divide-y divide-[var(--phone-rule,var(--et-hairline))]">
          {/* Top sync status + primary Sync now action */}
          <div className="flex flex-col gap-3.5 px-4 py-4">
            <div className="flex items-center justify-between gap-3" data-sync-state={syncing ? "syncing" : problem ? "problem" : "ok"}>
              <div className="flex min-w-0 items-center gap-2.5">
                <span className={cn("size-2.5 shrink-0 rounded-full", syncing ? "animate-pulse bg-highlight" : problem || (cloud && billingOn && acct && !planActive) ? "bg-destructive" : "bg-success")} />
                <span className="truncate text-[16px] font-[480] text-foreground">
                  {cloud && billingOn && acct && !planActive ? t("sync.ready.offForAccount") : stateLabel}
                </span>
              </div>
              <span className="shrink-0 text-[14px] text-muted-foreground tabular">
                {status.lastSync ? relative(status.lastSync) : t("sync.ready.never")}
              </span>
            </div>

            {problem && !protecting && !changingPassword && <Notice>{problem}</Notice>}
            {syncing && status.progress && <ProgressRow p={status.progress} />}
            {!syncing && status.media?.active && (
              <div className="flex flex-col gap-1.5" data-sync-media="active">
                <span className="text-[13.5px] text-muted-foreground">{t("sync.ready.mediaActive")}</span>
                {status.media.progress && <ProgressRow p={status.media.progress} label={t("sync.progress.mediaLabel")} media />}
              </div>
            )}
            {!syncing && !status.media?.active && status.media?.error && (
              <p className="text-[13.5px] text-muted-foreground" data-sync-media="error">
                {t("sync.ready.mediaError", { error: localizedStoreSafeMessage(status.media.error) })}
              </p>
            )}

            <Button
              type="button"
              size="sm"
              className="h-11 w-full gap-2 rounded-[var(--et-r-control)] text-[15px] font-semibold"
              disabled={!!busy || status.busy || (cloud && billingOn && !!acct && !planActive)}
              onClick={() => {
                haptic("light");
                void syncNow();
              }}
            >
              {syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              {t("sync.ready.syncNow")}
            </Button>
          </div>

          {/* Full-width Storage, AI credits & Plan rows matching iOS 26 Usage & Limits */}
          {phonePlan}

          {/* Account email row (single line, clean truncate) */}
          {status.email && (
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <span className="shrink-0 text-[16px] font-[450] text-foreground">{t("sync.ready.account")}</span>
              <span className="min-w-0 truncate text-right text-[14.5px] text-muted-foreground">{status.email}</span>
            </div>
          )}

          {/* Encryption row */}
          {status.mode && (
            <div className="flex flex-col gap-2 px-4 py-4" data-sync-mode={status.mode}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[16px] font-[450] text-foreground">
                    {endToEnd ? t("sync.ready.encryptionEndToEnd") : t("sync.ready.encryptionServerKey")}
                  </div>
                  <div className="mt-0.5 text-[13.5px] leading-snug text-muted-foreground">
                    {endToEnd ? t("sync.ready.encryptionEndToEndHint") : t("sync.ready.encryptionServerKeyHint")}
                  </div>
                </div>
                {endToEnd && !protecting && !changingPassword && (
                  <button
                    type="button"
                    disabled={!!busy || status.busy}
                    onClick={() => {
                      haptic("light");
                      setChangingPassword(true);
                      setError(null);
                    }}
                    data-change-sync-password
                    className="inline-flex shrink-0 items-center gap-1 text-[14.5px] font-medium text-primary active:opacity-70 disabled:opacity-50"
                  >
                    {t("sync.action.change")}
                    <ChevronRight className="size-4 text-muted-foreground/50" />
                  </button>
                )}
                {cloud && !protecting && !endToEnd && (
                  <button
                    type="button"
                    disabled={!!busy || status.busy}
                    onClick={() => {
                      haptic("light");
                      setProtecting(true);
                      setError(null);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 text-[14.5px] font-medium text-primary active:opacity-70 disabled:opacity-50"
                  >
                    {t("sync.password.addButton")}
                    <ChevronRight className="size-4 text-muted-foreground/50" />
                  </button>
                )}
              </div>
              {cloud && !protecting && endToEnd && status.passwordOptional && (
                <button
                  type="button"
                  disabled={!!busy || status.busy}
                  onClick={() => setConfirmUnprotect(true)}
                  className="self-start text-[13px] text-muted-foreground active:text-foreground disabled:opacity-50"
                >
                  {t("sync.ready.removePassword")}
                </button>
              )}
            </div>
          )}

          {(status.kind === "folder" || (status.server && status.server !== DEFAULT_SERVER)) && (
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <span className="shrink-0 text-[16px] font-[450] text-foreground">{status.kind === "folder" ? t("sync.ready.folder") : t("sync.field.server")}</span>
              <span className="min-w-0 truncate font-mono text-[13px] text-muted-foreground">
                {status.kind === "folder" ? status.folder ?? t("sync.ready.notSet") : status.server}
              </span>
            </div>
          )}

          {phonePlanChooser}

          {changingPassword && (
            <form
              className="flex flex-col gap-4 px-4 py-4"
              data-sync-step="password"
              onSubmit={(e) => {
                e.preventDefault();
                void changePassword();
              }}
            >
              <StepTitle title={t("sync.ready.changePassword")} lead={t("sync.password.changeLead")} />
              <div className="flex flex-col gap-1.5">
                <TextInput
                  label={withRecovery ? t("sync.field.recoveryKey") : t("sync.password.currentLabel")}
                  type={withRecovery ? "text" : "password"}
                  mono={withRecovery}
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  autoComplete={withRecovery ? "off" : "current-password"}
                  placeholder={withRecovery ? t("sync.field.recoveryKeyPlaceholder") : undefined}
                />
                <button
                  type="button"
                  className="self-start text-[13px] text-primary"
                  onClick={() => {
                    setWithRecovery(!withRecovery);
                    setCurrentPassword("");
                    setError(null);
                  }}
                >
                  {withRecovery ? t("sync.password.useCurrentInstead") : t("sync.unlock.forgotUseRecovery")}
                </button>
              </div>
              <TextInput label={t("sync.password.newLabel")} type="password" value={password} onChange={setPassword} autoComplete="new-password" hint={t("sync.password.minLengthHint")} />
              <TextInput label={t("sync.password.confirmNewLabel")} type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
              {error && <Notice>{localizedStoreSafeMessage(error)}</Notice>}
              <div className="flex items-center gap-2">
                <Button type="submit" size="sm" className="h-11 flex-1 rounded-[var(--et-r-control)] gap-1.5" disabled={!!busy}>
                  {busy === "password" && <Loader2 className="size-4 animate-spin" />}
                  {t("sync.password.changeButton")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-11 rounded-[var(--et-r-control)] px-4"
                  disabled={!!busy}
                  onClick={() => {
                    setChangingPassword(false);
                    setCurrentPassword("");
                    setPassword("");
                    setConfirm("");
                    setWithRecovery(false);
                    setError(null);
                  }}
                >
                  {t("sync.action.cancel")}
                </Button>
              </div>
            </form>
          )}

          {protecting && (
            <form
              className="flex flex-col gap-4 px-4 py-4"
              data-sync-step="protect"
              onSubmit={(e) => {
                e.preventDefault();
                void protect();
              }}
            >
              <StepTitle title={t("sync.ready.addPassword")} lead={t("sync.password.addLead")} />
              <TextInput label={t("sync.field.syncPassword")} type="password" value={password} onChange={setPassword} autoComplete="new-password" hint={t("sync.password.minLengthHint")} />
              <TextInput label={t("sync.field.confirmPassword")} type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
              {error && <Notice>{localizedStoreSafeMessage(error)}</Notice>}
              <div className="flex items-center gap-2">
                <Button type="submit" size="sm" className="h-11 flex-1 rounded-[var(--et-r-control)] gap-1.5" disabled={!!busy}>
                  {busy === "protect" && <Loader2 className="size-4 animate-spin" />}
                  {t("sync.password.addButton")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-11 rounded-[var(--et-r-control)] px-4"
                  disabled={!!busy}
                  onClick={() => {
                    setProtecting(false);
                    setPassword("");
                    setConfirm("");
                    setError(null);
                  }}
                >
                  {t("sync.action.cancel")}
                </Button>
              </div>
            </form>
          )}

          {/* Clean destructive Sign out row like iOS 26 Data controls */}
          <button
            type="button"
            disabled={!!busy || status.busy}
            onClick={() => {
              haptic("light");
              setConfirmOff(true);
            }}
            className="flex min-h-[54px] w-full items-center gap-3 px-4 py-3.5 text-left text-[16px] font-[450] text-destructive transition-colors active:bg-foreground/[0.06] disabled:opacity-45"
          >
            <LogOut className="size-[18px]" strokeWidth={1.9} />
            {t("sync.action.signOut")}
          </button>
        </div>
      ) : (
        <>
          <Block>
        <SyncRow
          title={
            <div className="flex items-center gap-2.5" data-sync-state={syncing ? "syncing" : problem ? "problem" : "ok"}>
              <span
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  syncing
                    ? "animate-pulse bg-highlight"
                    : problem || (cloud && billingOn && acct && !planActive)
                      ? "bg-destructive"
                      : "bg-success",
                )}
              />
              <h3 className="text-[15.5px] font-semibold tracking-[-0.01em] text-foreground">
                {cloud && billingOn && acct && !planActive ? t("sync.ready.offForAccount") : stateLabel}
              </h3>
            </div>
          }
          description={
            <span className="inline-flex flex-wrap items-center gap-x-1.5 tabular-nums">
              <span>{t("sync.ready.lastSync")}</span>
              <span aria-hidden="true">·</span>
              {status.lastSync ? (
                <>
                  <time className="text-foreground/85" dateTime={status.lastSync}>{relative(status.lastSync)}</time>
                  <span aria-hidden="true">·</span>
                  <span>{fmtDateTime(status.lastSync)}</span>
                </>
              ) : (
                <span>{t("sync.ready.never")}</span>
              )}
            </span>
          }
          aside={
            <Button
              type="button"
              size="sm"
              className="phone:h-10 gap-1.5 h-8"
              disabled={!!busy || status.busy || (cloud && billingOn && !!acct && !planActive)}
              onClick={() => void syncNow()}
            >
              {syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
              {t("sync.ready.syncNow")}
            </Button>
          }
        />
        {problem && !protecting && !changingPassword && <Notice>{problem}</Notice>}
        {syncing && status.progress && <ProgressRow p={status.progress} />}
        {!syncing && status.media?.active && (
          <div className="flex flex-col gap-1.5" data-sync-media="active">
            <span className="text-sm">{t("sync.ready.mediaActive")}</span>
            {status.media.progress && <ProgressRow p={status.media.progress} label={t("sync.progress.mediaLabel")} media />}
          </div>
        )}
        {!syncing && !status.media?.active && status.media?.error && (
          <p className="text-sm text-muted-foreground" data-sync-media="error">
            {t("sync.ready.mediaError", { error: localizedStoreSafeMessage(status.media.error) })}
          </p>
        )}
      </Block>


      {plan}

      {status.mode && (
        <Block>
          <SyncRow
            minWidth="15rem"
            title={
              <span className="inline-flex items-start gap-2" data-sync-mode={status.mode}>
                {endToEnd ? (
                  <ShieldCheck className="mt-[3px] size-4 shrink-0 text-success" />
                ) : (
                  <Lock className="mt-[3px] size-4 shrink-0 text-muted-foreground" />
                )}
                <span>{endToEnd ? t("sync.ready.encryptionEndToEnd") : t("sync.ready.encryptionServerKey")}</span>
              </span>
            }
            description={endToEnd ? t("sync.ready.encryptionEndToEndHint") : t("sync.ready.encryptionServerKeyHint")}
            aside={
              !protecting && !changingPassword ? (
                <div className="flex flex-wrap items-center gap-2">
                  {endToEnd && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="phone:h-10 h-8"
                      disabled={!!busy || status.busy}
                      onClick={() => {
                        setChangingPassword(true);
                        setError(null);
                      }}
                      data-change-sync-password
                    >
                      {t("sync.ready.changePassword")}
                    </Button>
                  )}
                  {cloud && (status.mode === "server" || status.passwordOptional) && (
                    <Button
                      type="button"
                      variant={endToEnd ? "ghost" : "outline"}
                      size="sm"
                      className="phone:h-10 h-8"
                      disabled={!!busy || status.busy}
                      onClick={() => {
                        if (endToEnd) return setConfirmUnprotect(true);
                        setProtecting(true);
                        setError(null);
                      }}
                    >
                      {endToEnd ? t("sync.ready.removePassword") : t("sync.ready.addPassword")}
                    </Button>
                  )}
                </div>
              ) : undefined
            }
          />
          {changingPassword && (
            <form
              className="flex flex-col gap-4 border-t border-[var(--et-hairline)] pt-4"
              data-sync-step="password"
              onSubmit={(e) => {
                e.preventDefault();
                void changePassword();
              }}
            >
              <StepTitle title={t("sync.ready.changePassword")} lead={t("sync.password.changeLead")} />
              <div className="flex flex-col gap-1.5">
                <TextInput
                  label={withRecovery ? t("sync.field.recoveryKey") : t("sync.password.currentLabel")}
                  type={withRecovery ? "text" : "password"}
                  mono={withRecovery}
                  value={currentPassword}
                  onChange={setCurrentPassword}
                  autoComplete={withRecovery ? "off" : "current-password"}
                  placeholder={withRecovery ? t("sync.field.recoveryKeyPlaceholder") : undefined}
                />
                <button
                  type="button"
                  className="self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  onClick={() => {
                    setWithRecovery(!withRecovery);
                    setCurrentPassword("");
                    setError(null);
                  }}
                >
                  {withRecovery ? t("sync.password.useCurrentInstead") : t("sync.unlock.forgotUseRecovery")}
                </button>
              </div>
              <TextInput label={t("sync.password.newLabel")} type="password" value={password} onChange={setPassword} autoComplete="new-password" hint={t("sync.password.minLengthHint")} />
              <TextInput label={t("sync.password.confirmNewLabel")} type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
              {error && <Notice>{localizedStoreSafeMessage(error)}</Notice>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                  {busy === "password" && <Loader2 className="size-4 animate-spin" />}
                  {t("sync.password.changeButton")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="phone:h-10 h-8"
                  disabled={!!busy}
                  onClick={() => {
                    setChangingPassword(false);
                    setCurrentPassword("");
                    setPassword("");
                    setConfirm("");
                    setWithRecovery(false);
                    setError(null);
                  }}
                >
                  {t("sync.action.cancel")}
                </Button>
              </div>
            </form>
          )}
          {protecting && (
            <form
              className="flex flex-col gap-4 border-t border-[var(--et-hairline)] pt-4"
              data-sync-step="protect"
              onSubmit={(e) => {
                e.preventDefault();
                void protect();
              }}
            >
              <StepTitle title={t("sync.ready.addPassword")} lead={t("sync.password.addLead")} />
              <TextInput label={t("sync.field.syncPassword")} type="password" value={password} onChange={setPassword} autoComplete="new-password" hint={t("sync.password.minLengthHint")} />
              <TextInput label={t("sync.field.confirmPassword")} type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
              {error && <Notice>{localizedStoreSafeMessage(error)}</Notice>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                  {busy === "protect" && <Loader2 className="size-4 animate-spin" />}
                  {t("sync.password.addButton")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="phone:h-10 h-8"
                  disabled={!!busy}
                  onClick={() => {
                    setProtecting(false);
                    setPassword("");
                    setConfirm("");
                    setError(null);
                  }}
                >
                  {t("sync.action.cancel")}
                </Button>
              </div>
            </form>
          )}
        </Block>
      )}

      <Block>
        <SyncRow
          minWidth="14rem"
          title={
            status.email ? (
              <span className="[overflow-wrap:anywhere]">{status.email}</span>
            ) : status.kind === "folder" || (status.server && status.server !== DEFAULT_SERVER) ? (
              <span
                className="font-mono text-[13px] font-medium [overflow-wrap:anywhere]"
                title={status.kind === "folder" ? (isNativeApp() ? t("sync.ready.folderNativeTitle") : t("sync.ready.folderTitle")) : undefined}
              >
                {status.kind === "folder" ? status.folder ?? t("sync.ready.notSet") : status.server}
              </span>
            ) : (
              t("sync.ready.account")
            )
          }
          description={
            status.email ? (
              <span className="inline-flex flex-wrap items-center gap-x-1.5">
                <span>{t("sync.ready.account")}</span>
                {(status.kind === "folder" || (status.server && status.server !== DEFAULT_SERVER)) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className="font-mono text-[12px] [overflow-wrap:anywhere]"
                      title={status.kind === "folder" ? (isNativeApp() ? t("sync.ready.folderNativeTitle") : t("sync.ready.folderTitle")) : undefined}
                    >
                      {status.kind === "folder" ? status.folder ?? t("sync.ready.notSet") : status.server}
                    </span>
                  </>
                )}
              </span>
            ) : status.kind === "folder" ? (
              t("sync.ready.folder")
            ) : status.server && status.server !== DEFAULT_SERVER ? (
              t("sync.field.server")
            ) : undefined
          }
          aside={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="phone:h-10 gap-1.5 h-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              disabled={!!busy || status.busy}
              onClick={() => setConfirmOff(true)}
            >
              <LogOut className="size-4" />
              {t("sync.action.signOut")}
            </Button>
          }
        />
      </Block>
        </>
      )}

      <AlertDialog open={confirmUnprotect} onOpenChange={setConfirmUnprotect}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("sync.password.removeDialogTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("sync.password.removeDialogDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("sync.password.keepPassword")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void unprotect()}>
              {t("sync.password.removeConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmOff} onOpenChange={setConfirmOff}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("sync.signOutDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("sync.signOutDialog.description")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("sync.action.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void signOut()}>
              {t("sync.action.signOut")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** What each step is doing, naming what it moves. The media task's steps say "media files". */
const PHRASE_KEYS: Record<"collection" | "media", Partial<Record<SyncProgress["step"], string>>> = {
  collection: {
    snapshot: "sync.progress.collection.snapshot",
    download: "sync.progress.collection.download",
    types: "sync.progress.collection.types",
    upload: "sync.progress.collection.upload",
    apply: "sync.progress.collection.apply",
  },
  media: {
    check: "sync.progress.media.check",
    download: "sync.progress.media.download",
    upload: "sync.progress.media.upload",
  },
};

function ProgressRow({ p, label, media = false }: { p: SyncProgress; label?: string; media?: boolean }) {
  const { t } = useI18n();
  const phraseKey = PHRASE_KEYS[media ? "media" : "collection"][p.step] ?? PHRASE_KEYS.collection[p.step];
  const phrase = phraseKey ? t(phraseKey) : p.step;
  const transfer = p.step === "snapshot" || p.step === "download" || p.step === "types" || p.step === "upload";
  // The download total is the server's estimate, so it never claims 100% before the step ends.
  const pct = p.total ? Math.min(p.step === "download" ? 99 : 100, Math.floor((p.done / p.total) * 100)) : null;
  const detail = p.step === "check"
    ? t("sync.progress.filesCount", { count: p.total ?? 0, done: fmtNumber(p.done), total: fmtNumber(p.total ?? 0) })
    : transfer
      ? p.total
        ? t(p.step === "download" ? "sync.progress.bytesOfAbout" : "sync.progress.bytesOf", { done: bytes(p.done), total: bytes(p.total) })
        : bytes(p.done)
      : "";
  const rate = transfer && p.rate > 0 ? t(p.step === "upload" ? "sync.progress.rateUpload" : "sync.progress.rateDownload", { speed: bytes(p.rate) }) : "";
  return (
    <div className="flex flex-col gap-1.5" data-sync-progress={p.step}>
      <div className="h-1.5 w-full max-w-72 phone:max-w-none overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label ?? t("sync.progress.defaultLabel")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
        <div className={cn("h-full rounded-full bg-highlight transition-[width] duration-700", pct === null && "w-1/3 animate-pulse")} style={pct === null ? undefined : { width: `${Math.max(pct, 1.5)}%` }} />
      </div>
      {/* Two lines that never wrap, the second kept even when empty, so the box keeps its height as the numbers change. */}
      <span className="flex min-w-0 gap-1 text-muted-foreground">
        <span className="truncate" title={phrase}>{phrase}</span>
        {pct !== null && <span className="shrink-0 tabular-nums">{fmtFixedPercent(pct / 100, 0)}</span>}
      </span>
      <span className="truncate tabular-nums text-muted-foreground">{[detail, rate].filter(Boolean).join(" · ") || "\u00a0"}</span>
    </div>
  );
}
