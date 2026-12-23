// Who you're talking to in Ask: the round picture of an agent profile, the coin-flip cycler, and the switcher that
// opens from it (the side panel's header and the mini chat). Picking another profile starts a new chat with it.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Settings2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandGroup, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Logo } from "@/components/logo";
import { useMinimiFace } from "@/lib/minimi-face";
import { useFunMode } from "@/lib/fun";
import { EtudeImg } from "@/lib/local-url";
import { navigate } from "@/lib/router";
import { coinCycleProfiles, mediaUrl, MINIMI_PROFILE_ID, useAgentProfiles, type ProfileView } from "@/lib/agent-profiles";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { agentProfileNote } from "@/lib/agent-profile-note";

/** Settings → AI → Agents. */
export function openAgentSettings() {
  navigate("/settings#ai-agents", { top: true });
}

/** Display name for an agent profile: hides the legacy "Minimi" name while Minimi is retired. */
export const displayProfileName = (p: Pick<ProfileView, "id" | "name">) => (p.id === MINIMI_PROFILE_ID && p.name === "Minimi" ? "Etudex" : p.name);

/** A profile's round picture: Etude's Origami Tsuru mark for the default profile, a picture from the media, or the name's first letter. */
export const AgentAvatar = memo(function AgentAvatar({ profile, size = 34, className, mark = true }: { profile: Pick<ProfileView, "id" | "name" | "avatar">; size?: number; className?: string; mark?: boolean }) {
  const box = cn("shrink-0 rounded-full", className);
  const style = { width: size, height: size };
  const marker = mark ? profile.id : undefined;
  if (profile.avatar === "minimi")
    return (
      <span data-agent-avatar={marker} className={cn(box, "grid place-items-center")} style={style}>
        <Logo className="size-[92%]" />
      </span>
    );
  if (profile.avatar) return <EtudeImg src={mediaUrl(profile.avatar)} alt="" data-agent-avatar={marker} draggable={false} className={cn(box, "bg-muted object-cover shadow-[inset_0_0_0_1px_var(--border)]")} style={style} />;
  return (
    <span data-agent-avatar={marker} aria-hidden="true" className={cn(box, "grid place-items-center bg-muted font-semibold text-foreground shadow-[inset_0_0_0_1px_var(--border)] select-none")} style={{ ...style, fontSize: size * 0.44 }}>
      {[...profile.name.trim()][0]?.toUpperCase() ?? "?"}
    </span>
  );
});

/**
 * Round profile coin on an empty chat: clicking flips it like a coin to the next available agent in a circular
 * list (wrapping back to the start). When only one agent is available, it spins a full 360° and lands on itself.
 */
