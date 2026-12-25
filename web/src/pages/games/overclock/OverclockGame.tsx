// OVERCLOCK: route gold traces between gates, match the target waveforms, then dare to turn up the clock.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { BadgeCheck, ChevronLeft, ChevronRight, Play, Square, Undo2 } from "lucide-react";
import capsuleUrl from "@/assets/games/overclock/capsule.webp";
import dialUrl from "@/assets/games/overclock/dial-overclock.webp";
import fuseUrl from "@/assets/games/overclock/fuse-blown.webp";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { getDailyChallengeInfo } from "../shared/daily";
import { GameHud, GameResultModal, GameStageShell } from "../shared/GameHud";
import { Spring1D, prefersReducedMotion } from "../shared/juice";
import { loadGameProgress, recordGameRun } from "../shared/scores";
import type { RunSharePayload } from "../shared/share-card";
import { gameAudio } from "../shared/sound";
import {
  CAMPAIGN, dailyContract, dieMatrix, endlessContract, gradeDesign, paretoBars, parseSolved, scoreDesign, type ParetoBar,
} from "./contracts";
import { BoardRenderer, SYMBOLS, backdropUrl, cellFromPoint, centerOf, sfx, type ReadMark } from "./renderer";
import {
  beginStroke, compile, endStroke, eraseAt, extendStroke, gateCount, measure, placeGate, readsCorrectly, stepsBetween, switchingPower, verify,
  type EditError, type Stroke, type Verdict,
} from "./sim";
import {
  COLS, EMPTY_DIE, HZ_STEPS, PERIOD, ROWS, SETUP_WINDOW, TOOLS, cellAt, cellX, cellY, createSay, inputPin, isPad, outputPin,
  type Contract, type DesignMetrics, type Die, type GateKind, type Hz, type OverclockMode, type Say, type Tool,
} from "./types";
import "./overclock.css";

/** Seconds per clock cycle on screen: slow enough to follow at 1 Hz, a blur at 64. */
const CYCLE_SECONDS: Readonly<Record<Hz, number>> = { 1: 0.42, 4: 0.26, 16: 0.14, 32: 0.095, 64: 0.062 };
const IDLE_SECONDS = 0.8;

interface Playback { readonly verdict: Verdict; readonly nodeOf: ReadonlyMap<number, number>; head: number; read: number; marks: ReadMark[][]; }
interface Result { readonly metrics: DesignMetrics; readonly score: number; readonly grade: string; readonly best: boolean; readonly bars: readonly ParetoBar[]; readonly matrix: readonly string[]; readonly clean: boolean; }
interface Fault { readonly cell: number; readonly skew: number; }

const isGate = (tool: Tool): tool is GateKind => tool !== "WIRE" && tool !== "ERASE";
const toolName = (tool: Tool, say: Say): string => (tool === "WIRE" ? say("wire") : tool === "ERASE" ? say("erase") : tool === "LATCH" ? say("latch") : tool);
const keepFocus = (e: { preventDefault: () => void }): void => e.preventDefault();

// ── Overclock dial ───────────────────────────────────────────────────────────

const dialAngle = (step: number): number => -120 + step * 60;

