import { ArrowUpRight } from "lucide-react";
import societyTicketFoil from "@/assets/society-ticket-foil.webp";
import { useI18n } from "@/lib/i18n";
import "./golden-ticket.css";

export const DISCORD_INVITE = "https://discord.gg/zJzT8MQVc";
const SEEN_KEY = "etude.goldenTicket.seen";

export function hasSeenGoldenTicket(): boolean {
  try { return localStorage.getItem(SEEN_KEY) === "1"; } catch { return false; }
}

export function markGoldenTicketSeen(): void {
  try { localStorage.setItem(SEEN_KEY, "1"); } catch {}
}

// Track against the stationary wrapper so the tilt doesn't move its own hit target.
function trackFoil(surface: HTMLDivElement | null) {
  if (!surface || typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  const el = surface;
  const motion = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  let x = 0, y = 0, vx = 0, vy = 0;
  let targetX = 0, targetY = 0;
  let frame = 0, last = 0;

  function tick(now: number) {
    // Cap the spring step when the tab was in the background.
    const dt = Math.max(0, Math.min((now - last) / 1000, 1 / 30));
    last = now;
    vx += (240 * (targetX - x) - 23 * vx) * dt;
    vy += (240 * (targetY - y) - 23 * vy) * dt;
    x += vx * dt;
    y += vy * dt;
    if (Math.hypot(targetX - x, targetY - y, vx, vy) < 0.001) {
      x = targetX;
      y = targetY;
      vx = vy = frame = 0;
    } else {
      frame = requestAnimationFrame(tick);
    }
    el.style.setProperty("--gx", `${50 + x * 50}%`);
    el.style.setProperty("--gy", `${50 + y * 50}%`);
    el.style.setProperty("--rx", `${y * -6}deg`);
    el.style.setProperty("--ry", `${x * 8}deg`);
  }

  function aim(nextX: number, nextY: number) {
    targetX = nextX;
    targetY = nextY;
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  function move(event: PointerEvent) {
    if (!motion.matches || event.pointerType === "touch" || document.documentElement.dataset.reduceMotion === "on") return;
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) return;
    aim(2 * (event.clientX - box.left) / box.width - 1, 2 * (event.clientY - box.top) / box.height - 1);
  }

  function leave() {
    if (frame || x || y) aim(0, 0);
  }

  function reset() {
    cancelAnimationFrame(frame);
    frame = x = y = vx = vy = 0;
    for (const prop of ["--gx", "--gy", "--rx", "--ry"]) el.style.removeProperty(prop);
  }

  const controller = new AbortController();
  const { signal } = controller;
  el.addEventListener("pointermove", move, { signal });
  el.addEventListener("pointerleave", leave, { signal });
  el.addEventListener("pointercancel", leave, { signal });
  motion.addEventListener("change", reset, { signal });
  window.addEventListener("etude:reduce-motion", reset, { signal });
  return () => {
    controller.abort();
    reset();
  };
}

function GoldOruCrane() {
  return (
    <svg className="ob-ticket-crane" viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id="ob-ticket-foil-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fff4ce" />
          <stop offset="38%" stopColor="#e8c376" />
          <stop offset="68%" stopColor="#f8e5b4" />
          <stop offset="100%" stopColor="#b8883b" />
        </linearGradient>
      </defs>
      <path
        fill="url(#ob-ticket-foil-grad)"
        d="M0 11.6 3.7 8.4 5.3 9.1 8.3 14.5 14.4 3 14.94 11.3 8.5 14.5 6.05 19.1 3.8 10.7Z M6.45 21 9.15 15.7 14.7 21Z M10 15 24 8.3 15.95 18.8 22 14.1 16 21Z"
      />
    </svg>
  );
}

function DiscordMark() {
  return (
    <svg className="ob-ticket-discord" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028z M10 12.4a2 2.3 0 1 1-4 0 2 2.3 0 1 1 4 0 M18 12.4a2 2.3 0 1 1-4 0 2 2.3 0 1 1 4 0" />
    </svg>
  );
}

export function GoldenTicket({ onOpen }: { onOpen(): void }) {
  const { t } = useI18n();
  const [invite, ...perks] = t("settings.onboarding.community.discordHint").split(" · ");

  return (
    <div className="ob-ticket-surface" ref={trackFoil}>
      <div className="ob-ticket-card">
        <div className="ob-ticket-face-wrap">
          <img className="ob-ticket-bg" src={societyTicketFoil} alt="" decoding="async" />
          <div className="ob-ticket-scrim" aria-hidden="true" />
          <div className="ob-ticket-face">
            <GoldOruCrane />
            <p className="ob-ticket-edition">
              <i aria-hidden="true" />
              {t("settings.onboarding.community.eyebrow")}
              <i aria-hidden="true" />
            </p>
            <h2 className="ob-ticket-title">{t("settings.onboarding.community.title")}</h2>
            <p className="ob-ticket-lead">{t("settings.onboarding.community.lead")}</p>
          </div>
        </div>
        <div className="ob-ticket-perf" aria-hidden="true">
          <span className="ob-ticket-notch is-l" />
          <span className="ob-ticket-notch is-r" />
        </div>
        <button type="button" className="ob-ticket-stub" onClick={onOpen}>
          <span className="ob-ticket-details">
            <span className="ob-ticket-community">
              <DiscordMark />
              {t("settings.onboarding.community.discordTitle")}
            </span>
            <span className="ob-ticket-hint">
              {invite}
              {perks.length > 0 && (
                <span className="ob-ticket-perks">
                  <span> · </span>
                  {perks.join(" · ")}
                </span>
              )}
            </span>
          </span>
          <span className="ob-ticket-open">
            {t("settings.onboarding.community.open")}{" "}
            <ArrowUpRight size={14} aria-hidden="true" />
          </span>
        </button>
        <div className="ob-ticket-light" aria-hidden="true" />
      </div>
    </div>
  );
}
