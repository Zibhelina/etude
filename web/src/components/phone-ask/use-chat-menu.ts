import { Loader2, Mic, Network, Pencil, Settings2, SlidersHorizontal, Trash2, Volume2 } from "lucide-react";
import { openAiSettings } from "@/components/agent/helpers";
import type { SheetAction } from "@/components/phone-shell";
import { shortModelName } from "../phone-ask-starters";
import { PhoneComposeIcon } from "@/components/phone-icons";
import { navigate } from "@/lib/router";
import { DEVICE_TTS_ID } from "@/lib/voice-dictation";
import type { AgentChat } from "@/components/phone-ask/agent-chat";
import type { Dispatch, SetStateAction } from "react";
import type { Conversation, Message } from "@/lib/agent";

interface ChatMenuInput {
  chat: AgentChat;
  conv: (Conversation & { messages: Message[]; }) | null;
  removeConv: (id: string) => Promise<boolean>;
  newChat: () => void;
  setControlsOpen: Dispatch<SetStateAction<boolean>>;
  setBgTasksOpen: Dispatch<SetStateAction<boolean>>;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  setRenameDraft: Dispatch<SetStateAction<string>>;
  sttModel: string | null;
  ttsModel: string | null;
  ttsVoice: string | null;
  openTtsSheet: (playAfter?: (model: string, voice: string | null, confirmed?: boolean) => void) => void;
  setVoiceSheetOpen: Dispatch<SetStateAction<boolean>>;
  setVoiceStartPrompt: Dispatch<SetStateAction<boolean>>;
  activeEffortLabel: string | null;
  activeModelLabel: string;
}

export function useChatMenu({ chat, conv, removeConv, newChat, setControlsOpen, setBgTasksOpen, setRenaming, setRenameDraft, sttModel, ttsModel, ttsVoice, openTtsSheet, setVoiceSheetOpen, setVoiceStartPrompt, activeEffortLabel, activeModelLabel }: ChatMenuInput) {
  const chatMenuGroups: SheetAction[][] = [
    [
      { label: "New chat", icon: PhoneComposeIcon, onClick: newChat },
      {
        label: "Model, agent & effort",
        icon: SlidersHorizontal,
        hint: activeEffortLabel ? `${activeModelLabel} · ${activeEffortLabel}` : activeModelLabel,
        onClick: () => setControlsOpen(true),
      },
      {
        label: "Voice dictation",
        icon: Mic,
        hint: sttModel ? shortModelName(sttModel) : "Set up",
        onClick: () => {
          setVoiceStartPrompt(false);
          setVoiceSheetOpen(true);
        },
      },
      {
        label: "Read aloud voice",
        icon: Volume2,
        hint: !ttsModel
          ? "Set up"
          : ttsModel === DEVICE_TTS_ID
            ? "Device voice"
            : ttsVoice
              ? `${shortModelName(ttsModel)} · ${ttsVoice}`
              : shortModelName(ttsModel),
        onClick: () => openTtsSheet(),
      },
      ...(chat.bgTasks.length > 0
        ? [
            {
              label: "Running in background",
              icon: Loader2,
              hint: `${chat.bgTasks.length} active`,
              onClick: () => setBgTasksOpen(true),
            },
          ]
        : []),
      {
        label: "Agent clusters graph",
        icon: Network,
        onClick: () => navigate("/agents/graph", { top: true }),
      },
      ...(conv
        ? [
            {
              label: "Rename chat",
              icon: Pencil,
              onClick: () => {
                setRenameDraft(conv.title || "");
                setRenaming(true);
              },
            },
          ]
        : []),
      { label: "AI settings", icon: Settings2, onClick: openAiSettings },
    ],
    ...(conv
      ? [
          [
            {
              label: "Delete chat",
              icon: Trash2,
              tone: "danger" as const,
              onClick: () => void removeConv(conv.id),
            },
          ],
        ]
      : []),
  ];
  return { chatMenuGroups };
}