function OverclockDial({ hz, onChange, say }: { hz: Hz; onChange: (hz: Hz) => void; say: Say }) {
  const step = HZ_STEPS.indexOf(hz);
  const imageRef = useRef<HTMLImageElement>(null);
  const springRef = useRef<Spring1D | null>(null);
  const frameRef = useRef(0);
  const draggingRef = useRef(false);

  const spin = useCallback((target: number) => {
    const spring = (springRef.current ??= new Spring1D(target, 210, 13));
    spring.setTarget(target);
    if (prefersReducedMotion()) spring.snap(target);
    cancelAnimationFrame(frameRef.current);
    let before = performance.now();
    const tick = (now: number): void => {
      spring.step((now - before) / 1000);
      before = now;
      if (imageRef.current) imageRef.current.style.transform = `rotate(${spring.value}deg)`;
      if (!spring.isSettled(0.05)) frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
  }, []);
  useEffect(() => { spin(dialAngle(step)); }, [spin, step]);
  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

  const turnTo = (next: number): void => {
    const clamped = Math.max(0, Math.min(HZ_STEPS.length - 1, next));
    if (clamped !== step) onChange(HZ_STEPS[clamped]);
  };
  const follow = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - box.left - box.width / 2, dy = e.clientY - box.top - box.height / 2;
    if (Math.hypot(dx, dy) < 8) return;
    const angle = Math.max(-132, Math.min(132, (Math.atan2(dx, -dy) * 180) / Math.PI));
    spin(angle);
    turnTo(Math.round((angle + 120) / 60));
  };
  const release = (): void => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    spin(dialAngle(step));
  };
  const onKeyDown = (e: ReactKeyboardEvent): void => {
    const delta = e.key === "ArrowUp" || e.key === "ArrowRight" ? 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -1 : 0;
    if (!delta) return;
    e.preventDefault(); e.stopPropagation();
    turnTo(step + delta);
  };
  return (
    <div
      className="oc-dial" role="slider" tabIndex={0} aria-label={say("dial")} data-oc-dial={hz}
      aria-valuemin={1} aria-valuemax={64} aria-valuenow={hz} aria-valuetext={say("hertz", { n: hz })}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); draggingRef.current = true; follow(e); }}
      onPointerMove={(e) => { if (draggingRef.current) follow(e); }}
      onPointerUp={release} onPointerCancel={release} onKeyDown={onKeyDown}
    >
      {HZ_STEPS.map((value, i) => (
        <span key={value} className={cn("oc-dial-mark", i <= step && "is-lit", i === step && "is-now")} style={{ "--a": `${dialAngle(i)}deg` } as CSSProperties} aria-hidden="true">
          <i /><b>{value}</b>
        </span>
      ))}
      <img ref={imageRef} src={dialUrl} alt="" draggable={false} />
    </div>
  );
}

// ── Result extras ────────────────────────────────────────────────────────────

function ParetoHistogram({ bars, metrics, say }: { bars: readonly ParetoBar[]; metrics: DesignMetrics; say: Say }) {
  const names = { gates: say("gates"), hz: say("maxHz"), power: say("power") };
  const values = { gates: String(metrics.gates), hz: say("hertz", { n: metrics.hz }), power: say("milliwatts", { n: metrics.power }) };
  return (
    <div className="oc-pareto" data-oc-pareto>
      <div className="oc-pareto-grid">
        {bars.map((bar) => (
          <figure key={bar.metric} role="img" aria-label={say("barLabel", { metric: names[bar.metric], value: values[bar.metric], n: bar.beats })}>
            <figcaption>{names[bar.metric]}</figcaption>
            <strong>{values[bar.metric]}</strong>
            <div className="oc-pareto-bars">
              {bar.bins.map((h, i) => <i key={i} className={cn(i === bar.you && "is-you")} style={{ height: `${Math.max(5, h * 100)}%` }} />)}
            </div>
            <div className="oc-pareto-axis"><span>{bar.labels[0]}</span><span>{bar.labels[1]}</span></div>
            <em>{say("better", { n: bar.beats })}</em>
          </figure>
        ))}
      </div>
      <p>{say("histogramNote")}</p>
    </div>
  );
}

// ── Game ─────────────────────────────────────────────────────────────────────

const loadSolved = () => parseSolved(loadGameProgress("overclock").meta?.solved);

function firstUnsolved(): number {
  const solved = loadSolved();
  let index = 1;
  while (solved[endlessContract(index).id]) index++;
  return index;
}

