import { useCallback, useEffect } from "react";
import { toast } from "sonner";
import { aiProviderId } from "@/components/settings-model";
import { clearAskOrigin } from "@/components/phone-ask-context";
import { haptic } from "@/lib/haptics";
import { PHONE_ASK_EVENT, takePendingPhoneChat } from "@/lib/phone-nav";
import { probeRemoteAgent, REMOTE_AGENT_EVENT, remoteAgentNow } from "@/lib/remote-agent";
import { profilesApi } from "@/lib/agent-profiles";
import type { Dispatch, SetStateAction } from "react";
import type { ProfileView } from "@/lib/agent-profiles";
import type { RemoteAgentState } from "@/lib/remote-agent";

interface RemoteHostRetryInput {
  onProfile: ((id: string | null) => void) | undefined;
  profile: ProfileView;
  openConv: (id: string | null) => Promise<void>;
  remote: RemoteAgentState;
  confirmAi: (providers: (string | null | undefined)[], action: () => void, ask?: boolean) => void;
  retryingHost: boolean;
  setRetryingHost: Dispatch<SetStateAction<boolean>>;
}

export function useRemoteHostRetry({ onProfile, profile, openConv, remote, confirmAi, retryingHost, setRetryingHost }: RemoteHostRetryInput) {
  useEffect(() => {
    onProfile?.(profile.id);
  }, [profile.id, onProfile]);

  // Keep profiles in sync when remote agent host state changes.
  useEffect(() => {
    const onRemote = () => {
      if (remoteAgentNow().status === "checking") return;
      void profilesApi.load().catch(() => {});
    };
    window.addEventListener(REMOTE_AGENT_EVENT, onRemote);
    return () => window.removeEventListener(REMOTE_AGENT_EVENT, onRemote);
  }, []);

  const doRetryRemoteHost = useCallback(async () => {
    if (retryingHost) return;
    haptic("light");
    setRetryingHost(true);
    try {
      const res = await probeRemoteAgent();
      if (res.ok) {
        if (res.profilesData) profilesApi.apply(res.profilesData);
        await profilesApi.load().catch(() => {});
        haptic("success");
      } else {
        haptic("error");
        toast.error("Remote host offline", { description: res.error });
      }
    } finally {
      setRetryingHost(false);
    }
  }, [retryingHost]);

  const retryRemoteHost = useCallback(() => {
    if (retryingHost) return;
    const provider = remote.url ? aiProviderId({ kind: "openai-chat", url: remote.url }) : null;
    confirmAi([provider], () => void doRetryRemoteHost());
  }, [retryingHost, remote.url, confirmAi, doRetryRemoteHost]);

  // Honor conversation switches from the drawer (existing chat or "+ New").
  useEffect(() => {
    const initial = takePendingPhoneChat();
    if (initial) {
      clearAskOrigin();
      void openConv(initial.conv);
    }
    const h = (e: Event) => {
      takePendingPhoneChat();
      const detail = (e as CustomEvent<{ conv: string | null; fresh?: boolean }>).detail;
      if (detail) {
        clearAskOrigin();
        void openConv(detail.conv);
      }
    };
    window.addEventListener(PHONE_ASK_EVENT, h);
    return () => window.removeEventListener(PHONE_ASK_EVENT, h);
  }, [openConv]);
  return { retryRemoteHost };
}
