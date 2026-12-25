// The screens in the sidebar, and its shortcut labels.
import { AgendaIcon, AgentsIcon, CoursesIcon, GamesIcon, HomeIcon, LibraryIcon, MarketIcon, NotesIcon } from "@/components/nav-icons";
import { shellSection } from "@/lib/shell-navigation";
import type { SidebarRoute } from "@/lib/sidebar-prefs";

export type NavItem = { to: string; label: string; labelKey?: string; beta?: boolean; icon: (p: { className?: string }) => React.ReactNode; match(p: string): boolean };

export const NAV_GROUPS: { label: string; labelKey: string; items: NavItem[] }[] = [
  {
    label: "Study",
    labelKey: "shell.nav.group.study",
    items: [
      { to: "/start", label: "Home", labelKey: "shell.nav.home", icon: HomeIcon, match: (p) => p === "/start" },
      { to: "/", label: "Decks", labelKey: "shell.nav.library", icon: LibraryIcon, match: (p) => shellSection(p) === "/" },
      { to: "/courses", label: "Courses", labelKey: "shell.nav.courses", icon: CoursesIcon, match: (p) => shellSection(p) === "/courses" },
      { to: "/notes", label: "Notes", labelKey: "shell.nav.notebook", icon: NotesIcon, match: (p) => p === "/notes" },
      { to: "/agents", label: "Etudex", labelKey: "shell.nav.agents", icon: AgentsIcon, match: (p) => p === "/agents" || p === "/etudex" },
      { to: "/agenda", label: "Agenda", labelKey: "shell.nav.agenda", icon: AgendaIcon, match: (p) => p === "/agenda" || p === "/calendar" },
      { to: "/games", label: "Games", labelKey: "shell.nav.games", icon: GamesIcon, match: (p) => shellSection(p) === "/games" },
    ],
  },
  {
    label: "Make",
    labelKey: "shell.nav.group.make",
    items: [
      { to: "/market", label: "Market", icon: MarketIcon, match: (p) => p === "/market" },
    ],
  },
];

export const NAV_ITEMS: readonly NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export const NAV_ITEM_BY_ROUTE: Readonly<Record<SidebarRoute, NavItem>> = Object.fromEntries(
  NAV_ITEMS.map((item) => [item.to, item]),
) as Record<SidebarRoute, NavItem>;

export const TOUR_ID_BY_ROUTE: Readonly<Record<SidebarRoute, string>> = {
  "/start": "home",
  "/": "decks",
  "/courses": "courses",
  "/notes": "notes",
  "/agents": "agents",
  "/agenda": "agenda",
  "/games": "games",
  "/market": "market",
};

export const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const SIDEBAR_KEY = mac ? "⌘[" : "Ctrl+[";
export const SIDEBAR_OPEN_KEY = mac ? "⌘]" : "Ctrl+]";
export const SIDEBAR_HIDE_KEY = mac ? "⌘<" : "Ctrl+<";
