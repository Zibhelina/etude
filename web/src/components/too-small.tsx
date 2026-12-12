// When the window gets smaller than even the phone layout can hold, the app steps aside and Minimi's head takes
// the whole window, like a liquid poured into it: no hat, no body, just his face. A short, wide window spreads his
// eyes to the far edges and his glasses bridge stretches like gum until it snaps and each lens hangs on its own; a
// narrow one squeezes his face tall and angry. Each shape is a painting (made from a sketch of that shape) stretched
// to the window, and a spring makes him wobble into the new size. Fun mode off shows the same note without him.
import { memo, useEffect, useRef, useState } from "react";
import gum from "@/assets/minimi/squish/gum.webp";
import snap from "@/assets/minimi/squish/snap.webp";
import tall from "@/assets/minimi/squish/tall.webp";
import { useFunMode } from "@/lib/fun";
import { useI18n } from "@/lib/i18n";

const MIN_W = 280;
const MIN_H = 340;
// Width ÷ height past which the bridge gives way.
const SNAP_RATIO = 2.6;

const readTooSmall = () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const on = w < MIN_W || h < MIN_H;
  const pose = (w / h < 1 ? "tall" : w / h > SNAP_RATIO ? "snap" : "gum") as "tall" | "snap" | "gum";
  return { on, w, h, pose } as const;
};

export function useTooSmall() {
  const [st, setSt] = useState(readTooSmall);
  useEffect(() => {
    const h = () => {
      const next = readTooSmall();
      setSt((prev) => {
        // Never trigger React renders during normal window resizes when above the threshold.
        if (!prev.on && !next.on) return prev;
        if (prev.on === next.on && prev.w === next.w && prev.h === next.h && prev.pose === next.pose) return prev;
        return next;
      });
    };
    window.addEventListener("resize", h, { passive: true });
    return () => window.removeEventListener("resize", h);
  }, []);
  return st;
}

type Pose = ReturnType<typeof useTooSmall>["pose"];

/** The size the face is drawn at chases the real one with a little overshoot, so it settles like jelly. */
function useJelly(w: number, h: number) {
  const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const st = useRef({ x: w * 1.15, y: h * 0.85, vx: 0, vy: 0 });
  const [v, setV] = useState<[number, number]>(reduce ? [w, h] : [st.current.x, st.current.y]);
  useEffect(() => {
    if (reduce) return setV([w, h]);
    let raf = 0;
    const tick = () => {
      const s = st.current;
      s.vx = (s.vx + (w - s.x) * 0.13) * 0.8;
      s.vy = (s.vy + (h - s.y) * 0.13) * 0.8;
      s.x += s.vx;
      s.y += s.vy;
      if (Math.abs(w - s.x) + Math.abs(h - s.y) + Math.abs(s.vx) + Math.abs(s.vy) < 0.2) {
        Object.assign(s, { x: w, y: h, vx: 0, vy: 0 });
        setV([w, h]);
        return;
      }
      setV([s.x, s.y]);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [w, h, reduce]);
  return v;
}

const ART = { gum, snap, tall } as const;
// Width ÷ height each painting was made at.
const ART_RATIO = { gum: 900 / 600, snap: 900 / 333, tall: 600 / 900 } as const;
// How far a painting may stretch from its own shape before the window just crops it.
const MAX_STRETCH = 1.35;

/** His face, painted from the sketch for each shape, stretched to the window and wobbling when it changes. Past
 *  MAX_STRETCH it stops deforming: the face keeps that shape and the window crops it, centred. */
function Head({ w, h, pose }: { w: number; h: number; pose: Pose }) {
  const [jw, jh] = useJelly(w, h);
  const art = ART_RATIO[pose];
  const a = Math.min(art * MAX_STRETCH, Math.max(art / MAX_STRETCH, w / h));
  const [ew, eh] = w / h > a ? [w, w / a] : [h * a, h];
  return (
    <img
      src={ART[pose]}
      alt=""
      draggable={false}
      className="absolute max-w-none select-none object-fill"
      style={{ width: ew, height: eh, left: (w - ew) / 2, top: (h - eh) / 2, transform: `scale(${jw / w}, ${jh / h})` }}
    />
  );
}

export function TooSmall({ pose, w, h }: { pose: Pose; w: number; h: number }) {
  const { t } = useI18n();
  const fun = useFunMode();
  const line = pose === "snap" ? t("shell.tooSmall.snap") : pose === "tall" ? t("shell.tooSmall.tall") : t("shell.tooSmall.gum");
  return (
    <div className="too-small fixed inset-0 z-[200] overflow-hidden bg-background" role="alert">
      {fun && <Head w={w} h={h} pose={pose} />}
      <div className={fun ? "absolute inset-x-0 bottom-2 flex justify-center px-2" : "grid h-full place-items-center p-3"}>
        <div className="et-glass-popover max-w-[calc(100%-1rem)] rounded-[20px] px-4 py-2 text-center">
          <p className="browse-serif text-[14px] leading-tight text-foreground">{line}</p>
          {(!fun || h >= 260) && <p className="text-balance text-[11px] leading-tight text-muted-foreground">{t("shell.tooSmall.help")}</p>}
        </div>
      </div>
    </div>
  );
}

/** Self-contained subscriber so window resize events never re-render the App root. */
export const TooSmallHost = memo(function TooSmallHost({ disabled = false }: { disabled?: boolean }) {
  const small = useTooSmall();
  if (disabled || !small.on) return null;
  return <TooSmall pose={small.pose} w={small.w} h={small.h} />;
});
