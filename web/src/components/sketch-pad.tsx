// Phone scratchpad: ink drawn over the card, with pinch zoom. Strokes live in "unzoomed viewport" coordinates,
// so the same ink follows the card when it is zoomed and stays put after the zoom resets.
import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, Pencil, Trash2, Undo2, X } from "lucide-react";
import { fmtFixed, useI18n } from "@/lib/i18n";
import { THEME_EVENT } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Pt = { x: number; y: number };
/** The ink by name, not value: a drawing keeps to the theme when it changes. */
const INKS = [
  { id: "oru", token: "--oru", label: "study.sketch.ink.oru" },
  { id: "text", token: "--foreground", label: "study.sketch.ink.text" },
  { id: "red", token: "--again", label: "study.sketch.ink.red" },
  { id: "blue", token: "--easy", label: "study.sketch.ink.blue" },
] as const;
type Ink = (typeof INKS)[number]["id"];
const WIDTHS = [
  { w: 2, label: "card.draw.thin" },
  { w: 3, label: "card.draw.medium" },
  { w: 6, label: "card.draw.thick" },
] as const;
type Stroke = { pts: Pt[]; w: number; ink: Ink };
export type View = { s: number; x: number; y: number };
const ID: View = { s: 1, x: 0, y: 0 };

function sketchInk(ink: Ink): string {
  const css = getComputedStyle(document.documentElement);
  const token = INKS.find((i) => i.id === ink)!.token;
  return css.getPropertyValue(token).trim() || css.getPropertyValue("--foreground").trim();
}

export function useSketch(resetKey: unknown) {
  const [on, setOn] = useState(false);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [ink, setInk] = useState<Ink>("oru");
  const [width, setWidth] = useState<number>(3);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [past, setPast] = useState<Stroke[][]>([]);
  const [view, setView] = useState<View>(ID);
  useEffect(() => { setStrokes([]); setPast([]); setView(ID); setOn(false); }, [resetKey]);
  const commit = useCallback((next: Stroke[]) => { setPast((p) => [...p.slice(-50), strokes]); setStrokes(next); }, [strokes]);
  const undo = useCallback(() => setPast((p) => { if (!p.length) return p; setStrokes(p[p.length - 1]); return p.slice(0, -1); }), []);
  const exit = useCallback(() => { setOn(false); setView(ID); }, []);
  const clear = useCallback(() => { if (strokes.length) commit([]); }, [strokes, commit]);
  return { on, setOn, tool, setTool, ink, setInk, width, setWidth, clear, strokes, setStrokes, commit, undo, canUndo: past.length > 0, view, setView, exit };
}
export type Sketch = ReturnType<typeof useSketch>;

/** Transform for the content under the ink (origin = viewport top-left). */
export function sketchTransform(view: View, el: HTMLElement | null): React.CSSProperties {
  if (view.s === 1 && !view.x && !view.y) return {};
  // Untransformed position (getBoundingClientRect would include the zoom we're about to apply).
  const left = (el?.offsetLeft ?? 0) - window.scrollX, top = (el?.offsetTop ?? 0) - window.scrollY;
  // translate(x,y) scale(s) about the viewport origin, expressed for an element that starts at left/top.
  return { transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, transformOrigin: `${-left}px ${-top}px` };
}

