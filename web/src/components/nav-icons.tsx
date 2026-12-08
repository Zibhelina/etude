// The navigation glyphs, drawn on one 24 px grid with the same 1.8 stroke so the sidebar and tab bar read as one set.
type P = { className?: string; strokeWidth?: number };

function Glyph({ className, strokeWidth = 1.8, children }: P & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

/** Books on a shelf, the last one leaning. */
export const LibraryIcon = (p: P) => (
  <Glyph {...p}>
    <path className="ni-lib-lean" d="m16 6 4 14" />
    <path className="ni-lib-3" d="M12 6v14" />
    <path className="ni-lib-2" d="M8 8v12" />
    <path d="M4 4v16" />
  </Glyph>
);

/** Lines of a list with a magnifier. */
export const BrowseIcon = (p: P) => (
  <Glyph {...p}>
    <path className="ni-browse-lines" d="M3 6h12M3 12h8M3 18h6" />
    <g className="ni-browse-lens">
      <circle cx="16.5" cy="15.5" r="3.5" />
      <path d="m21 20-2-2" />
    </g>
  </Glyph>
);

/** A baseline with three bars. */
export const StatsIcon = (p: P) => (
  <Glyph {...p}>
    <path d="M4 20h16" />
    <path className="ni-stats-b1" d="M7 16.5v-4" />
    <path className="ni-stats-b2" d="M12 16.5V7.5" />
    <path className="ni-stats-b3" d="M17 16.5V4.5" />
  </Glyph>
);

export const ArchiveIcon = (p: P) => (
  <Glyph {...p}>
    <rect className="ni-arch-lid" x="3" y="4" width="18" height="4.5" rx="1.3" />
    <path d="M5 8.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5" />
    <path className="ni-arch-handle" d="M10 12.5h4" />
  </Glyph>
);

/** A page with a folded corner and two lines of writing. */
export const NotesIcon = (p: P) => (
  <Glyph {...p}>
    <g className="ni-notes-doc">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path className="ni-notes-fold" d="M14 3v5h5" />
      <path className="ni-notes-l1" d="M9 13h6" />
      <path className="ni-notes-l2" d="M9 17h4" />
    </g>
  </Glyph>
);

/** Four tiles, one of them round: card types are shapes you put content into. */
export const TypesIcon = (p: P) => (
  <Glyph {...p}>
    <g className="ni-types-grid">
      <rect className="ni-types-tl" x="3.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect className="ni-types-tr" x="13.5" y="3.5" width="7" height="7" rx="1.6" />
      <rect className="ni-types-bl" x="3.5" y="13.5" width="7" height="7" rx="1.6" />
      <rect className="ni-types-orb" x="13.5" y="13.5" width="7" height="7" rx="3.5" />
    </g>
  </Glyph>
);

export const MarketIcon = (p: P) => (
  <Glyph {...p}>
    <path d="M4 10v10h16V10" />
    <path className="ni-mkt-roof" d="M2.5 10 5 4h14l2.5 6z" />
    <path className="ni-mkt-door" d="M10 20v-5h4v5" />
  </Glyph>
);

export const MoreIcon = (p: P) => (
  <Glyph {...p}>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Glyph>
);

export const SettingsIcon = (p: P) => (
  <Glyph {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Glyph>
);

/** A calendar page with two days marked. */
export const AgendaIcon = (p: P) => (
  <Glyph {...p}>
    <g className="ni-cal-doc">
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17" />
      <path className="ni-cal-pin" d="M8 3v4M16 3v4" />
      <path className="ni-cal-d1" d="M8 14.5h2" />
      <path className="ni-cal-d2" d="M14 14.5h2" />
    </g>
  </Glyph>
);

/** A central core with an orbiting satellite node: AI agents. */
export const AgentsIcon = (p: P) => (
  <Glyph {...p}>
    <circle className="ni-agents-core" cx="12" cy="12" r="2.75" />
    <g className="ni-agents-orbit">
      <path d="M20.3 14.8a8.8 8.8 0 1 1-11.1-11.1" />
      <circle cx="17.5" cy="6.5" r="2" />
    </g>
  </Glyph>
);

/** A study session: a card with a play mark. */
export const StudyIcon = (p: P) => (
  <Glyph {...p}>
    <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
    <path d="m10.5 9.5 4 2.5-4 2.5Z" />
  </Glyph>
);

/** The icon a screen's tab wears: the same glyph as its row in the sidebar. */
export function screenIcon(route: string, className?: string) {
  const path = new URL(route, "http://x").pathname;
  const I =
    path === "/browse" ? BrowseIcon
    : path === "/stats" ? StatsIcon
    : path === "/agenda" || path === "/calendar" ? AgendaIcon
    : path === "/archive" ? ArchiveIcon
    : path.startsWith("/types") ? TypesIcon
    : path === "/market" ? MarketIcon
    : path === "/settings" ? SettingsIcon
    : path === "/more" ? MoreIcon
    : path === "/agents" ? AgentsIcon
    : path === "/study" || path === "/watch" ? StudyIcon
    : LibraryIcon;
  return <I className={className} />;
}
