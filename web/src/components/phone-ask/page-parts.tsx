import { ChevronDown, History, Loader2, MoreHorizontal, RotateCw } from "lucide-react";
import { t } from "@/lib/i18n";
import { AgentAvatar, displayProfileName } from "@/components/agent-avatar";
import { PhoneGlassButton, PhoneMenuButton } from "@/components/phone-shell";
import { PhoneComposeIcon } from "@/components/phone-icons";
import { haptic } from "@/lib/haptics";
import { serverless } from "@/lib/native";
import { cn } from "@/lib/utils";
import { openRemoteHostSettings } from "./model";
import type { Dispatch, SetStateAction } from "react";
import type { ProfileView, ProfilesState } from "@/lib/agent-profiles";
import type { RemoteAgentState } from "@/lib/remote-agent";
import type { AgentChat } from "./agent-chat";

interface AskTopBarProps {
  chat: AgentChat;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>;
  newChat: () => void;
  setControlsOpen: Dispatch<SetStateAction<boolean>>;
  setMenuOpen: Dispatch<SetStateAction<boolean>>;
  setBgTasksOpen: Dispatch<SetStateAction<boolean>>;
  activeModelLabel: string;
}

export function AskTopBar({ chat, setHistoryOpen, newChat, setControlsOpen, setMenuOpen, setBgTasksOpen, activeModelLabel }: AskTopBarProps) {
  return (
    <div className="m-top-scrim pointer-events-none absolute inset-x-0 top-0 z-20 px-4 pt-[calc(0.85rem+env(safe-area-inset-top))] pb-2">
      <div className="m-ask-bar pointer-events-auto">
        <div className="m-ask-bar-side">
          <PhoneMenuButton />
          <PhoneGlassButton label={t("shell.phone.chatHistoryAria")} data-phone-ask-history onClick={() => setHistoryOpen(true)}>
            <History strokeWidth={1.85} />
          </PhoneGlassButton>
        </div>

        <button
          type="button"
          data-phone-ask-agent
          aria-haspopup="dialog"
          aria-label={t("agent.phone.header.modelAria", { model: activeModelLabel })}
          onClick={() => {
            haptic("light");
            setControlsOpen(true);
          }}
          className="m-ask-nav-agent min-w-0 max-w-full justify-self-center"
        >
          <span className="truncate">{activeModelLabel}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>

        <div className="m-ask-bar-side is-end">
          <PhoneGlassButton label="Chat options" data-phone-ask-more onClick={() => setMenuOpen(true)}>
            <MoreHorizontal />
          </PhoneGlassButton>
          <PhoneGlassButton label={t("agent.newChat")} data-phone-ask-new onClick={newChat}>
            <PhoneComposeIcon />
          </PhoneGlassButton>
        </div>
      </div>
      {chat.bgTasks.length > 0 && (
        <div className="pointer-events-none -mr-4 flex justify-end pt-1.5">
          <button
            type="button"
            data-phone-bg-pill
            aria-label={`${chat.bgTasks.length} running in background`}
            onClick={() => {
              haptic("light");
              setBgTasksOpen(true);
            }}
            className="pointer-events-auto m-glass-pill m-glass-pop-in inline-flex h-[32px] items-center gap-1.5 rounded-l-[var(--et-r-sm)] rounded-r-none border-r-0 pl-3 pr-2.5 text-[12.5px] font-semibold tabular-nums text-foreground transition-transform duration-200 ease-[var(--m-liquid-jelly)] active:scale-95"
          >
            <Loader2 className="size-3.5 animate-spin text-primary" strokeWidth={2.3} />
            <span>{chat.bgTasks.length}</span>
          </button>
        </div>
      )}
    </div>
  );
}

interface AskEmptyStateProps {
  profile: ProfileView;
  profiles: ProfilesState;
  pickProfile: (id: string) => void;
  remote: RemoteAgentState;
  retryingHost: boolean;
  sendInk: string | undefined;
  retryRemoteHost: () => void;
  profileName: string;
}

