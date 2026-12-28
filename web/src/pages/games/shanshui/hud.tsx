// The bar over the valley: the way out and the state of the run on the left, tools on the right.

import type { CSSProperties } from "react";
import { BookOpen, Camera, ChevronLeft, Menu, Volume2, VolumeX } from "lucide-react";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { DAILY_HANZI, MODE_HANZI, fill, type Copy } from "./copy";
import { stepOf, type DailyRun } from "./daily-progress";
import { chapterById, type ShanshuiSession } from "./engine";
import type { ActionRun } from "./use-action-mode";

export function HudBar({ copy, playing, run, daily, session, awakened, muted, onLexicon, onCamera, onMute, onPause }: {
  copy: Copy;
  playing: boolean;
  /** The action mode in play, or null in Journey. */
  run: ActionRun | null;
  /** Today's plan while it is being played. */
  daily: DailyRun | null;
  session: ShanshuiSession;
  /** Aggregate valley awakening in [0, 1]. */
  awakened: number;
  muted: boolean;
  onLexicon: () => void;
  onCamera: () => void;
  onMute: () => void;
  onPause: () => void;
}) {
  const chapter = session.selection === "free" ? null : chapterById(session.selection);
  const stepLabel = daily
    ? `${copy.daily}: ${fill(copy.stepOf, { n: daily.stepIndex + 1, total: daily.plan.steps.length })}, ${copy.modes[stepOf(daily).mode].name}`
    : undefined;
  return (
    <div className="s3d-hud-top">
      <div className="s3d-hud-group">
        <button type="button" className="s3d-pill s3d-pill-icon" aria-label={copy.back} title={copy.back} onClick={() => navigate("/games")}>
          <ChevronLeft size={18} aria-hidden />
        </button>
        {playing && daily && (
          <div className="s3d-pill s3d-pill-static shanshui-num shanshui-stepper" data-testid="shanshui-stepper" role="img" aria-label={stepLabel}>
            <span lang="zh-CN">{DAILY_HANZI}</span>
            <b>{daily.stepIndex + 1}/{daily.plan.steps.length}</b>
            <span>·</span>
            <span lang="zh-CN">{MODE_HANZI[stepOf(daily).mode]}</span>
          </div>
        )}
        {playing && run && (
          <div className={cn("s3d-pill s3d-pill-static shanshui-num", daily && "shanshui-wide")}>
            {!daily && <span lang="zh-CN" aria-hidden>{MODE_HANZI[run.mode]}</span>}
            <span className="shanshui-wide">{copy.modes[run.mode].name} ·</span>
            <span className="sr-only">{copy.score}</span>
            <b data-testid="shanshui-score">{run.session.score}</b>
          </div>
        )}
        {playing && !run && (
          <>
            <div className={cn("s3d-pill s3d-pill-static shanshui-num", daily && "shanshui-wide")}>
              {chapter ? (
                <>
                  <span aria-label={fill(copy.progress, { n: Math.min(session.queueIndex + 1, session.queue.length), total: session.queue.length })}>
                    {Math.min(session.queueIndex + 1, session.queue.length)} / {session.queue.length}
                  </span>
                  <span aria-hidden>·</span>
                  <span lang="zh-CN">{chapter.hanziTitle}</span>
                </>
              ) : (
                <span>{copy.free}</span>
              )}
            </div>
            <div className="s3d-pill s3d-pill-static shanshui-num shanshui-wide" title={copy.awakening}>
              <i className="shanshui-meter" aria-hidden style={{ "--awake": awakened } as CSSProperties} />
              <span className="sr-only">{copy.awakening}</span>
              {Math.round(awakened * 100)}%
              {session.combo > 1 && (
                <b className="shanshui-combo" title={copy.combo}>×{session.combo}</b>
              )}
            </div>
          </>
        )}
      </div>
      <div className="s3d-hud-group">
        <button type="button" className="s3d-pill s3d-pill-icon" aria-label={copy.lexicon} title={copy.lexicon} onClick={onLexicon}>
          <BookOpen size={16} aria-hidden />
        </button>
        {playing && (
          <button type="button" className="s3d-pill s3d-pill-icon shanshui-wide" aria-label={copy.camera} title={copy.camera} onClick={onCamera}>
            <Camera size={16} aria-hidden />
          </button>
        )}
        <button type="button" className="s3d-pill s3d-pill-icon shanshui-mute" aria-pressed={muted} aria-label={copy.mute} title={muted ? copy.unmute : copy.mute} onClick={onMute}>
          {muted ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}
        </button>
        {playing && (
          <button type="button" className="s3d-pill s3d-pill-icon" aria-label={copy.menu} title={copy.menu} onClick={onPause}>
            <Menu size={16} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
