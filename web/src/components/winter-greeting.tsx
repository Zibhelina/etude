import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from "react";
import { Check, Gift, RotateCcw, Snowflake, Sparkles } from "lucide-react";
import { toast } from "sonner";
import packUrl from "@/assets/winter/winter-gift-pack.webp";
import { leafOf } from "@/components/move-deck";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSkinFoilTilt, WinterSkinFx } from "@/components/winter-skin-fx";
import { api, type DeckNode } from "@/lib/api";
import { DECK_SKINS, getWinterSkinFx, skinUrl, type WinterSkinId } from "@/lib/deck-skins";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { playSound } from "@/lib/sounds";
import { markWinterGreetingSeen, shouldShowWinterGreeting, WINTER_GREETING_OPEN_EVENT } from "@/lib/winter";
import "./deck-skin.css";
import "./winter-greeting.css";

export function WinterGreetingHost({ enabled, autoOpen = true, initialOpen = false, onChanged }: {
  enabled: boolean;
  autoOpen?: boolean;
  initialOpen?: boolean;
  onChanged?: () => void;
}) {
  const [session, setSession] = useState(initialOpen && enabled ? 1 : 0);
  const checked = useRef(initialOpen && enabled);
  const sawLanding = useRef(false);
  const autoOpenRef = useRef(autoOpen);
  autoOpenRef.current = autoOpen;
  const eligibility = useRef<Promise<boolean> | null>(null);
  const returnFocus = useRef<HTMLElement | null>(
    initialOpen && typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );

  function close() {
    markWinterGreetingSeen();
    setSession(0);
  }

  useEffect(() => {
    if (!enabled && session) close();
    if (!session && returnFocus.current) {
      if (enabled) returnFocus.current.focus({ preventScroll: true });
      returnFocus.current = null;
    }
  }, [enabled, session]);

  useEffect(() => {
    if (!enabled) return;
    function open() {
      checked.current = true;
      if (document.activeElement instanceof HTMLElement) returnFocus.current ??= document.activeElement;
      setSession((value) => value + 1);
    }
    window.addEventListener(WINTER_GREETING_OPEN_EVENT, open);
    if (!checked.current && new URLSearchParams(location.search).get("winter-card") === "1") open();
    return () => {
      window.removeEventListener(WINTER_GREETING_OPEN_EVENT, open);
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || checked.current) return;
    if (!autoOpen) {
      if (sawLanding.current) checked.current = true;
      return;
    }
    sawLanding.current = true;
    if (!shouldShowWinterGreeting()) {
      checked.current = true;
      return;
    }
    let cancelled = false;
    let timer: number | undefined;
    const disarm = () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", deferForLoad, { capture: true });
      window.removeEventListener("keydown", deferForLoad, { capture: true });
    };
    const deferForLoad = () => {
      cancelled = true;
      checked.current = true;
      disarm();
    };
    window.addEventListener("pointerdown", deferForLoad, { capture: true, once: true, passive: true });
    window.addEventListener("keydown", deferForLoad, { capture: true, once: true, passive: true });
    // Reuse the launch check across Strict Mode's effect remount.
    eligibility.current ??= api.onboarding().catch(() => null).then((setup) => !setup?.show);
    void eligibility.current.then((ready) => {
      if (cancelled || checked.current || !autoOpenRef.current) return;
      if (!ready) {
        checked.current = true;
        disarm();
        return;
      }
      timer = window.setTimeout(() => {
        disarm();
        if (cancelled || checked.current || !autoOpenRef.current) return;
        const active = document.activeElement;
        const editing = active instanceof HTMLElement
          && (active.isContentEditable || active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
        if (editing || document.querySelector('[role="dialog"], [role="alertdialog"]') || !shouldShowWinterGreeting()) {
          checked.current = true;
          return;
        }
        checked.current = true;
        if (active instanceof HTMLElement) returnFocus.current ??= active;
        setSession((value) => value + 1);
      }, 650);
    });
    return () => {
      cancelled = true;
      disarm();
    };
  }, [enabled, autoOpen]);

  if (!enabled || !session) return null;
  return <WinterGreetingModal key={session} onChanged={onChanged} onClose={close} />;
}

const motionQuery = () => typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
const reducedMotion = () => document.documentElement.dataset.reduceMotion === "on" || !!motionQuery()?.matches;

