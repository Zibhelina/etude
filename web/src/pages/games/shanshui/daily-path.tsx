// Today's path as a strip of steps, and the difficulty selector, both on the entry screen.

import { Fragment } from "react";
import { Check, Flame } from "lucide-react";
import { MODE_HANZI, TIER_HANZI, fill, type Copy } from "./copy";
import type { PathStop } from "./daily-progress";
import type { DifficultyTier } from "./srs";

export function StreakBadge({ copy, streak }: { copy: Copy; streak: number }) {
  if (streak < 1) return null;
  return (
    <span className="shanshui-streak shanshui-num" role="img" aria-label={fill(copy.streakLabel, { n: streak })}>
      <Flame size={15} aria-hidden />
      {fill(copy.streakBadge, { n: streak })}
    </span>
  );
}

export function PathStrip({ copy, stops, complete, streak }: {
  copy: Copy;
  stops: readonly PathStop[];
  /** The day's plan is finished. */
  complete: boolean;
  streak: number;
}) {
  return (
    <div className="shanshui-path" data-testid="shanshui-path" data-complete={complete}>
      <ol aria-label={copy.path}>
        {stops.map(({ mode, count, state }, k) => (
          <Fragment key={mode}>
            {k > 0 && <li className="shanshui-path-link" aria-hidden />}
            <li className="shanshui-stop" data-stop={mode} data-state={state} aria-current={state === "current" ? "step" : undefined}>
              <b lang="zh-CN" aria-hidden>{MODE_HANZI[mode]}</b>
              {copy.verbs[mode]}
              {state === "done" ? <Check size={15} role="img" aria-label={copy.stopDone} /> : <span className="shanshui-num">{count}</span>}
            </li>
          </Fragment>
        ))}
      </ol>
      {complete && <p className="shanshui-path-done">{copy.pathDone} <Check size={16} aria-hidden /></p>}
      <StreakBadge copy={copy} streak={streak} />
    </div>
  );
}

const TIERS: readonly DifficultyTier[] = ["calm", "steady", "storm"];

export function TierBar({ copy, chosen, recommended, onTier }: {
  copy: Copy;
  /** Undefined while the game picks. */
  chosen: DifficultyTier | undefined;
  /** What "Auto" comes to right now. */
  recommended: DifficultyTier;
  onTier: (tier: DifficultyTier | undefined) => void;
}) {
  const auto = fill(copy.autoNow, { tier: copy.tiers[recommended] });
  return (
    <div className="shanshui-tiers" role="group" aria-label={copy.pace} data-testid="shanshui-difficulty">
      <button type="button" data-tier="auto" aria-pressed={!chosen} aria-label={auto} title={auto} onClick={() => onTier(undefined)}>
        {copy.auto}
      </button>
      {TIERS.map((tier) => (
        <button
          key={tier}
          type="button"
          data-tier={tier}
          data-recommended={!chosen && tier === recommended}
          aria-pressed={chosen === tier}
          onClick={() => onTier(tier)}
        >
          {copy.tiers[tier]} <span lang="zh-CN" aria-hidden>{TIER_HANZI[tier]}</span>
        </button>
      ))}
    </div>
  );
}
