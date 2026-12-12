// The navigation glyphs, drawn on one 24 px grid with the same 1.8 stroke so the sidebar and tab bar read as one set.
// Animated sidebar icons split moving parts into stacked <svg> layers so Chromium runs their transforms strictly on
// the GPU compositor thread (zero main-thread SVG re-rasterization per frame).
import { cn } from "@/lib/utils";

type P = { className?: string; strokeWidth?: number };

function Glyph({ className, strokeWidth = 1.8, children }: P & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

function Layers({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("ni-wrap", className)} aria-hidden="true">
      {children}
    </span>
  );
}

function Part({ className, strokeWidth = 1.8, children }: P & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={cn("ni-part", className)} aria-hidden="true">
      {children}
    </svg>
  );
}

/** A geometric rounded house: Home. */
export const HomeIcon = ({ className, strokeWidth }: P) => (
  <Glyph className={className} strokeWidth={strokeWidth}>
    <path d="M3 10.5 12 3l9 7.5" />
    <path d="M5 9.5V19a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9.5" />
  </Glyph>
);

/** Books on a shelf, the last one leaning. */
export const LibraryIcon = ({ className, strokeWidth }: P) => (
  <Layers className={className}>
    <Part strokeWidth={strokeWidth}><path d="M4 4v16" /></Part>
    <Part className="ni-lib-2" strokeWidth={strokeWidth}><path d="M8 8v12" /></Part>
    <Part className="ni-lib-3" strokeWidth={strokeWidth}><path d="M12 6v14" /></Part>
    <Part className="ni-lib-lean" strokeWidth={strokeWidth}><path d="m16 6 4 14" /></Part>
  </Layers>
);

/** Lines of a list with a magnifier. */
export const BrowseIcon = ({ className, strokeWidth }: P) => (
  <Layers className={className}>
    <Part className="ni-browse-lines" strokeWidth={strokeWidth}><path d="M3 6h12M3 12h8M3 18h6" /></Part>
    <Part className="ni-browse-lens" strokeWidth={strokeWidth}>
      <circle cx="16.5" cy="15.5" r="3.5" />
      <path d="m21 20-2-2" />
    </Part>
  </Layers>
);

/** A baseline with three bars. */
export const StatsIcon = ({ className, strokeWidth }: P) => (
  <Layers className={className}>
    <Part strokeWidth={strokeWidth}><path d="M4 20h16" /></Part>
    <Part className="ni-stats-b1" strokeWidth={strokeWidth}><path d="M7 16.5v-4" /></Part>
    <Part className="ni-stats-b2" strokeWidth={strokeWidth}><path d="M12 16.5V7.5" /></Part>
    <Part className="ni-stats-b3" strokeWidth={strokeWidth}><path d="M17 16.5V4.5" /></Part>
  </Layers>
);

export const ArchiveIcon = ({ className, strokeWidth }: P) => (
  <Layers className={className}>
    <Part strokeWidth={strokeWidth}><path d="M5 8.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5" /></Part>
    <Part className="ni-arch-lid" strokeWidth={strokeWidth}><rect x="3" y="4" width="18" height="4.5" rx="1.3" /></Part>
    <Part className="ni-arch-handle" strokeWidth={strokeWidth}><path d="M10 12.5h4" /></Part>
  </Layers>
);

/** A page with a folded corner and two lines of writing. */
export const NotesIcon = ({ className, strokeWidth }: P) => (
  <Layers className={className}>
    <span className="ni-part ni-notes-doc">
      <Part strokeWidth={strokeWidth}>
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5" />
      </Part>
      <Part className="ni-notes-l1" strokeWidth={strokeWidth}><path d="M9 13h6" /></Part>
      <Part className="ni-notes-l2" strokeWidth={strokeWidth}><path d="M9 17h4" /></Part>
    </span>
  </Layers>
);

/** Four tiles, one of them round: card types are shapes you put content into. */
export const TypesIcon = ({ className, strokeWidth }: P) => (
  <Layers className={className}>
    <span className="ni-part ni-types-grid">
      <Part strokeWidth={strokeWidth}>
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.6" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.6" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.6" />
      </Part>
      <Part className="ni-types-orb" strokeWidth={strokeWidth}>
        <rect x="13.5" y="13.5" width="7" height="7" rx="3.5" />
      </Part>
    </span>
  </Layers>
);

export const MarketIcon = ({ className, strokeWidth }: P) => (
  <Layers className={className}>
    <Part strokeWidth={strokeWidth}><path d="M4 10v10h16V10" /></Part>
    <Part className="ni-mkt-roof" strokeWidth={strokeWidth}><path d="M2.5 10 5 4h14l2.5 6z" /></Part>
    <Part className="ni-mkt-door" strokeWidth={strokeWidth}><path d="M10 20v-5h4v5" /></Part>
  </Layers>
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
export const AgendaIcon = ({ className, strokeWidth }: P) => (
  <Layers className={className}>
    <span className="ni-part ni-cal-doc">
      <Part strokeWidth={strokeWidth}>
        <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
        <path d="M3.5 10h17" />
        <path d="M8 3v4M16 3v4" />
      </Part>
      <Part className="ni-cal-d1" strokeWidth={strokeWidth}><path d="M8 14.5h2" /></Part>
      <Part className="ni-cal-d2" strokeWidth={strokeWidth}><path d="M14 14.5h2" /></Part>
    </span>
  </Layers>
);

/** A central core with an orbiting satellite node: AI agents. */
export const AgentsIcon = ({ className, strokeWidth }: P) => (
  <Layers className={className}>
    <Part className="ni-agents-core" strokeWidth={strokeWidth}><circle cx="12" cy="12" r="2.75" /></Part>
    <Part className="ni-agents-orbit" strokeWidth={strokeWidth}>
      <path d="M20.3 14.8a8.8 8.8 0 1 1-11.1-11.1" />
      <circle cx="17.5" cy="6.5" r="2" />
    </Part>
  </Layers>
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
    path === "/start" ? HomeIcon
    : path === "/browse" ? BrowseIcon
    : path === "/stats" ? StatsIcon
    : path === "/agenda" || path === "/calendar" ? AgendaIcon
    : path === "/archive" ? ArchiveIcon
    : path.startsWith("/types") ? TypesIcon
    : path === "/market" ? MarketIcon
    : path === "/settings" ? SettingsIcon
    : path === "/more" ? MoreIcon
    : path === "/agents" || path === "/etudex" ? AgentsIcon
    : path === "/study" || path === "/watch" ? StudyIcon
    : LibraryIcon;
  return <I className={className} />;
}