function subscribeMotion(notify: () => void) {
  const query = motionQuery();
  query?.addEventListener("change", notify);
  window.addEventListener("etude:reduce-motion", notify);
  return () => {
    query?.removeEventListener("change", notify);
    window.removeEventListener("etude:reduce-motion", notify);
  };
}

type Burst = (originXRatio: number, originYRatio: number, intensity: "big" | "micro" | "spark", accent?: string) => void;
type Shard = {
  x: number; y: number; vx: number; vy: number; size: number; spin: number;
  birth: number; life: number; color: string; streak: boolean;
};
type Ring = {
  x: number; y: number; birth: number; life: number; maxR: number; color: string; width: number;
};

function WinterBurstCanvas({ burst }: { burst: RefObject<Burst | null> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const root = document.documentElement;
    const flakes = Array.from({ length: 24 }, (_, i) => ({
      x: Math.random(), y: Math.random(), radius: 0.7 + (i % 4) * 0.27,
    }));
    const shards: Shard[] = [];
    const rings: Ring[] = [];
    const baseColors = ["#a1eaff", "#e8f5ff", "#ee2351", "#c5d8ea", "#ffffff", "#48bde6"];
    let width = 0, height = 0, frame = 0;

    const drawSpecks = () => {
      if (!width || !height) return;
      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = 0.68;
      ctx.fillStyle = root.classList.contains("dark") ? "#e0f6ff" : "#78a6c8";
      for (const flake of flakes) {
        ctx.beginPath();
        ctx.arc(flake.x * width, flake.y * height, flake.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const draw = (now: number) => {
      frame = 0;
      if (document.hidden) return;
      drawSpecks();
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        const age = (now - r.birth) / 1000;
        if (age < 0) continue;
        if (age >= r.life) {
          rings.splice(i, 1);
          continue;
        }
        const p = age / r.life;
        const eased = 1 - (1 - p) ** 3;
        ctx.save();
        ctx.globalAlpha = (1 - p) ** 1.6 * 0.75;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = Math.max(0.6, r.width * (1 - p));
        ctx.beginPath();
        ctx.arc(r.x, r.y, 12 + eased * r.maxR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      for (let i = shards.length - 1; i >= 0; i--) {
        const s = shards[i];
        const age = Math.max(0, now - s.birth) / 1000;
        if (age >= s.life) {
          shards.splice(i, 1);
          continue;
        }
        const drag = 1 - Math.min(0.45, age * 0.36);
        const px = s.x + s.vx * age * drag;
        const py = s.y + s.vy * age * drag + 310 * age ** 2;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(s.streak ? Math.atan2(s.vy + 620 * age, s.vx) : s.spin * age);
        ctx.globalAlpha = Math.min(1, (1 - age / s.life) * 2.4);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        if (s.streak) {
          ctx.moveTo(s.size * 1.4, 0);
          ctx.lineTo(0, s.size * 0.22);
          ctx.lineTo(-s.size * 1.4, 0);
          ctx.lineTo(0, -s.size * 0.22);
        } else {
          ctx.moveTo(0, -s.size);
          ctx.lineTo(s.size * 0.45, 0);
          ctx.lineTo(0, s.size);
          ctx.lineTo(-s.size * 0.45, 0);
        }
        ctx.fill();
        ctx.restore();
      }
      if (shards.length > 0 || rings.length > 0) {
        frame = requestAnimationFrame(draw);
      } else {
        if ("burst" in canvas.dataset) delete canvas.dataset.burst;
      }
    };

    const startLoop = () => {
      if (frame || document.hidden) return;
      frame = requestAnimationFrame(draw);
    };

    function resize() {
      if (!canvas || !ctx) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!frame) drawSpecks();
    }
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const theme = new MutationObserver(() => {
      if (!frame) drawSpecks();
    });
    theme.observe(root, { attributes: true, attributeFilter: ["class"] });

    const onVisibility = () => {
      if (document.hidden) {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      } else if (shards.length > 0 || rings.length > 0) {
        startLoop();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    burst.current = (x, y, intensity, accent) => {
      const ox = width * x;
      const oy = height * y;
      const birth = performance.now();
      canvas.dataset.burst = "";
      if (intensity === "spark") {
        for (let i = 0; i < 4; i++) {
          const angle = -Math.PI * 0.85 + Math.random() * Math.PI * 0.7;
          const speed = 70 + Math.random() * 140;
          shards.push({
            x: ox, y: oy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 40,
            size: 2.2 + Math.random() * 2.2, spin: (Math.random() - 0.5) * 16,
            birth, life: 0.36 + Math.random() * 0.2,
            color: i % 2 === 0 ? "#ffffff" : (accent ?? "#82f3ff"), streak: true,
          });
        }
        startLoop();
        return;
      }
      const big = intensity === "big";
      const count = big ? 84 : 24;
      const palette = accent ? [accent, "#ffffff", "#c8f4ff", accent, "#eef9ff"] : baseColors;
      for (let i = 0; i < count; i++) {
        const angle = (i + Math.random()) * Math.PI * 2 / count;
        const speed = (0.35 + Math.random() * 0.72) * (big ? 580 : 280);
        const streak = i % 3 === 0;
        shards.push({
          x: ox, y: oy, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - (big ? 150 : 90),
          size: (big ? (streak ? 10 : 7.5) : 4.6) * (0.45 + Math.random() * 0.6),
          spin: (Math.random() - 0.5) * 20,
          birth, life: (big ? 1.25 : 0.72) * (0.65 + Math.random() * 0.35),
          color: palette[i % palette.length], streak,
        });
      }
      if (big) {
        rings.push(
          { x: ox, y: oy, birth, life: 0.58, maxR: Math.max(width, height) * 0.44, color: "#aef7ff", width: 3.2 },
          { x: ox, y: oy, birth: birth + 70, life: 0.74, maxR: Math.max(width, height) * 0.58, color: "#ff4873", width: 2 },
        );
      } else {
        rings.push({ x: ox, y: oy, birth, life: 0.48, maxR: 130, color: accent ?? "#9ce8ff", width: 2.2 });
      }
      startLoop();
    };

    return () => {
      burst.current = null;
      observer.disconnect();
      theme.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [burst]);
  return <canvas ref={ref} className="wg-snow" aria-hidden="true" />;
}

function GiftPack({ tearing, unwrap, onDragSpark }: {
  tearing: boolean; unwrap: () => void; onDragSpark: (clientX: number, clientY: number) => void;
}) {
  const { t } = useI18n();
  const tilt = useSkinFoilTilt(true);
  const start = useRef<number | null>(null);
  const lastSpark = useRef(0);
  return (
    <button type="button" className="winter-pack-stage" ref={tilt} disabled={tearing}
      aria-label={t("winter.greeting.unwrap")} onClick={unwrap}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = event.clientX;
      }}
      onPointerMove={(event) => {
        if (!event.isPrimary || start.current === null) return;
        const delta = event.clientX - start.current;
        const progress = Math.min(1, Math.abs(delta) / 52);
        event.currentTarget.style.setProperty("--tear-drag", progress.toFixed(3));
        const now = performance.now();
        if (now - lastSpark.current > 45 && Math.abs(delta) > 8) {
          lastSpark.current = now;
          onDragSpark(event.clientX, event.clientY);
        }
        if (Math.abs(delta) <= 48) return;
        start.current = null;
        event.currentTarget.style.removeProperty("--tear-drag");
        unwrap();
      }}
      onLostPointerCapture={(event) => {
        start.current = null;
        event.currentTarget.style.removeProperty("--tear-drag");
      }}>
      <svg className="wg-engraving" aria-hidden="true" viewBox="-300 -160 600 320" fill="none" stroke="currentColor">
        <circle r="150" strokeDasharray="1 5" />
        {[0, 180].map((angle) => (
          <g key={angle} transform={`rotate(${angle})`}>
            <path d="M0 0H258m-124 0 34-34h32l36-36m-102 70 34 34h32l36 36M0 0l134-98h30l40-40M0 0l134 98h30l40 40" />
            <path d="M180 0l20-20m-20 20 20 20m-5-20 11-11M195 0l11 11M158-98v-15l20-20M158 98v15l20 20" />
            <path d="M156 0l8-5 8 5-8 5zM222 0l5-3 5 3-5 3zM128-98l6-6 6 6-6 6zM128 98l6-6 6 6-6 6z" />
            <path fill="currentColor" d="M262-8q0 8 9 8-9 0-9 8 0-8-9-8 9 0 9-8Z" />
          </g>
        ))}
      </svg>
      <span className="wg-pack">
        <span className="wg-pack-body"><img src={packUrl} alt="" draggable={false} /></span>
        <span className="wg-pack-top"><img src={packUrl} alt="" draggable={false} /></span>
        <span className="wg-seam"><span className="wg-seam-glint" /></span>
      </span>
    </button>
  );
}

type Phase = "sealed" | "tearing" | "revealed";

function WinterGreetingModal({ onClose, onChanged }: { onClose: () => void; onChanged?: () => void }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("sealed");
  const [activeId, setActiveId] = useState<WinterSkinId>(DECK_SKINS.winter[0]);
  const [decks, setDecks] = useState<DeckNode[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [selectedDeck, setSelectedDeck] = useState("");
  const [saving, setSaving] = useState(false);
  const [dressed, setDressed] = useState(new Set<number>());
  const burst = useRef<Burst | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const scene = useRef<HTMLDivElement>(null);
  const heroTilt = useSkinFoilTilt(true);
  const reduced = useSyncExternalStore(subscribeMotion, reducedMotion);
  const revealed = phase === "revealed";
  const skin = "skin:" + activeId;
  const activeFx = getWinterSkinFx(skin);
  const equipped = decks?.find((d) => d.name === selectedDeck)?.config.skin === skin;
  const inUse = new Set(decks?.map((d) => d.config.skin));

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api.decks(false, { signal }).then((items) => {
      if (signal.aborted) return;
      const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
      const active = items.filter((d) => !d.archived).sort((a, b) =>
        Number(b.depth === 0) - Number(a.depth === 0) || collator.compare(a.name, b.name));
      setDecks(active);
      setSelectedDeck(active[0]?.name ?? "");
    }).catch(() => {
      if (!signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    scene.current?.focus({ preventScroll: true });
  }, [revealed]);

  function unwrap() {
    if (phase !== "sealed") return;
    [0, 2, 4].forEach((step, i) => playSound("tick", { step, delay: i * 85 }));
    playSound("done", { delay: 280 });
    if (reduced) return setPhase("revealed");
    burst.current?.(0.5, 0.44, "big");
    setPhase("tearing");
    timer.current = window.setTimeout(() => setPhase("revealed"), 460);
  }

  async function equip() {
    if (saving || equipped || !selectedDeck) return;
    setSaving(true);
    try {
      const updated = await api.updateDeck(selectedDeck, { skin });
      setDecks((current) => current?.map((deck) => deck.id === updated.id ? { ...deck, config: updated.config } : deck) ?? null);
      setDressed((current) => new Set(current).add(updated.id));
      onChanged?.();
      if (scene.current) {
        playSound("tick", { step: 3, gain: 0.7 });
        playSound("done", { delay: 80 });
        burst.current?.(0.32, 0.52, "micro", activeFx?.accent);
        toast.success(t("winter.greeting.success"), { duration: 1800 });
      }
    } catch {
      toast.error(t("settings.common.couldNotSave"));
    } finally {
      setSaving(false);
    }
  }

  function dragSpark(clientX: number, clientY: number) {
    const box = scene.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height || reduced) return;
    burst.current?.((clientX - box.left) / box.width, (clientY - box.top) / box.height, "spark", "#88f4ff");
  }

  const sceneStyle = revealed && activeFx
    ? ({ "--wg-aura": activeFx.accent, "--wg-aura2": activeFx.sheen } as CSSProperties)
    : undefined;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="winter-greeting-dialog max-w-[780px]" onOpenAutoFocus={(event) => {
        event.preventDefault();
        scene.current?.focus({ preventScroll: true });
      }}>
        <div className="wg-scene" data-phase={phase} style={sceneStyle} tabIndex={-1} ref={scene}>
          {!reduced && <WinterBurstCanvas burst={burst} />}
          <header className="wg-header">
            <div className="wg-badges">
              <span className="wg-badge">
                <Snowflake size={14} />{t(revealed ? "winter.greeting.unlockedBadge" : "winter.greeting.badge")}
              </span>
              {revealed && dressed.size > 0 && (
                <span className="wg-badge wg-count" role="status"><Check size={14} />{t("winter.greeting.dressedCount", { count: dressed.size })}</span>
              )}
            </div>
            <DialogTitle className="wg-title">{t("winter.greeting.title")}</DialogTitle>
            <DialogDescription className={revealed ? "sr-only" : "wg-subtitle"}>
              {t(revealed ? "winter.greeting.unlockedBadge" : "winter.greeting.subtitle")}
            </DialogDescription>
          </header>

          {!revealed ? (
            <>
              <GiftPack tearing={phase === "tearing"} unwrap={unwrap} onDragSpark={dragSpark} />
              <div className="wg-actions">
                <Button className="wg-primary" size="lg" onClick={unwrap} disabled={phase === "tearing"}>
                  <Gift />{t("winter.greeting.unwrap")}
                </Button>
                <Button variant="ghost" onClick={onClose}>{t("winter.greeting.later")}</Button>
              </div>
            </>
          ) : (
            <>
              <div className="wg-showcase">
                <figure className="wg-spotlight">
                  <div className="wg-hero-stage" ref={heroTilt}>
                    <div key={activeId} className="wg-turn">
                      <div className="skin-face">
                        <img src={skinUrl(skin)} alt="" draggable={false} />
                        <WinterSkinFx key={activeId} skin={skin} mode="preview" />
                      </div>
                    </div>
                  </div>
                  <figcaption aria-live="polite">
                    <strong>{t("decks.skin.art." + activeId)}</strong>
                    <span>{t("decks.skin.winterEvent")}</span>
                  </figcaption>
                </figure>

                <div className="wg-collection">
                  <div className="wg-grid">
                    {DECK_SKINS.winter.map((id, i) => {
                      const value = "skin:" + id;
                      const label = t("decks.skin.art." + id);
                      return (
                        <button type="button" key={id} className="wg-thumb" style={{ animationDelay: i * 55 + "ms" }}
                          aria-label={label} title={label} aria-pressed={activeId === id}
                          aria-description={inUse.has(value) ? t("winter.greeting.equipped") : undefined}
                          onClick={() => {
                            if (activeId === id) return;
                            setActiveId(id);
                            playSound("tick", { step: i, gain: 0.55 });
                            if (!reduced) burst.current?.(0.24, 0.5, "micro", getWinterSkinFx(value)?.accent);
                          }}>
                          <span className="skin-face">
                            <img src={skinUrl(value)} alt="" draggable={false} />
                            <WinterSkinFx skin={value} mode="thumb" />
                          </span>
                          {inUse.has(value) && <span className="wg-check"><Check size={12} strokeWidth={3} /></span>}
                        </button>
                      );
                    })}
                  </div>

                  <div className="wg-equip">
                    {failed ? (
                      <>
                        <span>{t("winter.greeting.loadError")}</span>
                        <Button variant="outline" size="sm" onClick={() => {
                          setFailed(false);
                          setAttempt((n) => n + 1);
                        }}>{t("settings.common.tryAgain")}</Button>
                      </>
                    ) : !decks ? (
                      <span role="status">{t("decks.finder.loadingDecks")}</span>
                    ) : decks.length === 0 ? (
                      <>
                        <span>{t("winter.greeting.noDecksHint")}</span>
                        <Button variant="outline" size="sm" onClick={() => {
                          onClose();
                          navigate("/decks");
                        }}>{t("winter.greeting.explore")}</Button>
                      </>
                    ) : (
                      <>
                        <Select value={selectedDeck} onValueChange={setSelectedDeck} disabled={saving}>
                          <SelectTrigger aria-label={t("compose.choose")}><SelectValue /></SelectTrigger>
                          <SelectContent position="popper" className="wg-options">
                            {decks.map((deck) => (
                              <SelectItem key={deck.id} value={deck.name}>
                                {deck.depth === 0 ? leafOf(deck.name) : deck.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button className={equipped ? "wg-equipped" : "wg-primary"} disabled={saving || equipped} onClick={equip}>
                          {equipped ? <Check /> : <Sparkles />}{t(equipped ? "winter.greeting.equipped" : "winter.greeting.equip")}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <footer className="wg-footer">
                <Button variant="ghost" disabled={saving} onClick={() => setPhase("sealed")}>
                  <RotateCcw />{t("winter.greeting.replay")}
                </Button>
                <Button className="wg-done" onClick={onClose}>{t("winter.greeting.done")}</Button>
              </footer>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
