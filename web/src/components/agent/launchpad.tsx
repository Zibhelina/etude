// Unconfigured / retryable launchpad for the Etudex stage and desktop Ask side panel.
import { lazy, Suspense, useState } from "react";
import { toast } from "sonner";
import { AgentSwitcher } from "@/components/agent-avatar";
import { AiQuickConnect } from "@/components/ai-quick-connect";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { announceDataChange } from "@/lib/agent-events";
import { api, type TypeSummary } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { useAgentChat } from "./use-agent-chat";

const LazyNewItemDialog = lazy(() => import("@/components/item-editor").then((m) => ({ default: m.NewItemDialog })));

/** Keep history and the unsent chat draft in place. Opening the manual editor never creates a chat. */
export function AgentLaunchpad({ chat, onSetup }: { chat: ReturnType<typeof useAgentChat>; onSetup(): void }) {
  const { t } = useI18n();
  const { readiness, empty, profiles, profile, pickProfile } = chat;
  const [loading, setLoading] = useState(false);
  const [editor, setEditor] = useState<{ decks: string[]; types: TypeSummary[] } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const makeCard = async () => {
    setLoading(true);
    try {
      const [decks, types] = await Promise.all([api.decks(), api.types()]);
      setEditor({ decks: decks.filter((d) => !d.archived).map((d) => d.name), types });
      setEditorOpen(true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const { status } = readiness;
  const retryable = status === "error" || status === "unavailable";
  const quickSetupStage = empty && (status === "off" || status === "unconfigured");
  const button = "h-auto min-h-11 max-w-full rounded-[var(--et-r-control)] px-4 py-2 whitespace-normal";
  return (
    <>
      {status !== "ready" && (
        <div
          data-agent-readiness={status}
          className={cn(
            "mx-auto flex w-full shrink-0 flex-col items-center text-center",
            quickSetupStage ? "my-auto max-w-[680px] gap-4 py-6" : empty ? "my-auto max-w-sm gap-4 py-6" : "mt-6 max-w-[608px] gap-2 border-t pt-4",
          )}
        >
          {status === "loading" ? (
            <span role="status" className="text-sm text-muted-foreground">{t("decks.common.loading")}</span>
          ) : quickSetupStage ? (
            <>
              <AiQuickConnect
                variant="stage"
                profile={profile}
                onConnected={() => {
                  pickProfile(profile.id);
                  readiness.retry();
                }}
                onOpenSettings={onSetup}
                onMakeCard={makeCard}
                makeCardLoading={loading}
              />
              {status !== "off" && profiles.profiles.length > 1 && <AgentSwitcher current={profile} onPick={pickProfile} className="min-h-11" />}
            </>
          ) : (
            <>
              {empty && <Logo className="size-11" />}
              <p role="status" className={cn("text-pretty", empty ? "text-base leading-6" : "text-sm text-muted-foreground")}>{t("wave1.optionalAi")}</p>
              <div className="flex w-full flex-wrap items-center justify-center gap-2">
                {retryable && <Button className={button} onClick={readiness.retry}>{t(status === "error" ? "settings.spelling.retry" : "wave1.reconnect")}</Button>}
                <Button variant={retryable ? "ghost" : "default"} className={button} onClick={onSetup}>{t("wave1.setupAi")}</Button>
                <Button variant="outline" className={button} disabled={loading} onClick={makeCard}>{t("wave1.makeCard")}</Button>
              </div>
              {status !== "off" && profiles.profiles.length > 1 && <AgentSwitcher current={profile} onPick={pickProfile} className="min-h-11" />}
            </>
          )}
        </div>
      )}
      {editor && (
        <Suspense fallback={null}>
          <LazyNewItemDialog open={editorOpen} {...editor} onOpenChange={setEditorOpen} onCreated={announceDataChange} />
        </Suspense>
      )}
    </>
  );
}
