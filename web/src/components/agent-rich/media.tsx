import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Pause, Play, X } from "lucide-react";
import { PdfDocument } from "@/editor/note-embed";
import { EtudeImg, useEtudeSrc } from "@/lib/local-url";
import { shownFileName } from "@/lib/agent-rich";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { useI18n } from "@/lib/i18n";

type MediaKind = "image" | "audio" | "video" | "pdf" | "html" | "file";
const KINDS: [MediaKind, RegExp][] = [
  ["image", /\.(png|jpe?g|webp|gif|avif|svg)$/i],
  ["audio", /\.(mp3|wav|ogg|oga|opus|m4a|aac|flac)$/i],
  ["video", /\.(mp4|webm|mov)$/i],
  ["pdf", /\.pdf$/i],
  ["html", /\.html?$/i],
];

export function mediaKind(src: string): MediaKind {
  const path = src.split(/[?#]/)[0];
  for (const [k, re] of KINDS) if (re.test(path)) return k;
  // A web picture often has no extension in its address.
  return /^(https?:|data:image\/)/.test(src) ? "image" : "file";
}

export const fileName = shownFileName;

// ------------------------------------------------------------------ the pieces

export function Zoom({ open = true, src, alt, onClose }: { open?: boolean; src: string; alt: string; onClose(): void }) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.modal);
  const shown = useRetainedValue(open ? { src, alt } : null, presence.mounted);
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [open, onClose]);
  if (!presence.mounted || !shown) return null;
  // On the page itself: the chat panel slides with a transform, which would pin a fixed layer inside it.
  return createPortal(
    <div
      role="dialog"
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      aria-label={shown.alt || t("agent.rich.pictureAria")}
      className="et-modal-scrim fixed inset-0 z-[80] flex items-center justify-center overflow-hidden bg-black/80 p-6"
      onClick={(e) => (e.stopPropagation(), onClose())}
    >
      <EtudeImg
        src={shown.src}
        alt={shown.alt}
        onAnimationEnd={presence.onAnimationEnd}
        className="et-modal-box max-h-[calc(100dvh-3rem)] max-w-[calc(100vw-3rem)] min-h-0 min-w-0 rounded-lg object-contain"
      />
      <button type="button" aria-label={t("agent.close")} className="absolute top-4 right-4 grid size-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20">
        <X className="size-4" />
      </button>
    </div>,
    document.body,
  );
}

export function Picture({ src, alt, sticker = false }: { src: string; alt: string; sticker?: boolean }) {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    setGone(false);
  }, [src]);
  if (gone) return <Missing name={alt || fileName(src)} />;
  if (sticker) return <EtudeImg src={src} alt={alt} draggable={false} onError={() => setGone(true)} className="achat-sticker" />;
  return (
    <>
      <button type="button" className="achat-picture" onClick={() => setZoom(true)} aria-label={alt ? t("agent.rich.openNamedAria", { name: alt }) : t("agent.rich.openPictureAria")}>
        <EtudeImg src={src} alt={alt} onError={() => setGone(true)} />
      </button>
      <Zoom open={zoom} src={src} alt={alt} onClose={() => setZoom(false)} />
    </>
  );
}

export function Missing({ name }: { name: string }) {
  const { t } = useI18n();
  return (
    <div className="achat-file text-muted-foreground">
      <FileText className="size-4 shrink-0" />
      <span className="truncate">{name}</span>
      <span className="shrink-0 text-xs">{t("agent.rich.missingFile")}</span>
    </div>
  );
}

const clock = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");
const SPEEDS = [1, 1.5, 2];

/** The same bars every time for one file, so a voice note keeps its shape. */
function bars(seed: string, n: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177) + i;
    const r = ((h >>> 0) % 1000) / 1000;
    // Louder in the middle of phrases, like speech.
    out.push(0.25 + 0.75 * r * (0.55 + 0.45 * Math.sin((i / n) * Math.PI * 5 + (seed.length % 7))) ** 2 + 0.05);
  }
  return out.map((v) => Math.max(0.16, Math.min(1, v)));
}

export const VoicePlayer = memo(function VoicePlayer({ src, name }: { src: string; name: string }) {
  const { t } = useI18n();
  const url = useEtudeSrc(src);
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [len, setLen] = useState(NaN);
  const [speed, setSpeed] = useState(1);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    setGone(false);
  }, [src]);
  const shape = useMemo(() => bars(src, 44), [src]);
  if (gone) return <Missing name={name} />;
  const frac = len > 0 ? Math.min(1, at / len) : 0;
  const seek = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = audio.current;
    if (!a || !(len > 0)) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * len;
    setAt(a.currentTime);
  };
  return (
    <div className="achat-voice" data-agent-voice>
      <audio
        ref={audio}
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => setLen(e.currentTarget.duration)}
        onDurationChange={(e) => setLen(e.currentTarget.duration)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => (setPlaying(false), setAt(0))}
        onError={() => setGone(true)}
      />
      <button type="button" aria-label={playing ? t("agent.rich.pauseAria") : t("agent.rich.playAria")} className="achat-voice-play" onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => {}))}>
        {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
      </button>
      <div className="achat-voice-wave" role="slider" aria-label={t("agent.rich.positionAria")} aria-valuemin={0} aria-valuemax={Math.round(len) || 0} aria-valuenow={Math.round(at)} tabIndex={0} onPointerDown={seek} onPointerMove={(e) => e.buttons === 1 && seek(e)} onKeyDown={(e) => {
        const a = audio.current;
        if (!a) return;
        if (e.key === "ArrowRight") a.currentTime = Math.min(len || 0, a.currentTime + 5);
        if (e.key === "ArrowLeft") a.currentTime = Math.max(0, a.currentTime - 5);
      }}>
        {shape.map((v, i) => (
          <i key={i} style={{ height: `${Math.round(v * 100)}%` }} className={(i + 0.5) / shape.length <= frac ? "is-on" : undefined} />
        ))}
      </div>
      <span className="achat-voice-time">{clock(playing || at > 0 ? at : len)}</span>
      <button
        type="button"
        className="achat-voice-speed"
        aria-label={t("agent.rich.speedAria")}
        onClick={() => {
          const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
          setSpeed(next);
          if (audio.current) audio.current.playbackRate = next;
        }}
      >
        {speed}×
      </button>
    </div>
  );
});

export function Video({ src }: { src: string }) {
  const url = useEtudeSrc(src);
  return <video src={url} controls playsInline preload="metadata" className="achat-video" />;
}

export function Pdf({ src, name }: { src: string; name: string }) {
  return (
    <div className="achat-card achat-pdf">
      <div className="achat-card-head">
        <FileText className="size-3.5" />
        <span className="truncate">{name}</span>
      </div>
      <PdfDocument url={src} name={name} className="h-[420px]" />
    </div>
  );
}

export function FileLink({ src, name }: { src: string; name: string }) {
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className="achat-file">
      <FileText className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{name}</span>
    </a>
  );
}