export const AgentCoin = memo(function AgentCoin({
  profile,
  onPick,
  onFlipChange,
  size = 72,
  avatarClassName,
  disabled,
}: {
  profile: ProfileView;
  onPick?: (id: string) => void;
  /** True while a flip is in flight (lets EmptyState finish a flip before swapping to a banner). */
  onFlipChange?: (flipping: boolean) => void;
  size?: number;
  avatarClassName?: string;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const { profiles } = useAgentProfiles();
  const cycle = useMemo(() => coinCycleProfiles(profiles), [profiles]);
  const [activeSide, setActiveSide] = useState<0 | 1>(0);
  const [faces, setFaces] = useState<[ProfileView, ProfileView]>([profile, profile]);
  const [settleSeq, setSettleSeq] = useState(0);
  const facesRef = useRef<[ProfileView, ProfileView]>(faces);
  const setFacesSynced = (updater: (prev: [ProfileView, ProfileView]) => [ProfileView, ProfileView]) => {
    const next = updater(facesRef.current);
    if (next === facesRef.current) return;
    facesRef.current = next;
    setFaces(next);
  };
  const btnRef = useRef<HTMLButtonElement>(null);
  const tiltRef = useRef<HTMLSpanElement>(null);
  const rotorRef = useRef<HTMLSpanElement>(null);
  const angleRef = useRef(0);
  const targetRef = useRef(0);
  const targetSlotRef = useRef(0);
  const velRef = useRef(0);
  const flipRafRef = useRef(0);
  const flippingRef = useRef(false);
  const pendingProfileIdRef = useRef<string | null>(null);
  const deferredFaceRef = useRef<{ side: 0 | 1; swapAt: number; profile: ProfileView } | null>(null);
  const onFlipChangeRef = useRef(onFlipChange);
  onFlipChangeRef.current = onFlipChange;

  // Keep the target face synced when the profile changes externally (switcher dropdown or tab switch).
  useEffect(() => {
    if (pendingProfileIdRef.current === profile.id) {
      pendingProfileIdRef.current = null;
    } else if (!flippingRef.current) {
      pendingProfileIdRef.current = null;
    }
    if (pendingProfileIdRef.current && pendingProfileIdRef.current !== profile.id) return;
    if (deferredFaceRef.current) return;
    setFacesSynced((prev) => {
      const cur = prev[activeSide];
      if (cur.id === profile.id && cur.avatar === profile.avatar && cur.name === profile.name) return prev;
      const next: [ProfileView, ProfileView] = [...prev] as [ProfileView, ProfileView];
      next[activeSide] = profile;
      return next;
    });
  }, [profile, activeSide, settleSeq]);

  useEffect(() => () => {
    if (flipRafRef.current) cancelAnimationFrame(flipRafRef.current);
    if (flippingRef.current) {
      flippingRef.current = false;
      onFlipChangeRef.current?.(false);
    }
  }, []);

  // Subtle 3D tilt toward the cursor relative to the coin's center, smoothly falling off with distance.
  useEffect(() => {
    if (disabled || typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let lastX = 0;
    let lastY = 0;
    let tilted = false;
    const reset = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      if (tilted && tiltRef.current) {
        tiltRef.current.style.transform = "";
        tilted = false;
      }
    };
    const update = () => {
      raf = 0;
      const btn = btnRef.current;
      const tilt = tiltRef.current;
      if (!btn || !tilt) return;
      const rect = btn.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = lastX - cx;
      const dy = lastY - cy;
      const dist = Math.hypot(dx, dy);
      const r = rect.width / 2;
      const maxRange = 160;
      if (dist >= maxRange) {
        if (tilted) {
          tilt.style.transform = "";
          tilted = false;
        }
        return;
      }
      let nx: number;
      let ny: number;
      if (dist <= r) {
        nx = dx / r;
        ny = dy / r;
      } else {
        const falloff = Math.pow(1 - (dist - r) / (maxRange - r), 1.6);
        nx = (dx / dist) * falloff;
        ny = (dy / dist) * falloff;
      }
      const ry = (nx * 9).toFixed(2);
      const rx = (-ny * 6).toFixed(2);
      tilt.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
      tilted = true;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      lastX = e.clientX;
      lastY = e.clientY;
      if (!raf) raf = requestAnimationFrame(update);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", reset);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", reset);
      window.removeEventListener("blur", reset);
      reset();
    };
  }, [disabled]);

  const pickNextInCycle = (baseId: string) => {
    if (!cycle.length) return null;
    const idx = cycle.findIndex((p) => p.id === baseId);
    const candidate = cycle[(idx + 1) % cycle.length];
    return candidate && candidate.id !== baseId ? candidate : null;
  };

  const nextProfile = useMemo(() => {
    if (!cycle.length) return null;
    const idx = cycle.findIndex((p) => p.id === profile.id);
    const candidate = cycle[(idx + 1) % cycle.length];
    return candidate && candidate.id !== profile.id ? candidate : null;
  }, [cycle, profile.id]);

  const startSpin = (newSlot: number, kick: boolean) => {
    targetSlotRef.current = newSlot;
    targetRef.current = newSlot * 180;
    if (kick && velRef.current < 480) velRef.current = 480;
    if (!flippingRef.current) {
      flippingRef.current = true;
      onFlipChangeRef.current?.(true);
    }
    if (flipRafRef.current) return;
    let lastTs = 0;
    // Near-critically damped spring (zeta ~ 0.92): crisp turn without backward wobble on rapid clicks.
    const K = 320;
    const C = 33;
    const step = (ts: number) => {
      flipRafRef.current = 0;
      const dt = lastTs ? Math.min(Math.max((ts - lastTs) / 1000, 0), 0.05) : 1 / 60;
      lastTs = ts;
      // Sub-step so spring dynamics stay identical across 60Hz–240Hz displays.
      const subSteps = Math.max(1, Math.ceil(dt * 120));
      const h = dt / subSteps;
      let x = angleRef.current;
      let v = velRef.current;
      const target = targetRef.current;
      for (let i = 0; i < subSteps; i++) {
        v += (K * (target - x) - C * v) * h;
        x += v * h;
      }
      if (deferredFaceRef.current && x >= deferredFaceRef.current.swapAt) {
        const pendingFace = deferredFaceRef.current;
        deferredFaceRef.current = null;
        setFacesSynced((prev) => {
          const updated: [ProfileView, ProfileView] = [...prev] as [ProfileView, ProfileView];
          updated[pendingFace.side] = pendingFace.profile;
          return updated;
        });
      }
      if (Math.abs(target - x) < 0.35 && Math.abs(v) < 3) {
        if (deferredFaceRef.current) {
          const pendingFace = deferredFaceRef.current;
          deferredFaceRef.current = null;
          setFacesSynced((prev) => {
            const updated: [ProfileView, ProfileView] = [...prev] as [ProfileView, ProfileView];
            updated[pendingFace.side] = pendingFace.profile;
            return updated;
          });
        }
        // Normalize settled angle to 0° or 180° so rapid flips never accumulate huge transforms.
        const settledSlot = ((targetSlotRef.current % 2) + 2) % 2;
        const settled = settledSlot * 180;
        angleRef.current = settled;
        targetRef.current = settled;
        targetSlotRef.current = settledSlot;
        velRef.current = 0;
        pendingProfileIdRef.current = null;
        if (rotorRef.current) rotorRef.current.style.transform = `rotateY(${settled}deg)`;
        if (flippingRef.current) {
          flippingRef.current = false;
          onFlipChangeRef.current?.(false);
        }
        setSettleSeq((n) => n + 1);
        return;
      }
      angleRef.current = x;
      velRef.current = v;
      if (rotorRef.current) rotorRef.current.style.transform = `rotateY(${x.toFixed(2)}deg)`;
      flipRafRef.current = requestAnimationFrame(step);
    };
    flipRafRef.current = requestAnimationFrame(step);
  };

  const flip = () => {
    if (disabled) return;
    const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const baseId = pendingProfileIdRef.current ?? profile.id;
    const picked = pickNextInCycle(baseId);

    if (picked && onPick) {
      pendingProfileIdRef.current = picked.id;
      if (reduced) {
        if (flipRafRef.current) {
          cancelAnimationFrame(flipRafRef.current);
          flipRafRef.current = 0;
        }
        deferredFaceRef.current = null;
        const settled = activeSide * 180;
        angleRef.current = settled;
        targetRef.current = settled;
        targetSlotRef.current = activeSide;
        velRef.current = 0;
        if (rotorRef.current) rotorRef.current.style.transform = `rotateY(${settled}deg)`;
        if (flippingRef.current) {
          flippingRef.current = false;
          onFlipChangeRef.current?.(false);
        }
        setFacesSynced((prev) => {
          const updated: [ProfileView, ProfileView] = [...prev] as [ProfileView, ProfileView];
          updated[activeSide] = picked;
          return updated;
        });
        onPick(picked.id);
        return;
      }
      // Reuse the hidden face if it already holds the next profile so rapid clicks never duplicate the same
      // profile onto both faces; otherwise advance at least one half-turn, capped at +2 slots ahead.
      const curSlot = Math.floor((angleRef.current + 90) / 180);
      const facingSide: 0 | 1 = ((curSlot % 2) + 2) % 2 === 0 ? 0 : 1;
      const hiddenSide: 0 | 1 = facingSide === 0 ? 1 : 0;
      const wasFlipping = flippingRef.current;
      const nextSlot =
        facesRef.current[hiddenSide].id === picked.id
          ? curSlot + 1
          : Math.min(curSlot + 2, Math.max(curSlot + 1, targetSlotRef.current + 1));
      const targetSide: 0 | 1 = ((nextSlot % 2) + 2) % 2 === 0 ? 0 : 1;
      if (targetSide === facingSide) {
        // Wait until the visible face turns edge-on (past curSlot * 180 + 90°) before swapping it.
        deferredFaceRef.current = { side: targetSide, swapAt: curSlot * 180 + 90, profile: picked };
      } else {
        deferredFaceRef.current = null;
        setFacesSynced((prev) => {
          const updated: [ProfileView, ProfileView] = [...prev] as [ProfileView, ProfileView];
          if (!wasFlipping) updated[facingSide] = profile;
          updated[targetSide] = picked;
          return updated;
        });
      }
      setActiveSide(targetSide);
      startSpin(nextSlot, wasFlipping);
      onPick(picked.id);
    } else if (!reduced) {
      // Only one available agent: full 360° coin spin landing back on itself.
      deferredFaceRef.current = null;
      const curSlot = Math.floor((angleRef.current + 90) / 180);
      const nextSlot = curSlot + 2;
      const nextSide: 0 | 1 = ((nextSlot % 2) + 2) % 2 === 0 ? 0 : 1;
      setFacesSynced(() => [profile, profile]);
      setActiveSide(nextSide);
      startSpin(nextSlot, flippingRef.current);
    }
  };

  const label = nextProfile ? t("agent.switcher.changeAria", { name: displayProfileName(profile) }) : displayProfileName(profile);
  const title = nextProfile ? displayProfileName(nextProfile) : displayProfileName(profile);

  return (
    <button
      ref={btnRef}
      type="button"
      onClick={flip}
      disabled={disabled}
      aria-label={label}
      title={title}
      data-agent-coin={profile.id}
      className="agent-coin-btn relative shrink-0 cursor-pointer rounded-full outline-ring select-none focus-visible:outline-2 focus-visible:outline-offset-4 disabled:cursor-default disabled:opacity-60"
      style={{ width: size, height: size }}
    >
      <span ref={tiltRef} className="agent-coin-tilt block size-full">
        <span ref={rotorRef} className="agent-coin-rotor relative block size-full">
          <span className="agent-coin-face agent-coin-front" aria-hidden={activeSide !== 0 || undefined}>
            <AgentAvatar profile={faces[0]} size={size} className={avatarClassName} mark={activeSide === 0} />
          </span>
          <span className="agent-coin-core" aria-hidden="true" />
          <span className="agent-coin-face agent-coin-back" aria-hidden={activeSide !== 1 || undefined}>
            <AgentAvatar profile={faces[1]} size={size} className={avatarClassName} mark={activeSide === 1} />
          </span>
        </span>
      </span>
    </button>
  );
});