function Bench({ initialMode }: { initialMode: OverclockMode }) {
  const { t, fmtNumber } = useI18n();
  const say = useMemo(() => createSay(t), [t]);
  const [daily] = useState(() => getDailyChallengeInfo("overclock"));
  const [mode, setMode] = useState<OverclockMode>(initialMode);
  const [index, setIndex] = useState(firstUnsolved);
  const [solved, setSolved] = useState(loadSolved);
  const contract = useMemo<Contract>(() => (mode === "daily" ? dailyContract(daily.dateIso) : endlessContract(index)), [mode, index, daily.dateIso]);

  const [die, setDie] = useState<Die>(EMPTY_DIE);
  const [tool, setTool] = useState<Tool>(contract.parts[0]);
  const [hz, setHz] = useState<Hz>(1);
  const [running, setRunning] = useState(false);
  const [fuseBlown, setFuseBlown] = useState(false);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [cursor, setCursor] = useState(-1);

  const net = useMemo(() => compile(die, contract), [die, contract]);
  const idle = useMemo(() => verify(net, contract.truth, 1), [net, contract]);
  const nodeOf = useMemo(() => new Map([...net.nodes.map((n, i): [number, number] => [n.cell, i]), ...net.outs.map((node, o): [number, number] => [outputPin(contract, o), node])]), [net, contract]);
  const idleMarks = useMemo<ReadMark[][]>(() => contract.outputs.map((_, o) =>
    net.outs[o] < 0 ? [] : Array.from({ length: 1 << contract.inputs.length }, (_u, v) => (readsCorrectly(net, idle.sim, contract.truth, idle.vectors, v, o) ? "ok" : "bad"))), [net, idle, contract]);
  const power = useMemo(() => (net.nodes.length > net.inputCount ? switchingPower(net, PERIOD[1]) : 0), [net]);

  const stageRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<BoardRenderer | null>(null);
  const strokeRef = useRef<Stroke | null>(null);
  const playbackRef = useRef<Playback | null>(null);
  const faultRef = useRef<Fault | null>(null);
  const hoverRef = useRef(-1);
  const dieRef = useRef<Die>(EMPTY_DIE);
  const historyRef = useRef<Die[]>([]);
  const savedRef = useRef(new Map<string, Die>());
  const statsRef = useRef({ blown: 0, streak: 0, startedAt: performance.now() });
  const resultTimerRef = useRef(0);

  const halt = useCallback(() => {
    window.clearTimeout(resultTimerRef.current);
    resultTimerRef.current = 0;
    playbackRef.current = null;
    setRunning(false);
  }, []);
  const calm = useCallback(() => {
    faultRef.current = null;
    setFuseBlown(false);
    setMessage(null);
  }, []);
  const apply = useCallback((next: Die) => {
    if (next === dieRef.current) return;
    dieRef.current = next;
    setDie(next);
    halt();
    calm();
  }, [calm, halt]);
  const remember = (snapshot: Die): void => {
    if (historyRef.current.at(-1) !== snapshot) historyRef.current = [...historyRef.current.slice(-79), snapshot];
  };
  const undo = (): void => {
    let previous = historyRef.current.pop();
    while (previous && previous === dieRef.current) previous = historyRef.current.pop();
    if (!previous) return;
    apply(previous);
    sfx.erase();
  };
  const reject = (error: EditError): void => {
    setMessage({ text: say(error), bad: true });
    gameAudio.playError();
    haptic("warning");
  };

  // ── Contract changes ──
  const openContract = (nextMode: OverclockMode, nextIndex: number): void => {
    savedRef.current.set(contract.id, dieRef.current);
    const next = nextMode === "daily" ? dailyContract(daily.dateIso) : endlessContract(nextIndex);
    halt(); calm();
    strokeRef.current = null;
    historyRef.current = [];
    dieRef.current = savedRef.current.get(next.id) ?? EMPTY_DIE;
    statsRef.current = { ...statsRef.current, blown: 0, startedAt: performance.now() };
    setMode(nextMode); setIndex(nextIndex); setDie(dieRef.current); setHz(1); setResult(null); setCursor(-1);
    if (!isGate(tool) || !next.parts.includes(tool)) setTool(next.parts[0]);
  };

  // ── Running ──
  const start = useCallback((speed: Hz) => {
    const verdict = verify(net, contract.truth, speed);
    calm();
    gameAudio.unlock();
    if (verdict.status === "open") {
      setMessage({ text: say("open", { pin: contract.outputs[verdict.output] }), bad: true });
      gameAudio.playError();
      haptic("warning");
      return;
    }
    playbackRef.current = { verdict, nodeOf, head: 0, read: 0, marks: contract.outputs.map(() => []) };
    setRunning(true);
    haptic("medium");
  }, [calm, contract, net, nodeOf, say]);
  const toggleRun = (): void => { if (resultTimerRef.current) return; if (running) halt(); else start(hz); };
  const turnDial = (next: Hz): void => {
    setHz(next);
    sfx.detent(HZ_STEPS.indexOf(next));
    haptic("selection");
    if (running) start(next); else calm();
  };

  const finish = useCallback((verdict: Verdict) => {
    playbackRef.current = null;
    setRunning(false);
    const renderer = rendererRef.current;
    if (verdict.status === "mismatch") {
      setMessage({ text: say("mismatch", { pin: contract.outputs[verdict.output] }), bad: true });
      gameAudio.playError();
      haptic("warning");
      return;
    }
    if (verdict.status === "hazard") {
      const cell = net.nodes[verdict.culprit].cell;
      faultRef.current = { cell, skew: verdict.skew };
      statsRef.current.blown += 1;
      statsRef.current.streak = 0;
      setFuseBlown(true);
      setMessage({ text: verdict.skew > 0 ? say("hazard", { n: verdict.skew }) : say("hazardLate"), bad: true });
      renderer?.spark(cell);
      sfx.arc();
      haptic("error");
      return;
    }
    const metrics = measure(net, verdict.hz);
    const { blown, startedAt } = statsRef.current;
    const score = scoreDesign(contract, metrics, blown);
    const grade = gradeDesign(contract, metrics);
    const ledger = loadSolved();
    const before = ledger[contract.id];
    const best = !before || score > before.score;
    if (!before && blown === 0) statsRef.current.streak += 1;
    const nextLedger = best ? { ...ledger, [contract.id]: { ...metrics, score } } : ledger;
    recordGameRun("overclock", {
      score, grade, mode, streak: statsRef.current.streak, moves: metrics.gates, durationMs: performance.now() - startedAt,
      ...(mode === "daily" ? { dateIso: daily.dateIso } : {}), metaPatch: { solved: nextLedger },
    });
    setSolved(nextLedger);
    renderer?.celebrate(contract);
    gameAudio.playFanfare(mode === "daily" ? "daily" : best && before ? "highscore" : "win");
    haptic("success");
    const outcome: Result = { metrics, score, grade, best, bars: paretoBars(contract, metrics), matrix: dieMatrix(dieRef.current), clean: blown === 0 };
    resultTimerRef.current = window.setTimeout(() => { resultTimerRef.current = 0; setResult(outcome); }, 750);
  }, [contract, daily.dateIso, mode, net, say]);

  // ── Frame loop ──
  const viewRef = useRef({ contract, die, tool, cursor, idle, idleMarks, nodeOf, finish, demo: false });
  viewRef.current = { contract, die, tool, cursor, idle, idleMarks, nodeOf, finish, demo: contract.index === 1 && die.traces.length === 0 };

  useEffect(() => {
    const canvas = canvasRef.current, board = boardRef.current, stage = stageRef.current;
    if (!canvas || !board || !stage) return;
    const renderer = new BoardRenderer(canvas, board);
    rendererRef.current = renderer;
    const fit = (): void => renderer.resize(stage.clientWidth, stage.clientHeight);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    let frame = 0, before = performance.now(), idleClock = 0;

    const loop = (now: number): void => {
      frame = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - before) / 1000);
      before = now;
      const view = viewRef.current;
      const play = playbackRef.current;
      const verdict = play?.verdict ?? view.idle;
      const nodes = play?.nodeOf ?? view.nodeOf;
      const { sim, vectors, visible } = verdict;
      const failed = verdict.status !== "pass";
      let head: number;
      if (play) {
        const settle = (sim.latency + SETUP_WINDOW) / sim.period;
        play.head += dt / CYCLE_SECONDS[verdict.hz];
        // A fault that only shows in the hidden burn-in: cut straight to the transition that causes it.
        if (failed && verdict.cycle >= visible && play.head >= visible) play.head = Math.max(play.head, verdict.cycle - 2);
        const stop = (failed ? verdict.cycle : visible - 1) + settle;
        while (play.read < vectors.length && play.read + settle <= Math.min(play.head, stop)) {
          const k = play.read++;
          play.marks.forEach((row, o) => {
            row[vectors[k]] = failed && k === verdict.cycle && o === verdict.output ? "bad" : "ok";
          });
          if (k < visible && k !== verdict.cycle) sfx.clock(k, verdict.hz);
        }
        head = Math.min(play.head, stop);
        if (play.head >= stop) view.finish(verdict);
      } else {
        idleClock += dt / IDLE_SECONDS;
        head = idleClock % (1 << view.contract.inputs.length);
      }
      const row = Math.min(sim.frames - 1, Math.floor(head * sim.period)) * sim.nodeCount;
      renderer.draw({
        contract: view.contract, die: view.die, tool: view.tool, cursor: view.cursor, hover: hoverRef.current, demo: view.demo,
        strokePath: strokeRef.current?.path ?? null,
        high: (cell) => { const node = nodes.get(cell) ?? -1; return node >= 0 && sim.states[row + node] === 1; },
        vector: vectors[Math.min(vectors.length - 1, Math.floor(head))],
        marks: play?.marks ?? view.idleMarks,
        fault: faultRef.current,
      }, dt);
    };
    frame = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); rendererRef.current = null; };
  }, []);
  useEffect(() => () => window.clearTimeout(resultTimerRef.current), []);

  // ── Building ──
  const tap = (cell: number, part: Tool): void => {
    if (!isPad(cell)) return;
    const current = dieRef.current;
    if (part === "ERASE") {
      const next = eraseAt(current, contract, cell);
      if (next === current) return;
      remember(current); apply(next); sfx.erase(); haptic("light");
    } else if (isGate(part)) {
      const placed = placeGate(current, contract, cell, part);
      if (placed.error) { reject(placed.error); return; }
      if (placed.die === current) return;
      remember(current); apply(placed.die); sfx.key(); haptic("rigid");
      rendererRef.current?.pop(cell);
    }
  };
  /** Advances the live stroke through every pad up to `cell`. */
  const paint = (cell: number): void => {
    for (let guard = 0; guard < COLS * ROWS; guard++) {
      const stroke = strokeRef.current;
      if (!stroke) return;
      const step = stepsBetween(stroke.path[stroke.path.length - 1], cell)[0];
      if (step === undefined) return;
      const moved = extendStroke(dieRef.current, contract, stroke, step);
      strokeRef.current = moved.stroke;
      if (moved.error) { reject(moved.error); return; }
      if (moved.event === "none") return;
      if (moved.event === "link") { apply(moved.die); sfx.link(); haptic("light"); rendererRef.current?.pop(step); }
      else { sfx.trace(moved.stroke?.path.length ?? 1); haptic("selection"); }
    }
  };
  const lift = (): void => {
    const stroke = strokeRef.current;
    strokeRef.current = null;
    if (stroke) apply(endStroke(dieRef.current, contract, stroke));
  };

  const gestureRef = useRef<{ start: number; moved: boolean; erase: boolean; before: Die } | null>(null);
  const cellUnder = (e: ReactPointerEvent, strict: boolean): number => {
    const renderer = rendererRef.current, box = canvasRef.current?.getBoundingClientRect();
    if (!renderer || !box) return -1;
    const x = e.clientX - box.left, y = e.clientY - box.top;
    const cell = cellFromPoint(renderer.layout, x, y);
    if (cell < 0 || !strict) return cell;
    // Ignore the no-man's-land between pads so a wobbly finger does not zigzag.
    const p = centerOf(renderer.layout, cell);
    return Math.hypot(p.x - x, p.y - y) <= renderer.layout.cell * 0.47 ? cell : -1;
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    if (gestureRef.current || resultTimerRef.current || e.button === 1) return;
    const cell = cellUnder(e, false);
    if (cell < 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setCursor(-1);
    const erase = e.button === 2 || tool === "ERASE";
    gestureRef.current = { start: cell, moved: false, erase, before: dieRef.current };
    if (erase) tap(cell, "ERASE");
    else strokeRef.current = beginStroke(dieRef.current, contract, cell);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const gesture = gestureRef.current;
    const cell = cellUnder(e, gesture !== null);
    hoverRef.current = e.pointerType === "mouse" || gesture ? cell : -1;
    if (!gesture || cell < 0 || (cell === gesture.start && !gesture.moved)) return;
    if (gesture.erase) { gesture.moved = true; tap(cell, "ERASE"); return; }
    if (!gesture.moved) {
      gesture.moved = true;
      remember(gesture.before);
      // Dragging off an empty pad with a part in hand drops the part first, then wires from it.
      if (strokeRef.current?.floating && isGate(tool) && isPad(gesture.start)) {
        tap(gesture.start, tool);
        strokeRef.current = beginStroke(dieRef.current, contract, gesture.start);
      }
    }
    paint(cell);
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const gesture = gestureRef.current;
    gestureRef.current = null;
    if (e.pointerType !== "mouse") hoverRef.current = -1;
    if (!gesture || gesture.erase) return;
    if (gesture.moved) lift();
    else { strokeRef.current = null; if (e.type === "pointerup") tap(gesture.start, tool); }
  };

  const chooseTool = (next: Tool): void => {
    if (isGate(next) && !contract.parts.includes(next)) { setMessage({ text: say("locked"), bad: false }); return; }
    setTool(next); sfx.key(); haptic("selection");
  };

  // ── Keyboard ──
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyRef.current = (e) => {
    if (result) { if (e.key === "Escape") setResult(null); return; }
    const target = e.target instanceof Element ? e.target : null;
    if (target?.closest("input, textarea, [role=dialog]")) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const onButton = target?.closest("button") !== null && target !== null;
    if (/^[1-8]$/.test(e.key)) { chooseTool(TOOLS[Number(e.key) - 1]); return; }
    if (e.key === "+" || e.key === "=" || e.key === "-" || e.key === "_") {
      const next = HZ_STEPS[HZ_STEPS.indexOf(hz) + (e.key === "+" || e.key === "=" ? 1 : -1)];
      if (next) turnDial(next);
      return;
    }
    if (e.key === " " && !onButton) { e.preventDefault(); if (!e.repeat) toggleRun(); return; }
    if (e.key === "Escape") { strokeRef.current = null; setCursor(-1); return; }
    const portrait = rendererRef.current?.layout.portrait ?? false;
    const arrows: Record<string, readonly [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
    const arrow = arrows[e.key];
    if (arrow) {
      e.preventDefault();
      if (cursor < 0) { setCursor(inputPin(contract, 0)); return; }
      const x = cellX(cursor) + arrow[portrait ? 1 : 0], y = cellY(cursor) + arrow[portrait ? 0 : 1];
      if (x < -1 || x > COLS || y < 0 || y >= ROWS) return;
      const next = cellAt(x, y);
      if (strokeRef.current) {
        paint(next);
        if (strokeRef.current && strokeRef.current.path.at(-1) !== next) return;
      }
      setCursor(next);
      return;
    }
    if (cursor < 0) return;
    if (e.key === "Enter" && !onButton) {
      e.preventDefault();
      if (strokeRef.current) lift();
      else if (tool === "WIRE" || !isPad(cursor)) { remember(dieRef.current); strokeRef.current = beginStroke(dieRef.current, contract, cursor); }
      else tap(cursor, tool);
    } else if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); tap(cursor, "ERASE"); }
  };
  useEffect(() => {
    const listener = (e: KeyboardEvent): void => keyRef.current(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // ── View ──
  const title = say(contract.titleKey);
  const number = mode === "daily" ? null : contract.id;
  const isSolved = Boolean(solved[contract.id]);
  const wired = idle.status === "pass";
  const hint =
    contract.index === 1 && !wired
      ? die.gates.size === 0 && die.traces.length === 0
        ? say("hintStart")
        : die.traces.length === 0
          ? say("hintWire")
          : die.gates.size === 0
            ? say("hintGate")
            : ""
      : wired && !running && !isSolved
        ? say("hintRun")
        : "";
  const cursorText = cursor >= 0 ? say("cursor", { x: cellX(cursor) + 1, y: cellY(cursor) + 1, part: die.gates.get(cursor) ?? say("emptyPad") }) : "";

  const payload = useMemo<RunSharePayload | undefined>(() => result ? {
    slug: "overclock", title: mode === "daily" ? say("title") : `${say("title")} ${contract.id}`, mode: mode === "daily" ? "daily" : "stage",
    ...(mode === "daily" ? { dayNumber: daily.dayNumber, dateIso: daily.dateIso } : {}),
    primaryScoreLabel: say("score"), primaryScoreText: fmtNumber(result.score), grade: result.grade,
    stats: [
      { label: say("maxHz"), value: say("hertz", { n: result.metrics.hz }) },
      { label: say("gates"), value: String(result.metrics.gates) },
      { label: say("power"), value: say("milliwatts", { n: result.metrics.power }) },
      ...(result.metrics.pureNand ? [{ label: say("pureNand"), value: "×1.5" }] : []),
    ],
    matrixRows: result.matrix, accentHex: "#e0b060", capsuleUrl,
  } : undefined, [result, mode, contract.id, daily, fmtNumber, say]);

  return (
    <GameStageShell variant="floating" gameSlug="overclock" className="oc-room">
      <GameHud
        variant="floating" mode={mode === "daily" ? "daily" : "stage"} dayNumber={daily.dayNumber}
        modeBadge={mode === "daily" ? undefined : `${contract.id} / ${contract.index > CAMPAIGN.length ? "∞" : `0${CAMPAIGN.length}`}`}
        onRestart={() => { remember(dieRef.current); apply(EMPTY_DIE); sfx.erase(); }}
        confirmRestart={die.gates.size > 2} howToPlay={[say("how1"), say("how2"), say("how3")]} controlsHint={say("controls")}
      >
        <span className="oc-chip" data-oc-gates={gateCount(net)}>{say("gates")}<b>{gateCount(net)}</b></span>
        <span className="oc-chip oc-chip-power">{say("power")}<b>{say("milliwatts", { n: power })}</b></span>
      </GameHud>

      <div className="oc-bench" style={{ backgroundImage: `url(${backdropUrl})` }}>
        <div className="oc-title">
          {mode === "endless" && (
            <button type="button" onMouseDown={keepFocus} onClick={() => openContract("endless", index - 1)} disabled={index <= 1} aria-label={say("previous")}><ChevronLeft className="size-4" /></button>
          )}
          <h1 data-oc-contract={contract.id}>{number && <span>{number}</span>}{title}{isSolved && <BadgeCheck className="size-4" aria-hidden="true" />}</h1>
          {mode === "endless" && (
            <button type="button" onMouseDown={keepFocus} onClick={() => openContract("endless", index + 1)} disabled={!isSolved} aria-label={say("next")}><ChevronRight className="size-4" /></button>
          )}
        </div>

        <div ref={stageRef} className="oc-stage">
          <canvas ref={boardRef} aria-hidden="true" />
          <canvas
            ref={canvasRef} role="img" aria-label={say("dieLabel", { gates: die.gates.size })} data-oc-board data-oc-logic={idle.status}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
            onPointerLeave={() => { if (!gestureRef.current) hoverRef.current = -1; }} onContextMenu={keepFocus}
          />
        </div>

        <p className={cn("oc-message", message?.bad && "is-bad")} role="status" data-oc-message>{message?.text ?? hint}</p>
        <p className="sr-only" aria-live="polite">{cursorText}</p>

        <div className="oc-dock">
          <div className="oc-tray" role="toolbar">
            {TOOLS.map((part, i) => {
              const locked = isGate(part) && !contract.parts.includes(part);
              return (
                <button
                  key={part} type="button" className={cn("oc-part", tool === part && "is-on", locked && "is-locked")} aria-pressed={tool === part} aria-disabled={locked}
                  aria-label={toolName(part, say)} data-oc-tool={part} onMouseDown={keepFocus} onClick={() => chooseTool(part)}
                >
                  <kbd aria-hidden="true">{i + 1}</kbd>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={SYMBOLS[part]} /></svg>
                  <span>{toolName(part, say)}</span>
                </button>
              );
            })}
          </div>
          <div className="oc-power">
            <div className={cn("oc-fuse", fuseBlown && "is-blown")} data-oc-fuse={fuseBlown ? "blown" : "ok"} aria-hidden="true"><img src={fuseUrl} alt="" draggable={false} /><i /></div>
            <button type="button" className="oc-undo" onMouseDown={keepFocus} onClick={undo} aria-label={say("undo")} title={say("undo")}><Undo2 className="size-[18px]" /></button>
          </div>
          <OverclockDial hz={hz} onChange={turnDial} say={say} />
          <button type="button" className={cn("oc-run", running && "is-running", wired && !running && !fuseBlown && "is-ready")} onMouseDown={keepFocus} onClick={toggleRun} data-oc-run>
            {running ? <Square className="size-4" fill="currentColor" /> : <Play className="size-4" fill="currentColor" />}
            <span>{running ? say("stop") : say("run")}</span>
            <b>{say("hertz", { n: hz })}</b>
          </button>
        </div>
      </div>

      <GameResultModal
        open={result !== null} title={say("passed")} subtitle={title} scoreLabel={say("score")} scoreText={fmtNumber(result?.score ?? 0)}
        grade={result?.grade} isNewBest={result?.best} sharePayload={payload}
        extraContent={result && (
          <>
            {(result.metrics.pureNand || result.clean) && (
              <div className="oc-seals">
                {result.metrics.pureNand && <span className="oc-seal is-gold" data-oc-pure-nand><BadgeCheck className="size-3.5" />{say("pureNand")} ×1.5</span>}
                {result.clean && <span className="oc-seal">{say("cleanRun")}</span>}
              </div>
            )}
            <ParetoHistogram bars={result.bars} metrics={result.metrics} say={say} />
          </>
        )}
        playAgainLabel={mode === "daily" ? say("improve") : say("nextContract")}
        onPlayAgain={() => { if (mode === "daily") setResult(null); else openContract("endless", index + 1); }}
        backToGamesLabel={mode === "daily" ? say("playEndless") : say("improve")}
        onBackToGames={() => { if (mode === "daily") openContract("endless", firstUnsolved()); else setResult(null); }}
      />
    </GameStageShell>
  );
}

export function OverclockGame({ initialMode = "endless" }: { initialMode?: OverclockMode }) {
  return <Bench key={initialMode} initialMode={initialMode} />;
}
