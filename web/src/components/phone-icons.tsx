// Mobile icon set: monochrome navigation glyphs shared by Home, the drawer, search, and the More hub.
import type { HubId } from "@/lib/phone-nav";
import { cn } from "@/lib/utils";

type IconProps = { className?: string; active?: boolean };

/** Crisp fanned portrait flashcard pair glyph for Quick Create Card. */
export function PhoneCardGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[19px]", className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="4.5" width="11.5" height="15" rx="2" />
      <path d="M15.5 6 18.7 6.8a2 2 0 0 1 1.45 2.4l-2 9.1a2 2 0 0 1-2.4 1.45l-.75-.2" />
    </svg>
  );
}

/** One-path 24px glyph drawn at the shared navigation weight. */
function glyph(d: string) {
  return function PhoneGlyph({ className }: { className?: string }) {
    return (
      <svg viewBox="0 0 24 24" className={cn("size-[19px]", className)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={d} />
      </svg>
    );
  };
}

export const PhoneAgendaIcon = glyph("M4 5h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M2 10h20");
export const PhoneMarketIcon = glyph("M4 7h16l1 14H3ZM8 9V6a4 4 0 1 1 8 0v3");
export const PhonePenIcon = glyph("M12 4H5a2 2 0 0 0-2 2v13q0 2 2 2h13q2 0 2-2v-7M18 2l4 4-11 11-5 1 1-5Z");
export const PhoneImportIcon = glyph("M12 2v13m-5-5 5 5 5-5M3 15v5h18v-5");

/** Tilted pin; filled while the item is pinned. */
export function PhonePinIcon({ className, active }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[14px]", className)} fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2l8 8-3 1-5 5-1 5L3 11l5-1 5-5ZM8 16l-6 6" />
    </svg>
  );
}

/** Stacked deck glyph: two card edges over the front card, solid when active. */
export function PhoneFlashcardsIcon({ className, active }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[23px]", className)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h12M4 6h16" />
      <path d="M4 9h16q2 0 2 2v8q0 2-2 2H4q-2 0-2-2v-8q0-2 2-2Z" fill={active ? "currentColor" : "none"} />
    </svg>
  );
}

/** Notebook glyph: book with a spine and two page lines, solid when active. */
export function PhoneNotebookIcon({ className, active }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[23px]", className)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 2.5h12q2 0 2 2v15q0 2-2 2H6q-2 0-2-2v-15q0-2 2-2Z" fill={active ? "currentColor" : "none"} />
      <path d="M8 3v18m4-13h4m-4 4h3" stroke={active ? "var(--background)" : "currentColor"} />
    </svg>
  );
}

/** Home glyph: solid with a door cut-out when active, outlined when idle. */
export function PhoneHomeIcon({ className, active }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[23px]", className)} fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3 10 9-7.5 9 7.5v9a2 2 0 0 1-2 2h-4.5v-7h-5v7H5a2 2 0 0 1-2-2Z" />
    </svg>
  );
}

/** Minimal geometric AI spark glyph for Ask Etude: crisp outline at rest, solid when active. */
export function PhoneCompanionIcon({ className, active }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[23px]", className)} fill="none" aria-hidden="true">
      <path
        d="M11.2 3.2c.25-.62 1.15-.62 1.4 0l1.48 3.7a4.6 4.6 0 0 0 2.57 2.57l3.7 1.48c.62.25.62 1.15 0 1.4l-3.7 1.48a4.6 4.6 0 0 0-2.57 2.57l-1.48 3.7c-.25.62-1.15.62-1.4 0l-1.48-3.7a4.6 4.6 0 0 0-2.57-2.57l-3.7-1.48c-.62-.25-.62-1.15 0-1.4l3.7-1.48a4.6 4.6 0 0 0 2.57-2.57l1.48-3.7Z"
        fill={active ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M19.2 4.2v2.6M17.9 5.5h2.6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Four circles in a 2×2 grid for the More hub: filled when active, outlined when idle. */
export function PhoneGridIcon({ className, active }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[23px]", className)} fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.95" aria-hidden="true">
      <circle cx="8" cy="8" r="2.8" />
      <circle cx="16" cy="8" r="2.8" />
      <circle cx="8" cy="16" r="2.8" />
      <circle cx="16" cy="16" r="2.8" />
    </svg>
  );
}

/** Unequal two-bar hamburger menu glyph. */
export function PhoneMenuIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[20px]", className)} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
      <path d="M5.5 9.25h13" />
      <path d="M5.5 14.75h8" />
    </svg>
  );
}

