import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Maximize2, Minimize2, Pause, Play, RotateCcw, Video } from "lucide-react";
import { api } from "@/lib/api";
import type { CourseVideoBlock } from "@/lib/api/types/courses";
import { useEtudeSrc } from "@/lib/local-url";
import { Markdown } from "@/components/markdown";
import "./blocks.css";

const SPEEDS = [0.75, 1, 1.25, 1.5] as const;

interface NormalizedChapter {
  time: number;
  label: string;
  caption: string;
}

export interface CourseVideoBlockViewProps {
  courseId: string;
  block: CourseVideoBlock;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function normalizeChapters(raw: CourseVideoBlock["chapters"]): NormalizedChapter[] {
  if (!Array.isArray(raw)) return [];
  const items: NormalizedChapter[] = [];
  for (const ch of raw) {
    if (!ch || typeof ch !== "object") continue;
    const rec = ch as unknown as Record<string, unknown>;
    const time = typeof rec.time === "number" && Number.isFinite(rec.time) ? Math.max(0, rec.time) : 0;
    const label =
      (typeof rec.label === "string" && rec.label.trim()) ||
      (typeof rec.title === "string" && rec.title.trim()) ||
      formatTime(time);
    const caption =
      (typeof rec.caption === "string" && rec.caption.trim()) ||
      (typeof rec.summary === "string" && rec.summary.trim()) ||
      "";
    items.push({ time, label, caption });
  }
  return items.sort((a, b) => a.time - b.time);
}

export function CourseVideoBlockView({ courseId, block }: CourseVideoBlockViewProps) {
  const mediaFile =
    (typeof block.media === "string" && block.media.trim()) ||
    (typeof block.src === "string" && block.src.trim()) ||
    "";
  const posterFile = typeof block.poster === "string" && block.poster.trim() ? block.poster.trim() : null;

  const videoUrl = useEtudeSrc(mediaFile ? api.courseMediaUrl(courseId, mediaFile) : null);
  const posterUrl = useEtudeSrc(posterFile ? api.courseMediaUrl(courseId, posterFile) : null);

  const chapters = useMemo(() => normalizeChapters(block.chapters), [block.chapters]);
  const fallbackDuration =
    typeof block.durationSeconds === "number" && block.durationSeconds > 0
      ? block.durationSeconds
      : typeof block.durationSec === "number" && block.durationSec > 0
        ? block.durationSec
        : 0;

  const subtitle =
    (typeof block.subtitle === "string" && block.subtitle.trim()) ||
    (typeof block.caption === "string" && block.caption.trim()) ||
    null;
  const transcript = typeof block.transcript === "string" && block.transcript.trim() ? block.transcript.trim() : null;

  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(fallbackDuration);
  const [speedIdx, setSpeedIdx] = useState(1); // 1x default
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const speed = SPEEDS[speedIdx];
  const effectiveDuration = duration > 0 ? duration : fallbackDuration;

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(fallbackDuration);
    setLoadError(false);
  }, [mediaFile, fallbackDuration]);

  useEffect(() => {
    const v = videoRef.current;
    if (v) v.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    const onFsChange = () => {
      const fsEl = document.fullscreenElement ?? (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement ?? null;
      setIsFullscreen(fsEl !== null && (fsEl === stageRef.current || fsEl === videoRef.current));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || !videoUrl) return;
    if (v.paused || v.ended) {
      if (v.ended) v.currentTime = 0;
      v.playbackRate = speed;
      void v.play().catch(() => {
        setPlaying(false);
      });
    } else {
      v.pause();
    }
  }, [speed, videoUrl]);

  const seekTo = useCallback(
    (timeSec: number, autoPlay = false) => {
      const v = videoRef.current;
      const clamped = effectiveDuration > 0 ? Math.max(0, Math.min(effectiveDuration, timeSec)) : Math.max(0, timeSec);
      setCurrentTime(clamped);
      if (v) {
        try {
          v.currentTime = clamped;
        } catch {
          // Video metadata not loaded yet; state stays aligned until loaded.
        }
        if (autoPlay && videoUrl) {
          v.playbackRate = speed;
          void v.play().catch(() => {});
        }
      }
    },
    [effectiveDuration, speed, videoUrl],
  );

  const handleReplay = useCallback(() => {
    seekTo(0, true);
  }, [seekTo]);

  const handleCycleSpeed = useCallback(() => {
    setSpeedIdx((prev) => (prev + 1) % SPEEDS.length);
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    const stage = stageRef.current;
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!stage && !video) return;

    const fsEl =
      document.fullscreenElement ??
      (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement ??
      null;

    if (fsEl) {
      if (document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      } else {
        const webkitExit = (document as Document & { webkitExitFullscreen?: () => void }).webkitExitFullscreen;
        webkitExit?.();
      }
      return;
    }

    if (stage?.requestFullscreen) {
      void stage.requestFullscreen().catch(() => {
        video?.webkitEnterFullscreen?.();
      });
    } else {
      const webkitReq = (stage as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null)?.webkitRequestFullscreen;
      if (webkitReq) {
        webkitReq.call(stage);
      } else {
        video?.webkitEnterFullscreen?.();
      }
    }
  }, []);

  const seekFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el || effectiveDuration <= 0) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      seekTo(ratio * effectiveDuration, false);
    },
    [effectiveDuration, seekTo],
  );

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".cb-video-tick")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    seekFromClientX(e.clientX);
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    seekFromClientX(e.clientX);
  };

  const handleScrubPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleScrubKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      seekTo(currentTime - 5, false);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      seekTo(currentTime + 5, false);
    } else if (e.key === "Home") {
      e.preventDefault();
      seekTo(0, false);
    } else if (e.key === "End" && effectiveDuration > 0) {
      e.preventDefault();
      seekTo(effectiveDuration, false);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      togglePlay();
    }
  };

  const activeChapterIdx = useMemo(() => {
    if (chapters.length === 0) return -1;
    let idx = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (currentTime + 0.15 >= chapters[i].time) idx = i;
    }
    return idx;
  }, [chapters, currentTime]);

  const activeChapter = activeChapterIdx >= 0 ? chapters[activeChapterIdx] : null;
  const progressPct = effectiveDuration > 0 ? Math.max(0, Math.min(100, (currentTime / effectiveDuration) * 100)) : 0;

  return (
    <section className="cb-block cb-video-block" aria-label={block.title || "Course video"}>
      {(block.title || subtitle) && (
        <header className="cb-head">
          <div className="cb-head-main">
            <div className="cb-kicker">
              <Video size={13} aria-hidden />
              <span>Animated Explainer</span>
            </div>
            {block.title && (
              <h3 className="cb-title">
                <Markdown className="cb-md cb-md-inline">{block.title}</Markdown>
              </h3>
            )}
            {subtitle && (
              <div className="cb-subtitle">
                <Markdown className="cb-md cb-md-inline">{subtitle}</Markdown>
              </div>
            )}
          </div>
          {effectiveDuration > 0 && (
            <div className="cb-head-meta">
              <span className="cb-pill cb-tabular">{formatTime(effectiveDuration)}</span>
            </div>
          )}
        </header>
      )}

      <div ref={stageRef} className="cb-video-stage">
        {loadError ? (
          <div className="cb-video-fallback">
            <Video size={24} aria-hidden />
            <span>Unable to load video media{mediaFile ? ` (${mediaFile})` : ""}.</span>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              className="cb-video-el"
              src={videoUrl}
              poster={posterUrl}
              playsInline
              preload="metadata"
              onClick={togglePlay}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
                el.playbackRate = speed;
              }}
              onDurationChange={(e) => {
                const el = e.currentTarget;
                if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
              }}
              onTimeUpdate={(e) => {
                if (!dragging) setCurrentTime(e.currentTarget.currentTime);
              }}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onError={() => {
                if (videoUrl) setLoadError(true);
              }}
            />
            {!playing && (
              <button
                type="button"
                className="cb-video-overlay-play"
                onClick={togglePlay}
                aria-label={currentTime > 0 ? "Resume video" : "Play video"}
              >
                <span className="cb-video-orb">
                  <Play size={22} fill="currentColor" style={{ marginLeft: 2 }} aria-hidden />
                </span>
              </button>
            )}
          </>
        )}
      </div>

      {/* Crisp editorial control bar below the video stage */}
      <div className="cb-video-controls" role="group" aria-label="Video controls">
        <button
          type="button"
          className="cb-video-icon-btn"
          onClick={togglePlay}
          aria-label={playing ? "Pause" : "Play"}
          title={playing ? "Pause" : "Play"}
        >
          {playing ? <Pause size={15} aria-hidden /> : <Play size={15} aria-hidden />}
        </button>

        <div
          ref={trackRef}
          className="cb-video-scrub-wrap"
          role="slider"
          tabIndex={0}
          aria-label="Seek video timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(effectiveDuration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatTime(currentTime)} of ${formatTime(effectiveDuration)}`}
          onPointerDown={handleScrubPointerDown}
          onPointerMove={handleScrubPointerMove}
          onPointerUp={handleScrubPointerUp}
          onPointerCancel={handleScrubPointerUp}
          onKeyDown={handleScrubKeyDown}
        >
          <div className="cb-video-track">
            <div className="cb-video-fill" style={{ width: `${progressPct}%` }} />
            {effectiveDuration > 0 &&
              chapters.map((ch, idx) => {
                const pct = Math.max(0, Math.min(100, (ch.time / effectiveDuration) * 100));
                return (
                  <button
                    key={`${ch.time}-${idx}`}
                    type="button"
                    className="cb-video-tick"
                    data-active={idx === activeChapterIdx ? "true" : "false"}
                    style={{ left: `${pct}%` }}
                    title={`${ch.label} (${formatTime(ch.time)})`}
                    aria-label={`Jump to chapter ${ch.label} at ${formatTime(ch.time)}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      seekTo(ch.time, true);
                    }}
                  />
                );
              })}
            <div className="cb-video-thumb" style={{ left: `${progressPct}%` }} />
          </div>
        </div>

        <span className="cb-video-time">
          {formatTime(currentTime)} / {formatTime(effectiveDuration)}
        </span>

        <button
          type="button"
          className="cb-video-speed-btn"
          onClick={handleCycleSpeed}
          aria-label={`Playback speed ${speed}x, click to change`}
          title="Cycle playback speed"
        >
          {speed}×
        </button>

        <button
          type="button"
          className="cb-video-icon-btn"
          onClick={handleReplay}
          aria-label="Replay video"
          title="Replay"
        >
          <RotateCcw size={14} aria-hidden />
        </button>

        <button
          type="button"
          className="cb-video-icon-btn"
          onClick={handleToggleFullscreen}
          aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
          title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
        >
          {isFullscreen ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />}
        </button>
      </div>

      {/* Clickable chapter pills */}
      {chapters.length > 0 && (
        <div className="cb-video-chapters" role="list" aria-label="Video chapters">
          {chapters.map((ch, idx) => (
            <button
              key={`${ch.time}-${ch.label}`}
              type="button"
              role="listitem"
              className="cb-chapter-pill"
              data-active={idx === activeChapterIdx ? "true" : "false"}
              aria-current={idx === activeChapterIdx ? "true" : undefined}
              onClick={() => seekTo(ch.time, true)}
            >
              <span className="cb-chapter-time">{formatTime(ch.time)}</span>
              <span>{ch.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Live chapter caption synced to video timestamp */}
      {activeChapter?.caption && (
        <div className="cb-video-caption" aria-live="polite">
          <Markdown className="cb-md cb-md-inline">{activeChapter.caption}</Markdown>
        </div>
      )}

      {/* Optional collapsible transcript / notes */}
      {transcript && (
        <div className="cb-disclosure-wrap">
          <button
            type="button"
            className="cb-disclosure-btn"
            aria-expanded={transcriptOpen}
            onClick={() => setTranscriptOpen((open) => !open)}
          >
            {transcriptOpen ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
            <span>Transcript &amp; Notes</span>
          </button>
          {transcriptOpen && (
            <div className="cb-transcript-body">
              <Markdown className="cb-md">{transcript}</Markdown>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
