// Minimi's mini chat (Fun mode, desktop and iPad): no panel, just speech balloons floating beside him wherever he
// sits. His replies sit on the left, yours on the right, no tails (compact style). It is
// Ask Etude, the same conversation as the side panel; ⤢ moves it there.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Maximize2, SquarePen, X } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RichContext } from "@/components/agent-rich";
import { Composer } from "./agent/composer";
import { useAgentChat } from "./agent/use-agent-chat";
import { askName, openAiSettings } from "./agent/helpers";
import { LiveView, MessageView, YouContext } from "./agent/message-list";
import { useFunMode } from "@/lib/fun";
import { MINIMI_PROFILE_ID } from "@/lib/agent-profiles";
import { cn } from "@/lib/utils";
import type { PresenceProps } from "@/lib/motion-presence";
import { useI18n } from "@/lib/i18n";
import { agentProfileNote } from "@/lib/agent-profile-note";

const GAP = 18;
const EDGE = 8;
/** Room above the balloons for the round buttons. */
const CTRL = 40;

const CHIP_KEYS: { key: string; file?: boolean }[] = [
  { key: "agent.minimiChat.chip.reviewToday" },
  { key: "agent.empty.idea.makeDeckFromFile", file: true },
  { key: "agent.minimiChat.chip.hardestCard" },
];

/** Puts the card beside Minimi (on whichever side has room) and keeps it there while he moves or it grows. */
function usePlaceBesideMinimi(card: React.RefObject<HTMLDivElement | null>) {
  const [place, setPlace] = useState<{ left: number; top: number; flip: boolean } | null>(null);
  useLayoutEffect(() => {
    const run = () => {
      const c = card.current;
      const m = document.querySelector<HTMLElement>("[data-minimi]");
      if (!c) return;
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      const cw = c.offsetWidth;
      const ch = c.offsetHeight;
      if (!m) return setPlace({ left: vw - cw - 24, top: vh - ch - 24, flip: true });
      const r = m.getBoundingClientRect();
      const flip = r.left + r.width / 2 > vw / 2;
      const left = Math.max(EDGE, Math.min(vw - cw - EDGE, flip ? r.left - cw - GAP : r.right + GAP));
      const top = Math.max(CTRL, Math.min(vh - ch - EDGE, r.bottom - ch - 6));
      setPlace((p) => (p && p.left === left && p.top === top && p.flip === flip ? p : { left, top, flip }));
    };
    run();
    const ro = new ResizeObserver(run);
    if (card.current) ro.observe(card.current);
    ro.observe(document.documentElement);
    const m = document.querySelector("[data-minimi]");
    const mo = new MutationObserver(run);
    if (m) mo.observe(m, { attributes: true, attributeFilter: ["style", "class"] });
    window.addEventListener("resize", run);
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", run);
    };
  }, [card]);
  return place;
}

function IconButton({ label, tip, onClick, disabled, children }: { label: string; tip?: React.ReactNode; onClick(): void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="et-glass-pill flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-ring hover:text-foreground focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-[14px]">
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{tip ?? label}</TooltipContent>
    </Tooltip>
  );
}