/** Four-bar vertical voice / mode waveform glyph. */
export function PhoneWaveIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[20px]", className)} fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
      <path d="M5.5 10.5v3" />
      <path d="M9.8 6.5v11" />
      <path d="M14.2 8.5v7" />
      <path d="M18.5 10.5v3" />
    </svg>
  );
}

/** Compose / New chat square-and-pen glyph. */
export function PhoneComposeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[20px]", className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.5 4.5H7A2.5 2.5 0 0 0 4.5 7v10A2.5 2.5 0 0 0 7 19.5h10a2.5 2.5 0 0 0 2.5-2.5v-5.5" />
      <path d="M18.4 3.6a1.95 1.95 0 0 1 2.75 2.75L12.6 14.9l-3.4.75.75-3.4 8.45-8.65Z" />
    </svg>
  );
}

/** Symmetric Lucide-matched Settings gear glyph. */
export function PhoneSettingsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[20px]", className)} fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Monochrome destination icons for the More hub and tool search results. */
export function HubTabIcon({ id, active, className }: { id: HubId; active?: boolean; className?: string }) {
  const cls = cn("size-[22px]", className);
  const fill = active ? "currentColor" : "none";
  switch (id) {
    case "courses":
      return (
        <svg viewBox="0 0 24 24" className={cls} fill={fill} stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 6.5C10.4 5.1 8.1 4.5 4.2 4.5a1.2 1.2 0 0 0-1.2 1.2v12.1a1.2 1.2 0 0 0 1.2 1.2c3.5 0 6 .6 7.8 2 1.8-1.4 4.3-2 7.8-2a1.2 1.2 0 0 0 1.2-1.2V5.7a1.2 1.2 0 0 0-1.2-1.2c-3.9 0-6.2.6-7.8 2Z" />
          <path d="M12 6.5V21" stroke={active ? "var(--background)" : "currentColor"} />
        </svg>
      );
    case "games":
      return (
        <svg viewBox="0 0 24 24" className={cls} fill={fill} stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6.5 7.5h11a4.5 4.5 0 0 1 4.4 5.4l-.8 3.6a2.6 2.6 0 0 1-4.5 1.1l-1.9-2.1H9.3l-1.9 2.1a2.6 2.6 0 0 1-4.5-1.1l-.8-3.6A4.5 4.5 0 0 1 6.5 7.5Z" />
          <path d="M7.5 11.5h3M9 10v3" stroke={active ? "var(--background)" : "currentColor"} />
          <circle cx="15.2" cy="12.5" r=".7" fill={active ? "var(--background)" : "currentColor"} stroke="none" />
          <circle cx="17.2" cy="10.8" r=".7" fill={active ? "var(--background)" : "currentColor"} stroke="none" />
        </svg>
      );
    case "study":
      return (
        <svg viewBox="0 0 24 24" className={cls} fill={fill} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polygon points="6.5 4.5 19.5 12 6.5 19.5 6.5 4.5" />
        </svg>
      );
    case "browse":
      return (
        <svg viewBox="0 0 24 24" className={cls} fill={fill} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3.5 7.5a2 2 0 0 1 2-2h4.2l2 2h6.8a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9.5Z" />
        </svg>
      );
    case "stats":
      return (
        <svg viewBox="0 0 24 24" className={cls} fill={active ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="4.5" y="13" width="3.5" height="6.5" rx="1.5" />
          <rect x="10.25" y="8.5" width="3.5" height="11" rx="1.5" />
          <rect x="16" y="4.5" width="3.5" height="15" rx="1.5" />
        </svg>
      );
    case "agenda":
      return <PhoneAgendaIcon className={cls} />;
    case "types":
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" stroke="currentColor" strokeWidth={active ? "2.3" : "1.9"} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m7.5 8.5 3.5 3.5-3.5 3.5M13 15.5h4.5" />
          <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
        </svg>
      );
    case "market":
      return <PhoneMarketIcon className={cls} />;
    case "settings":
      return (
        <svg viewBox="0 0 24 24" className={cls} fill="none" stroke="currentColor" strokeWidth={active ? "2.1" : "1.85"} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
          <circle cx="12" cy="12" r="3" fill={active ? "currentColor" : "none"} />
        </svg>
      );
    case "archive":
      return (
        <svg viewBox="0 0 24 24" className={cls} fill={fill} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3.5" y="4.5" width="17" height="4.5" rx="1.4" />
          <path d="M5.5 9v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9" />
          <path d="M10 13.5h4" stroke={active ? "var(--background)" : "currentColor"} />
        </svg>
      );
  }
}
