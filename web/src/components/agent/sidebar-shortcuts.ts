import {
  AlignLeft, Brain, CalendarCheck, CalendarClock, CalendarDays, CalendarRange, ClockPlus,
  FileStack, GitCompare, Languages, Layers, Lightbulb, ListChecks, MessageCircleQuestion,
  NotebookPen, SearchCheck, Sparkles, TextSearch, type LucideIcon as SidebarShortcutIcon,
} from "lucide-react";

const schedule = { icon: ClockPlus, key: "agent.notebook.schedule" };
const quizWeak = { icon: ListChecks, key: "agent.sidebar.decks.quizWeak" };
const planToday = { icon: CalendarCheck, key: "agent.sidebar.home.planToday" };
const general = [
  planToday,
  { icon: FileStack, key: "agent.sidebar.home.notesToCards" },
  quizWeak,
  schedule,
];

const groups = {
  notebook: [
    schedule,
    { icon: AlignLeft, key: "agent.notebook.summarize" },
    { icon: Languages, key: "agent.notebook.translate" },
    { icon: SearchCheck, key: "agent.notebook.analyze" },
  ],
  decks: [
    { icon: Layers, key: "agent.sidebar.decks.create" },
    quizWeak,
    { icon: Lightbulb, key: "agent.sidebar.decks.explain" },
    { icon: CalendarCheck, key: "agent.sidebar.decks.planReview" },
  ],
  study: [
    { icon: Lightbulb, key: "agent.sidebar.study.hint" },
    { icon: TextSearch, key: "agent.sidebar.study.explain" },
    { icon: Brain, key: "agent.sidebar.study.mnemonic" },
    { icon: MessageCircleQuestion, key: "agent.sidebar.study.followUp" },
  ],
  agenda: [
    schedule,
    { icon: CalendarRange, key: "agent.sidebar.agenda.planWeek" },
    { icon: CalendarClock, key: "agent.sidebar.agenda.reschedule" },
    { icon: CalendarDays, key: "agent.sidebar.agenda.deadlines" },
  ],
  market: [
    { icon: Sparkles, key: "agent.sidebar.market.recommend" },
    { icon: GitCompare, key: "agent.sidebar.market.compare" },
    { icon: NotebookPen, key: "agent.sidebar.market.buildCustom" },
    planToday,
  ],
  home: general,
  general,
};

function contextFor(path: string): keyof typeof groups {
  if (path === "/notes") return "notebook";
  if (["/", "/deck", "/browse", "/stats", "/types", "/home"].includes(path) || path.startsWith("/types/")) return "decks";
  if (path === "/study" || path === "/watch") return "study";
  if (path === "/agenda" || path === "/calendar") return "agenda";
  if (path === "/start") return "home";
  if (path === "/market") return "market";
  return "general";
}

export function sidebarShortcuts(path: string): {
  context: keyof typeof groups;
  items: readonly { icon: SidebarShortcutIcon; key: string }[];
} {
  const context = contextFor(path);
  return { context, items: groups[context] };
}