/** The avatar and name at the top of a chat; a click lists the profiles, and picking one starts a chat with it. */
export const AgentSwitcher = memo(function AgentSwitcher({ current, onPick, disabled, className, compact, avatar = true }: { current: ProfileView; onPick(id: string): void; disabled?: boolean; className?: string; compact?: boolean; avatar?: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // No row is highlighted until the pointer or the arrow keys move: the current one is marked by its colour only.
  const [moved, setMoved] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const { profiles } = useAgentProfiles();
  return (
    <Popover open={open} onOpenChange={(o) => (setOpen(o), setMoved(false))}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={t("agent.switcher.changeAria", { name: displayProfileName(current) })}
          data-agent-switcher
          data-bare={avatar ? undefined : ""}
          className={cn("mchat-round flex h-9 max-w-[11rem] min-w-0 shrink-0 items-center gap-1.5 rounded-full pr-2.5 text-sm font-semibold transition-colors outline-ring focus-visible:outline-2 disabled:opacity-60 data-[state=open]:bg-accent", avatar ? "pl-1" : "pl-3", className)}
        >
          {avatar && <AgentAvatar profile={current} size={28} />}
          {(!compact || !avatar) && <span className="truncate">{displayProfileName(current)}</span>}
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        className="et-liquid-morph-popover w-[min(17rem,calc(100vw-1.5rem))] overflow-hidden rounded-[18px] p-0"
        data-agent-switcher-list
        // The arrow keys and Enter work at once: focus goes to the list, not the popover around it.
        onOpenAutoFocus={(e) => (e.preventDefault(), list.current?.focus())}
      >
        <Command ref={list} tabIndex={-1} loop onPointerMove={() => setMoved(true)} onKeyDown={() => setMoved(true)} className={cn("outline-none", !moved && "[&_[cmdk-item][data-selected=true]]:bg-transparent")}>
          <CommandList className="max-h-80">
            <CommandGroup heading="Talk to">
              {profiles.map((p) => {
                const on = p.id === current.id;
                return (
                  <CommandItem
                    key={p.id}
                    value={p.id}
                    disabled={!p.available}
                    data-profile={p.id}
                    aria-current={on ? "true" : undefined}
                    onSelect={() => {
                      setOpen(false);
                      if (!on) onPick(p.id);
                    }}
                    className="gap-2.5 py-1.5"
                  >
                    <AgentAvatar profile={p} size={26} className={cn(!p.available && "opacity-50")} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={cn("truncate text-sm", on ? "font-semibold text-highlight" : "text-foreground", !p.available && "text-muted-foreground")}>{displayProfileName(p)}</span>
                      {!p.available && p.note && <span className="truncate text-[11.5px] leading-tight text-muted-foreground">{agentProfileNote(p.note, t)}</span>}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup>
              <CommandItem
                value="edit-agents"
                onSelect={() => {
                  setOpen(false);
                  openAgentSettings();
                }}
                className="gap-2.5 text-muted-foreground"
              >
                <Settings2 className="size-4" />
                {t("settings.agents.editAgents")}
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
});