export function MinimiChat({ onClose, onExpand, onChanged, onProfile, presenceProps }: { onClose(): void; onExpand(): void; onChanged(final: boolean): void; onProfile?(id: string | null): void; presenceProps?: PresenceProps }) {
  const { t } = useI18n();
  const chat = useAgentChat({ onClose, onChanged, takeAsk: false, active: presenceProps?.["data-closing"] === undefined });
  // The corner shows whoever this chat is with, while it's open (App.tsx).
  useEffect(() => onProfile?.(chat.profile.id), [chat.profile.id]);
  const { conv, profile, live, busy, scroller, fileInput, stick, openConv, addFiles, answer, answerQuestion, undo, edit, removeConv, notConfigured, messages, empty, suggest } = chat;
  const richSend = notConfigured || busy || !chat.ready ? undefined : suggest;
  const richHost = useMemo(() => ({ conv: conv?.id ?? "", send: richSend }), [conv?.id, richSend]);
  const fun = useFunMode();
  const minimi = profile.id === MINIMI_PROFILE_ID;
  const card = useRef<HTMLDivElement>(null);
  const place = usePlaceBesideMinimi(card);
  const [scrolled, setScrolled] = useState(false);

  return (
    <div
      ref={card}
      role="dialog"
      aria-label={t("agent.askName", { name: askName(profile, fun) })}
      data-minimi-chat
      className={cn("mchat fixed z-40 flex w-[360px] max-w-[calc(100vw-16px)] flex-col text-foreground", place ? "visible" : "invisible", place && (place.flip ? "is-flip" : "is-right"))}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, maxHeight: `min(520px, calc(100dvh - ${CTRL + EDGE}px))` }}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        addFiles([...e.dataTransfer.files]);
      }}
      {...presenceProps}
    >
      {chat.consentDialog}
      {/* backdrop-filter set inline: the CSS minifier keeps only the -webkit- copy, which Chrome ignores. */}
      <div className="mchat-veil" aria-hidden style={{ backdropFilter: "blur(16px) saturate(0.8)" }} />
      <div className="mchat-ctl absolute -top-9 right-0 flex gap-0.5">
        {!empty && (
          <IconButton label={t("agent.newChat")} disabled={busy || !conv} onClick={() => openConv(null)}>
            <SquarePen />
          </IconButton>
        )}
        <IconButton label={t("agent.minimiChat.openInSidePanel")} onClick={onExpand}>
          <Maximize2 />
        </IconButton>
        <IconButton label={t("agent.close")} tip={<>{t("agent.close")} <span className="opacity-60">Esc</span></>} onClick={onClose}>
          <X />
        </IconButton>
      </div>

      <YouContext.Provider value>
        <div
          ref={scroller}
          className={cn("mchat-log flex min-h-0 flex-1 flex-col overflow-y-auto", scrolled && "is-scrolled")}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            setScrolled(el.scrollTop > 2);
          }}
        >
          {notConfigured ? (
            <div className="flex flex-col items-start gap-2.5">
              <div className="text-[14.5px] leading-[1.42]">
                {t("agent.minimiChat.noBrain")}
              </div>
              <button type="button" onClick={openAiSettings} className="mchat-chip self-end">
                {t("agent.settingsAi")}
              </button>
            </div>
          ) : empty ? (
            // Only Minimi greets and offers suggestions; another agent's mini chat starts as just the box.
            !profile.available ? (
              <div className="self-start text-[14.5px] leading-[1.42]">{t("agent.profileUnavailable", { note: agentProfileNote(profile.note, t) })}</div>
            ) : minimi ? (
              <div className="self-start text-[14.5px] leading-[1.42]">{t("agent.minimiChat.greeting")}</div>
            ) : null
          ) : (
            <RichContext.Provider value={richHost}>
            <div className="flex flex-col gap-2.5">
              {messages.map((m, i) => (
                <MessageView key={m.id} m={m} conv={conv!.id} last={i === messages.length - 1 && !live} onUndo={undo} onEdit={busy ? undefined : edit} />
              ))}
              {live && (
                <>
                  {live.user && <MessageView m={live.user} conv={conv?.id ?? ""} />}
                  <LiveView live={live} onAnswer={answer} onAnswerQuestion={answerQuestion} />
                </>
              )}
            </div>
            </RichContext.Provider>
          )}
        </div>
      </YouContext.Provider>

      {empty && !notConfigured && minimi && (
        <div className="flex shrink-0 flex-wrap justify-end gap-1.5 pt-2.5">
          {CHIP_KEYS.map((c) => {
            const label = t(c.key);
            return (
              <button key={c.key} type="button" className="mchat-chip" onClick={() => (c.file ? fileInput.current?.click() : suggest(label))}>
                {label}
              </button>
            );
          })}
        </div>
      )}

      <div className="shrink-0 pt-4">
        <Composer chat={chat} phone={false} below onDelete={conv ? () => void removeConv(conv.id) : undefined} />
      </div>
    </div>
  );
}