export function AskEmptyState({ profile, profiles, pickProfile, remote, retryingHost, sendInk, retryRemoteHost, profileName }: AskEmptyStateProps) {
  return (
    <div className="m-reveal my-auto flex flex-col items-center px-4 pb-8 text-center" data-agent-empty>
      <AgentAvatar profile={profile} size={56} className="mb-3 opacity-70" />
      <h1 className="text-[22px] leading-tight font-medium tracking-[-0.02em] text-foreground">
        {profileName}
      </h1>
      <p className="mt-2 max-w-[18rem] text-[15px] leading-relaxed text-muted-foreground">
        {remote.url && (remote.status === "checking" || retryingHost)
          ? "Connecting to host…"
          : remote.url && remote.status === "offline"
            ? remote.error || "Remote host offline."
            : profile.note || "Runs on the computer where it's set up."}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
        {remote.url && remote.status === "offline" && remote.unauthorized && !retryingHost ? (
          <button
            type="button"
            onClick={() => {
              haptic("light");
              openRemoteHostSettings();
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-[var(--et-r-control)] border border-primary/35 bg-primary/14 px-5 text-[14.5px] font-semibold text-primary active:scale-95"
          >
            {t("agent.phone.state.openSettings")}
          </button>
        ) : remote.url && (remote.status === "offline" || remote.status === "checking") ? (
          <button
            type="button"
            disabled={retryingHost || remote.status === "checking"}
            onClick={retryRemoteHost}
            className="inline-flex h-10 items-center gap-1.5 rounded-[var(--et-r-control)] border border-border bg-foreground/[0.06] px-5 text-[14.5px] font-semibold text-foreground active:scale-95 disabled:opacity-60"
          >
            <RotateCw className={cn("size-4", (retryingHost || remote.status === "checking") && "animate-spin")} />
            {retryingHost || remote.status === "checking" ? "Connecting…" : "Retry host"}
          </button>
        ) : !remote.url && serverless() ? (
          <button
            type="button"
            onClick={() => {
              haptic("light");
              openRemoteHostSettings();
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-[var(--et-r-control)] border border-primary/35 bg-primary/14 px-5 text-[14.5px] font-semibold text-primary active:scale-95"
          >
            Connect host
          </button>
        ) : null}
        {(() => {
          const fallbackProfile = profiles.profiles.find((p) => p.available);
          return fallbackProfile ? (
            <button
              type="button"
              onClick={() => {
                haptic("medium");
                pickProfile(fallbackProfile.id);
              }}
              style={sendInk ? { color: sendInk } : undefined}
              className="h-10 rounded-[var(--et-r-control)] bg-primary px-5 text-[14.5px] font-semibold active:scale-95"
            >
              Talk to {displayProfileName(fallbackProfile)}
            </button>
          ) : null;
        })()}
      </div>
    </div>
  );
}

interface RenameChatDialogProps {
  rename: (title: string) => Promise<void>;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  renameDraft: string;
  setRenameDraft: Dispatch<SetStateAction<string>>;
  sendInk: string | undefined;
}

export function RenameChatDialog({ rename, setRenaming, renameDraft, setRenameDraft, sendInk }: RenameChatDialogProps) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center px-6" role="dialog" aria-modal="true" aria-label="Rename chat">
      <div className="m-scrim-in score-scrim absolute inset-0" onClick={() => setRenaming(false)} />
      <div className="m-glass-pill m-glass-pop-in relative z-10 w-full max-w-sm rounded-[var(--et-r-lg)] p-5">
        <h2 className="text-[17px] font-semibold">Rename chat</h2>
        <input
          autoFocus
          value={renameDraft}
          onChange={(e) => setRenameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              haptic("success");
              rename(renameDraft);
              setRenaming(false);
            } else if (e.key === "Escape") {
              setRenaming(false);
            }
          }}
          placeholder="Chat title"
          className="mt-3 h-11 w-full rounded-[var(--et-r-control)] border border-border bg-background/80 px-3.5 text-[16px] outline-none"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setRenaming(false)}
            className="h-9 rounded-[var(--et-r-control)] px-4 text-[14px] font-medium text-muted-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              haptic("success");
              rename(renameDraft);
              setRenaming(false);
            }}
            style={sendInk ? { color: sendInk } : undefined}
            className="h-9 rounded-[var(--et-r-md)] bg-primary text-primary-foreground px-5 text-[14px] font-semibold"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
