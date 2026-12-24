import { useReadableOn } from "@/components/agent/message-list";
import { PhoneComposeIcon } from "@/components/phone-icons";
import { cn } from "@/lib/utils";

const PULL_RING_R = 19;
export const PULL_RING_C = 2 * Math.PI * PULL_RING_R;

/**
 * Pull-up-to-start-new-chat radial indicator: completely hidden at rest, revealed ONLY while
 * actively overscrolling up past the bottom of the chat via rAF-coalesced DOM transforms (zero layout thrash).
 */
export function PullNewChatCue({
  ready,
  wrapRef,
  ringRef,
}: {
  ready: boolean;
  wrapRef: React.RefObject<HTMLDivElement | null>;
  ringRef: React.RefObject<SVGCircleElement | null>;
}) {
  const iconInk = useReadableOn("--primary");
  return (
    <div
      ref={wrapRef}
      aria-hidden={!ready}
      data-pull-new-chat
      className="pointer-events-none absolute inset-x-0 bottom-full z-10 mb-3 flex flex-col items-center justify-center gap-2 select-none"
      style={{
        opacity: 0,
        transform: "translate3d(0, 22px, 0) scale(0.76)",
        transition: "transform 240ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms ease",
      }}
    >
      <span
        className={cn(
          "relative grid size-[46px] place-items-center rounded-full transition-[background-color,transform,box-shadow] duration-180 ease-[cubic-bezier(0.32,0.72,0,1)]",
          ready
            ? "scale-108 bg-primary shadow-[0_0_24px_color-mix(in_oklab,var(--primary)_45%,transparent)]"
            : "bg-background/85",
        )}
        style={ready && iconInk ? { color: iconInk } : undefined}
      >
        {ready ? (
          <PhoneComposeIcon className="size-[21px]" />
        ) : (
          <svg viewBox="0 0 46 46" className="size-[46px] -rotate-90" aria-hidden="true">
            <circle cx="23" cy="23" r={PULL_RING_R} fill="none" stroke="currentColor" className="text-foreground/18" strokeWidth="2.8" />
            <circle
              ref={ringRef}
              cx="23"
              cy="23"
              r={PULL_RING_R}
              fill="none"
              stroke="var(--primary)"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeDasharray={`${PULL_RING_C} ${PULL_RING_C}`}
              strokeDashoffset={PULL_RING_C}
            />
          </svg>
        )}
      </span>
      <span className={cn("text-[13.5px] font-medium transition-colors", ready ? "text-foreground" : "text-muted-foreground")}>
        {ready ? "Release for new chat" : "New chat"}
      </span>
    </div>
  );
}
