// Etude's mark: the Origami Tsuru (paper folded into any form) alongside the Inter Tight Etude wordmark.
import { useId } from "react";

// Legacy epsilon path retained for any external callers importing EPSILON_PATH.
export const EPSILON_PATH =
  "M428 393Q428 378 416.0 367.0Q404 356 391 356Q382 356 369 365Q333 392 283 392Q198 392 149 359Q116 339 116 308Q116 289 133 272Q142 263 145.0 262.0Q148 261 157 264Q188 278 238 278Q256 278 265.5 277.5Q275 277 286.5 274.0Q298 271 303.0 264.5Q308 258 308 247Q308 225 287 215Q270 206 223.0 206.0Q176 206 142 219L132 212Q68 169 68 112Q68 39 201 39Q315 39 348 99Q351 105 362 105Q376 103 376 88Q376 81 372 73Q350 29 302.0 3.5Q254 -22 190 -22Q108 -22 63 23Q27 57 27 107Q27 150 59 194Q72 211 97 232L107 239L99 248Q76 273 76 304Q76 338 97 364Q123 399 171.0 423.0Q219 447 275 452H290Q359 452 405 421Q428 406 428 393Z";

function TsuruGeometry({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-jade`} x1="0.2" y1="1" x2="0.85" y2="0.05">
          <stop offset="0%" stopColor="#3D836E" />
          <stop offset="55%" stopColor="#539E88" />
          <stop offset="100%" stopColor="#6BB9A1" />
        </linearGradient>
        <linearGradient id={`${id}-chest`} x1="0" y1="0.5" x2="1" y2="0.5">
          <stop offset="0%" stopColor="#4A937D" />
          <stop offset="100%" stopColor="#3A7A67" />
        </linearGradient>
        <linearGradient id={`${id}-blue`} x1="0.1" y1="0.85" x2="0.95" y2="0.1">
          <stop offset="0%" stopColor="#669BA4" />
          <stop offset="55%" stopColor="#79ADB5" />
          <stop offset="100%" stopColor="#94C9D2" />
        </linearGradient>
        <linearGradient id={`${id}-ivory`} x1="0.15" y1="0" x2="0.85" y2="1">
          <stop offset="0%" stopColor="#F7F1E8" />
          <stop offset="100%" stopColor="#EAE0D1" />
        </linearGradient>
        <linearGradient id={`${id}-tail`} x1="0.1" y1="0.8" x2="0.9" y2="0.1">
          <stop offset="0%" stopColor="#D7CBB9" />
          <stop offset="45%" stopColor="#ECE3D5" />
          <stop offset="100%" stopColor="#F6F0E7" />
        </linearGradient>
      </defs>
      <polygon points="23.36,37.70 38.20,10.74 39.64,33.00 25.80,39.33" fill={`url(#${id}-jade)`} />
      <polygon points="39.46,50.91 42.90,43.85 55.48,36.07 41.73,53.26" fill={`url(#${id}-tail)`} />
      <polygon points="25.80,39.33 60.00,23.41 39.46,50.91" fill={`url(#${id}-blue)`} />
      <polygon points="23.36,37.70 25.80,39.33 23.90,42.77" fill="#2E6454" />
      <polygon points="16.30,44.21 23.36,37.70 25.80,39.33 18.38,53.26" fill={`url(#${id}-chest)`} />
      <polygon points="12.41,23.13 16.85,25.03 23.36,37.70 16.30,44.21 13.05,27.75" fill={`url(#${id}-ivory)`} />
      <polygon points="4.00,30.55 12.41,23.13 13.05,27.75" fill="#F8F3EB" />
      <polygon points="18.38,53.26 25.80,39.33 41.73,53.26" fill={`url(#${id}-ivory)`} />
      <polyline points="12.41,23.13 13.05,27.75" stroke="#C6B7A3" strokeWidth="0.38" strokeLinecap="round" opacity="0.7" />
      <polyline points="25.80,39.33 60.00,23.41" stroke="#B8E0E7" strokeWidth="0.42" strokeLinecap="round" opacity="0.75" />
      <polyline points="25.80,39.33 39.46,50.91" stroke="#2F5961" strokeWidth="0.42" strokeLinecap="round" opacity="0.32" />
    </>
  );
}

export function Logo({ className }: { className?: string; tile?: boolean }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <TsuruGeometry id={id} />
    </svg>
  );
}

/** The wordmark: Inter Tight 700 lowercase "etude", optionally locked up with the Origami Tsuru mark. */
export function Wordmark({ className, withMark = false, markClassName }: { className?: string; withMark?: boolean; markClassName?: string }) {
  const text = (
    <span
      className={withMark ? undefined : className}
      style={{
        fontFamily: "'Inter Tight', var(--font-sans, 'Inter', ui-sans-serif, system-ui, sans-serif)",
        fontWeight: 700,
        letterSpacing: "-0.025em",
      }}
      aria-label="Etude"
    >
      etude
    </span>
  );
  if (!withMark) return text;
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`} aria-label="Etude">
      <Logo className={markClassName ?? "size-[1.2em] shrink-0"} />
      {text}
    </span>
  );
}
