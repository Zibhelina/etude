import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { Skeleton } from "@/components/ui/skeleton";
import { isLocal } from "@/lib/transport";
import { SecondStep } from "@/components/settings-account";
import { isNativeApp } from "@/lib/platform";
import { DEFAULT_SERVER, type SyncStatus } from "./flow.ts";
import { ChooseFolder, Notice, StepTitle, TextInput, withInline } from "./controls.tsx";
import type { SyncState } from "./use-sync-state.ts";

export function AccountFlow({
  status, setupLead, acct, setError, busy, reauth, setReauth, server, setServer, folder, setFolder, email,
  setEmail, code, setCode, setCodeSent, second, setSecond, otherEmail, setOtherEmail, advanced, setAdvanced,
  switching, setSwitching, choosing, signin, verify, secondFactor, startWithAccount, start, signOut, stage,
  serverVault, changing, acctSignedIn, waitingForAccountOnEmail, viaAccountSignin, viaSignedInAccount, problem,
  flow,
}: SyncState["account"] & { status: SyncStatus; setupLead: ReactNode }) {
  const { t } = useI18n();
  const destinationFields = (
    <div className="flex flex-col gap-4 text-sm">
      {!folder.trim() && <TextInput label={t("sync.field.server")} value={server} onChange={setServer} placeholder={DEFAULT_SERVER} mono autoComplete="url" hint={t("sync.setup.serverHint")} />}
      {!isLocal() && !isNativeApp() && <TextInput label={t("sync.setup.folderLabel")} value={folder} onChange={setFolder} placeholder="/home/you/Etude" mono autoComplete="off" hint={t("sync.setup.folderHint")} action={<ChooseFolder onPick={setFolder} />} />}
    </div>
  );
  return (
    <>
      {waitingForAccountOnEmail && (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-9 w-56" />
        </div>
      )}

      {viaAccountSignin && status.configured && (problem || status.bound) && (
        <div className="flex flex-col items-start gap-4" data-sync-step="account-signin">
          {problem && <Notice>{problem}</Notice>}
          {status.bound && <Button type="button" variant="outline" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => void signOut()}>
            {t("sync.action.signOut")}
          </Button>}
        </div>
      )}

      {viaSignedInAccount && (
        <div className="flex flex-col gap-4" data-sync-step="account">
          <StepTitle
            title={t("sync.setup.title")}
            lead={withInline(t("sync.setup.signedInAccountLead", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{acct!.me?.email ?? acct!.email}</span>)}
          />
          {problem && <Notice>{problem}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy} onClick={() => void startWithAccount()} data-sync-with-account>
              {busy === "setup" && <Loader2 className="size-4 animate-spin" />}
              {t("sync.setup.turnOnSync")}
            </Button>
            <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => setOtherEmail(true)}>
              {t("sync.setup.useAnotherEmail")}
            </Button>
          </div>
        </div>
      )}

      {flow === "email" && stage !== "code" && !waitingForAccountOnEmail && !viaAccountSignin && !viaSignedInAccount && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          {(!choosing || acctSignedIn) && <StepTitle
            title={!choosing && reauth ? t("sync.reauth.title") : t("sync.setup.title")}
            lead={
              changing
                ? t(reauth === "protect" ? "sync.reauth.addPassword" : reauth === "password" ? "sync.reauth.changePassword" : "sync.reauth.removePassword")
                : !choosing && reauth
                  ? t(serverVault ? "sync.reauth.startSyncing" : "sync.reauth.unlockSync")
                  : !choosing && status.kind === "cloud" && status.server && status.server !== DEFAULT_SERVER
                    ? withInline(t("sync.setup.customServerCodes", { server: "\u0000" }), "\u0000", <span className="font-mono text-[13px] text-foreground/85">{status.server}</span>)
                    : setupLead
            }
          />}
          {(choosing ? !folder.trim() : status.kind === "cloud") && (
            <TextInput label={t("sync.field.email")} type="email" value={email} onChange={setEmail} autoComplete="email" inputMode="email" placeholder={t("sync.field.emailPlaceholder")} />
          )}
          {choosing && (acctSignedIn ? (
            <details className="group text-sm" open={advanced} onToggle={(e) => setAdvanced(e.currentTarget.open)}>
              <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">
                {t("settings.page.otherSync")}
              </summary>
              {destinationFields}
            </details>
          ) : destinationFields)}
          {problem && <Notice>{problem}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
              {(busy === "setup" || busy === "signin") && <Loader2 className="size-4 animate-spin" />}
              {choosing && folder.trim() ? t("sync.setup.useThisFolder") : t("sync.setup.sendCode")}
            </Button>
            {changing ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="phone:h-10 h-8"
                disabled={!!busy}
                onClick={() => {
                  setReauth(false);
                  setError(null);
                }}
              >
                {t("sync.action.cancel")}
              </Button>
            ) : !choosing ? (
              status.bound && <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => void signOut()}>
                {t("sync.action.signOut")}
              </Button>
            ) : otherEmail && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="phone:h-10 h-8"
                disabled={!!busy}
                onClick={() => {
                  if (switching) {
                    setServer(status.server ?? acct?.server ?? DEFAULT_SERVER);
                    setEmail(status.email ?? "");
                  }
                  setSwitching(false);
                  setOtherEmail(false);
                  setAdvanced(false);
                  setFolder("");
                  setError(null);
                }}
              >
                {t("sync.action.cancel")}
              </Button>
            )}
          </div>
        </form>
      )}

      {stage === "code" && second && (
        <div className="flex flex-col gap-4">
          <StepTitle title={t("sync.twoStep.promptTitle")} lead={t("sync.twoStep.promptDescription")} />
          <SecondStep
            methods={second}
            onSubmit={secondFactor}
            onRestart={() => {
              setSecond(null);
              setCodeSent(false);
              setCode("");
              setError(null);
            }}
          />
        </div>
      )}

      {stage === "code" && !second && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <StepTitle
            title={t("sync.account.signin.enterCodeTitle")}
            lead={withInline(t("sync.account.signin.sentDescription", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{email.trim() || status.email}</span>)}
          />
          <TextInput label={t("sync.setup.signInCodeLabel")} value={code} onChange={setCode} autoComplete="one-time-code" inputMode="numeric" placeholder={t("sync.field.sixDigitCodePlaceholder")} mono />
          {problem && <Notice>{problem}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
              {busy === "verify" && <Loader2 className="size-4 animate-spin" />}
              {t("sync.setup.verify")}
            </Button>
            <Button type="button" variant="ghost" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy} onClick={() => void signin()}>
              {t("sync.action.sendAgain")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="phone:h-10 gap-1.5 h-8"
              disabled={!!busy}
              onClick={() => {
                setCodeSent(false);
                setCode("");
                setError(null);
              }}
            >
              {t("sync.action.useAnotherEmail")}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