export function SketchLayer({ sk }: { sk: Sketch }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const live = useRef<Stroke | null>(null);
  const ptrs = useRef(new Map<number, Pt>());
  const pinch = useRef<{ d: number; c: Pt; v: View } | null>(null);
  const [badge, setBadge] = useState(false);
  const badgeT = useRef<number>(0);

  const draw = useCallback(() => {
    const c = cv.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth, h = window.innerHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
    const { s, x, y } = sk.view;
    g.setTransform(dpr * s, 0, 0, dpr * s, dpr * x, dpr * y);
    g.lineCap = "round"; g.lineJoin = "round";
    const inks = new Map<Ink, string>();
    for (const st of live.current ? [...sk.strokes, live.current] : sk.strokes) {
      if (!inks.has(st.ink)) inks.set(st.ink, sketchInk(st.ink));
      g.strokeStyle = inks.get(st.ink)!; g.lineWidth = st.w; g.beginPath();
      st.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      if (st.pts.length === 1) g.lineTo(st.pts[0].x + 0.01, st.pts[0].y);
      g.stroke();
    }
  }, [sk.strokes, sk.view]);
  useEffect(() => { draw(); }, [draw]);
  useEffect(() => { const r = () => draw(); window.addEventListener("resize", r); window.addEventListener(THEME_EVENT, r); return () => { window.removeEventListener("resize", r); window.removeEventListener(THEME_EVENT, r); }; }, [draw]);
  // No page scroll while drawing; the card would slide under the ink.
  useEffect(() => {
    if (!sk.on) return;
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [sk.on]);

  const toContent = (p: Pt): Pt => ({ x: (p.x - sk.view.x) / sk.view.s, y: (p.y - sk.view.y) / sk.view.s });
  const eraseAt = (p: Pt) => {
    const r = 14 / sk.view.s;
    const keep = sk.strokes.filter((st) => !st.pts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < r));
    if (keep.length !== sk.strokes.length) sk.commit(keep);
  };
  const showBadge = () => { setBadge(true); clearTimeout(badgeT.current); badgeT.current = window.setTimeout(() => setBadge(false), 1000); };

  const down = (e: React.PointerEvent) => {
    e.preventDefault(); (e.target as Element).setPointerCapture(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) {
      live.current = null; draw(); // a second finger turns the stroke into a pinch
      const [a, b] = [...ptrs.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v: sk.view };
      return;
    }
    if (ptrs.current.size > 2) return;
    const p = toContent({ x: e.clientX, y: e.clientY });
    if (sk.tool === "eraser") eraseAt(p);
    else { live.current = { pts: [p], w: sk.width / Math.max(1, sk.view.s * 0.8), ink: sk.ink }; draw(); }
  };
  const move = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId)) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && ptrs.current.size >= 2) {
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const p0 = pinch.current, s = Math.min(4, Math.max(1, p0.v.s * (d / p0.d)));
      // keep the content point under the starting centre under the current centre
      const cx = (p0.c.x - p0.v.x) / p0.v.s, cy = (p0.c.y - p0.v.y) / p0.v.s;
      let x = c.x - cx * s, y = c.y - cy * s;
      const W = window.innerWidth, H = window.innerHeight;
      x = Math.min(0, Math.max(W - W * s, x)); y = Math.min(0, Math.max(H - H * s, y));
      sk.setView(s === 1 ? ID : { s, x, y }); showBadge();
      return;
    }
    const p = toContent({ x: e.clientX, y: e.clientY });
    if (sk.tool === "eraser") return eraseAt(p);
    if (live.current) {
      const last = live.current.pts[live.current.pts.length - 1];
      if (Math.hypot(last.x - p.x, last.y - p.y) > 0.6 / sk.view.s) { live.current.pts.push(p); draw(); }
    }
  };
  const up = (e: React.PointerEvent) => {
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size < 2) pinch.current = null;
    if (ptrs.current.size === 0 && live.current) { const st = live.current; live.current = null; sk.commit([...sk.strokes, st]); }
  };

  return (
    <>
      <canvas
        ref={cv}
        aria-hidden={!sk.on}
        className={cn("fixed inset-0 z-[15] h-dvh w-screen", sk.on ? "touch-none" : "pointer-events-none")}
        style={{ width: "100vw", height: "100dvh" }}
        onPointerDown={sk.on ? down : undefined}
        onPointerMove={sk.on ? move : undefined}
        onPointerUp={sk.on ? up : undefined}
        onPointerCancel={sk.on ? up : undefined}
      />
      {sk.on && (
        <div className={cn("pointer-events-none fixed right-5 z-[16] rounded-full border-0 bg-popover px-3 py-1 text-xs font-semibold text-foreground shadow-sm transition-opacity duration-300", badge && sk.view.s > 1 ? "opacity-100" : "opacity-0")} style={{ bottom: "calc(5.5rem + env(safe-area-inset-bottom))" }}>
          {fmtFixed(sk.view.s, 1)}×
        </div>
      )}
    </>
  );
}

/** Footer while sketching: × on the left, the tools where Check was. The pen, pressed again, opens its inks and widths. */
export function SketchBar({ sk }: { sk: Sketch }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!bar.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); } };
    // Drawing on closes it too, and the first stroke isn't lost to it.
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  const pen = sk.tool === "pen";
  return (
    <>
      <button type="button" onClick={sk.exit} aria-label={t("editor.sketch.exitAria")} className="st-round shrink-0"><X className="size-5" /></button>
      <div ref={bar} className="st-sketch-bar" role="toolbar" aria-label={t("study.action.scratchpad")}>
        {open && (
          <div className="st-sketch-pop" role="group" aria-label={t("study.sketch.penOptions")}>
            <div role="radiogroup" aria-label={t("card.draw.color")}>
              {INKS.map((i) => (
                <button key={i.id} type="button" role="radio" aria-checked={sk.ink === i.id} aria-label={t(i.label)} onClick={() => sk.setInk(i.id)}>
                  <i style={{ background: `var(${i.token}, var(--foreground))` }} />
                </button>
              ))}
            </div>
            <span aria-hidden="true" />
            <div role="radiogroup" aria-label={t("study.sketch.width")}>
              {WIDTHS.map((w) => (
                <button key={w.w} type="button" role="radio" aria-checked={sk.width === w.w} aria-label={t(w.label)} onClick={() => sk.setWidth(w.w)}>
                  <b style={{ height: w.w }} />
                </button>
              ))}
            </div>
          </div>
        )}
        <button type="button" className="st-sketch-tool" aria-pressed={pen} aria-expanded={pen ? open : undefined} aria-label={t("editor.sketch.pen")} onClick={() => { if (pen) setOpen(!open); else sk.setTool("pen"); }}>
          <Pencil className="size-[18px]" strokeWidth={1.9} />
          {pen && <span>{t("editor.sketch.pen")}</span>}
          {pen && <i style={{ background: `var(${INKS.find((i) => i.id === sk.ink)!.token}, var(--foreground))` }} aria-hidden="true" />}
        </button>
        <button type="button" className="st-sketch-tool" aria-pressed={!pen} aria-label={t("editor.sketch.eraser")} onClick={() => { setOpen(false); sk.setTool("eraser"); }}>
          <Eraser className="size-[18px]" strokeWidth={1.9} />
          {!pen && <span>{t("editor.sketch.eraser")}</span>}
        </button>
        <button type="button" className="st-sketch-tool" onClick={sk.undo} disabled={!sk.canUndo} aria-label={t("editor.sketch.undoAria")}><Undo2 className="size-[18px]" strokeWidth={1.9} /></button>
        <button type="button" className="st-sketch-tool" onClick={sk.clear} disabled={!sk.strokes.length} aria-label={t("card.draw.clear")}><Trash2 className="size-[18px]" strokeWidth={1.9} /></button>
      </div>
    </>
  );
}
