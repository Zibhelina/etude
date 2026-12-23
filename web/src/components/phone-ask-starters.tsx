import { useEffect, useState } from "react";
import { Calendar, Lightbulb, ListChecks, Search } from "lucide-react";
import { api } from "@/lib/api";
import { homeApi, type HomeDeckRow } from "@/lib/home";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { AskOrigin } from "./phone-ask-context";
import { PhoneFlashcardsIcon, PhoneNotebookIcon } from "./phone-icons";

export type PhoneAskTool = "model" | "voice" | "attach" | "history";
let pendingTool: PhoneAskTool | undefined;

export function requestPhoneAskTool(tool?: PhoneAskTool) {
  pendingTool = tool;
}

export function takePhoneAskTool() {
  const tool = pendingTool;
  pendingTool = undefined;
  return tool;
}

export function shortModelName(raw: string | null | undefined): string {
  if (!raw) return "Default";
  const tail = raw.split(" · ").at(-1)?.trim() || raw;
  const leaf = tail.split("/").pop() || tail;
  const clean = leaf.replace(/^[\w-]+:/, "").replace(/^Claude /, "");
  return clean.length > 24 ? clean.slice(0, 23) + "…" : clean;
}

function CardPlusIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="M12 9v6m-3-3h6" />
    </svg>
  );
}

export function PhoneAskStarters({ topDeck, origin, onPick }: {
  /** Home already has the deck list. Only the standalone welcome needs to fetch it. */
  topDeck?: HomeDeckRow | null;
  /** The screen Ask was opened from: its deck, note or agenda leads the suggestions. */
  origin?: AskOrigin | null;
  onPick(prompt: string): void;
}) {
  const { t, fmtNumber } = useI18n();
  const sheet = topDeck !== undefined;
  const [firstDeck, setFirstDeck] = useState<HomeDeckRow>();
  const [pinned, setPinned] = useState("");
  useEffect(() => {
    let current = true;
    void api.pinnedNotes().then((notes) => {
      if (current) setPinned(notes.find((note) => note.kind !== "folder")?.title.trim() ?? "");
    }, () => {});
    if (!sheet) {
      void homeApi.summary().then(({ today }) => {
        if (current) setFirstDeck(today.topDecks[0]);
      }, () => {});
    }
    return () => { current = false; };
  }, [sheet]);

  const deck = topDeck ?? firstDeck;
  const agendaHint = t("shell.nav.agenda");
  const decksHint = t("shell.dock.decks");
  const notesHint = t("notes.notebook");
  const about = origin?.title ?? "";
  const contextual =
    origin?.kind === "agenda"
      ? [
          { Icon: Calendar, prompt: t("agent.sidebar.agenda.planWeek"), hint: agendaHint },
          { Icon: ListChecks, prompt: t("agent.sidebar.agenda.deadlines"), hint: agendaHint },
          { Icon: Search, prompt: t("agent.sidebar.agenda.reschedule"), hint: agendaHint },
        ]
      : !about
        ? null
        : origin?.kind === "note"
          ? [
              { Icon: PhoneNotebookIcon, prompt: t("agent.phone.starter.summarizeNote", { note: about }), hint: notesHint },
              { Icon: CardPlusIcon, prompt: t("agent.phone.starter.cardsFromNote", { note: about }), hint: decksHint },
              { Icon: ListChecks, prompt: t("agent.phone.starter.quizNote", { note: about }), hint: notesHint },
            ]
          : [
              { Icon: PhoneFlashcardsIcon, prompt: t("agent.phone.starter.quizDeck", { deck: about }), hint: decksHint },
              origin?.kind === "study"
                ? { Icon: ListChecks, prompt: t("agent.phone.starter.missedDeck", { deck: about }), hint: decksHint }
                : { Icon: CardPlusIcon, prompt: t("agent.phone.starter.gapsDeck", { deck: about }), hint: decksHint },
              { Icon: Lightbulb, prompt: t("agent.phone.starter.explainDeck", { deck: about }), hint: decksHint },
            ];
  const starters = contextual ?? [
    {
      Icon: PhoneFlashcardsIcon,
      prompt: deck ? t("agent.phone.starter.quizDeck", { deck: deck.leaf }) : t("agent.starter.quizWeak"),
      hint: deck ? t("decks.common.countDue", { n: fmtNumber(deck.due) }) : decksHint,
    },
    {
      Icon: PhoneNotebookIcon,
      prompt: pinned ? t("agent.phone.starter.summarizeNote", { note: pinned }) : t("agent.phone.starter.pinnedNote"),
      hint: notesHint,
    },
    { Icon: CardPlusIcon, prompt: t("agent.starter.notesToCards"), hint: notesHint },
    { Icon: Calendar, prompt: t("agent.phone.starter.reviewBlock"), hint: agendaHint },
  ];
  return (
    <>
      {starters.map(({ Icon, prompt, hint }) => (
        <button
          key={prompt}
          type="button"
          onClick={() => onPick(prompt)}
          className={cn(
            "flex w-full items-center gap-[11px] px-1.5 text-left text-[14.5px] font-[500] active:text-foreground",
            sheet ? "min-h-[40px] py-[7px] text-foreground/75" : "min-h-[59px] py-2 text-foreground/78",
          )}
        >
          <Icon className="size-[18px] shrink-0 text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
          <span className="min-w-0 flex-1 leading-snug [overflow-wrap:anywhere]">
            {prompt}
            {!sheet && <small className="mt-0.5 block text-[12.5px] font-[440] text-muted-foreground">{hint}</small>}
          </span>
        </button>
      ))}
    </>
  );
}
