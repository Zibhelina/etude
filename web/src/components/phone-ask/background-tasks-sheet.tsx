import { Network } from "lucide-react";
import { BackgroundTasksBar } from "@/components/agent/message-list";
import type { AgentChat } from "@/components/phone-ask/agent-chat";
import { navigate } from "@/lib/router";
import type { CSSProperties, Dispatch, RefObject, SetStateAction } from "react";

interface BackgroundTasksSheetProps {
  chat: AgentChat;
  setBgTasksOpen: Dispatch<SetStateAction<boolean>>;
  bgSheet: { ref: RefObject<HTMLDivElement | null>; expanded: boolean; dragging: boolean; style: CSSProperties; handlers: { onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void; onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void; onPointerUp: () => void; onPointerCancel: () => void; }; };
}

export function BackgroundTasksSheet({ chat, setBgTasksOpen, bgSheet }: BackgroundTasksSheetProps) {
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Running in background">
      <div className="m-scrim-in score-scrim absolute inset-0" onClick={() => setBgTasksOpen(false)} />
      <div
        ref={bgSheet.ref}
        style={bgSheet.style}
        {...bgSheet.handlers}
        className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 flex max-h-[75dvh] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
      >
        <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-3 active:cursor-grabbing">
          <span className="h-1 w-10 rounded-full bg-foreground/22" />
        </div>
        <div data-grab className="flex shrink-0 touch-none items-center justify-between px-2 pb-3">
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.02em]">Running in background</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {chat.bgTasks.length === 0
                ? "No background tasks running."
                : `${chat.bgTasks.length} active ${chat.bgTasks.length === 1 ? "process" : "processes"}`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setBgTasksOpen(false);
                navigate("/agents/graph", { top: true });
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--et-r-control)] bg-primary px-3.5 text-[14px] font-semibold text-primary-foreground active:scale-95"
            >
              <Network className="size-4" strokeWidth={1.9} />
              <span>Graph</span>
            </button>
            <button
              type="button"
              onClick={() => setBgTasksOpen(false)}
              className="h-9 rounded-[var(--et-r-control)] bg-foreground/10 px-4 text-[14px] font-semibold text-foreground active:scale-95"
            >
              Done
            </button>
          </div>
        </div>
        {chat.bgTasks.length > 0 && (
          <div className="max-h-[55dvh] overflow-y-auto px-1">
            <BackgroundTasksBar tasks={chat.bgTasks} />
          </div>
        )}
      </div>
    </div>
  );
}
