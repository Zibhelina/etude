import { memo } from "react";
import { MessageView } from "@/components/agent/message-list";
import { PhoneAskRetry } from "@/components/phone-ask-states";
import type { AssistantContent, Message, ModelGroup } from "@/lib/agent";
import { messagePlainText } from "./model";
import { ReplyActions } from "./reply-actions";

/** Memoized message stream so typing, focusing the composer, or keyboard viewport changes stay 120Hz. */
export const PhoneMessageLog = memo(function PhoneMessageLog({
  messages,
  convId,
  hasLive,
  groups,
  onUndo,
  onRegenerate,
  ttsModel,
  ttsVoice,
  onConfigureTts,
  onConfirmAi,
}: {
  messages: Message[];
  convId: string;
  hasLive: boolean;
  groups?: ModelGroup[];
  onUndo(m: Message): void;
  /** Asks the last question again; undefined while that can't be done. */
  onRegenerate?(): void;
  ttsModel: string | null;
  ttsVoice: string | null;
  onConfigureTts(playAfter?: (model: string, voice: string | null, confirmed?: boolean) => void): void;
  onConfirmAi(providers: (string | null | undefined)[], action: () => void, ask?: boolean): void;
}) {
  return (
    <>
      {messages.map((m, i) => {
        const last = i === messages.length - 1 && !hasLive;
        const c = m.role === "assistant" ? (m.content as AssistantContent) : null;
        const failed = !!c && (!!c.error || !!c.cut || (!!c.stopped && !messagePlainText(m)));
        // A reply that changed the collection is undone first, so asking again can't do the work twice.
        const again = last && !(c?.changed && !m.undone) ? onRegenerate : undefined;
        return (
        <div key={m.id} className="flex flex-col">
          <MessageView
            m={m}
            conv={convId}
            last={last}
            groups={groups}
            onUndo={() => onUndo(m)}
            hideReplyActions
          />
          {m.role === "assistant" && (
            <ReplyActions
              m={m}
              onUndo={m.canUndo ? () => onUndo(m) : undefined}
              onRegenerate={failed ? undefined : again}
              ttsModel={ttsModel}
              ttsVoice={ttsVoice}
              onConfigureTts={onConfigureTts}
              onConfirmAi={onConfirmAi}
            />
          )}
          {failed && again && <PhoneAskRetry onRetry={again} />}
        </div>
        );
      })}
    </>
  );
});
