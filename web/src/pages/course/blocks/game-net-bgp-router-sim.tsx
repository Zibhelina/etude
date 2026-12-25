import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface CandidateRoute {
  id: string;
  title: string;
  attrs: string;
  tag: string;
  danger?: boolean;
}

interface BgpChoice {
  id: string;
  routeId?: string;
  label: string;
  correct: boolean;
}

interface BgpRound {
  mode: "routes" | "valley";
  title: string;
  prefixLabel: string;
  ruleLabel: string;
  destLabel: string;
  promptMd: string;
  routes?: CandidateRoute[];
  choices: BgpChoice[];
  explanation: string;
}

const ROUNDS: BgpRound[] = [
  {
    mode: "routes",
    title: "BGP Rule 1: Highest LOCAL-PREF",
    prefixLabel: "198.51.100.0/24",
    ruleLabel: "LOCAL-PREF → AS-PATH",
    destLabel: "AS 500",
    promptMd: "Your router **`AS 100`** learns `198.51.100.0/24` via 3 neighbors. Tap the winning route box (or choose below) under the BGP decision hierarchy.",
    routes: [
      { id: "a", title: "Via AS 200 (Customer)", attrs: "LP=200 · PATH [200, 400, 500] · IGP=25", tag: "len 3" },
      { id: "b", title: "Via AS 350 (Peer)", attrs: "LP=150 · PATH [350, 500] · IGP=10", tag: "len 2" },
      { id: "c", title: "Via AS 300 (Provider)", attrs: "LP=100 · PATH [300, 500] · IGP=5", tag: "len 2" },
    ],
    choices: [
      { id: "a", routeId: "a", label: "**Via `AS 200` (Customer)** — `LP = 200`, `AS-PATH` length 3", correct: true },
      { id: "b", routeId: "b", label: "**Via `AS 350` (Peer)** — `LP = 150`, shorter `AS-PATH` length 2", correct: false },
      { id: "c", routeId: "c", label: "**Via `AS 300` (Provider)** — `LP = 100`, shortest `IGP = 5`", correct: false },
    ],
    explanation: "**`LOCAL-PREF`** is evaluated **first** in BGP route selection, overriding both shorter `AS-PATH` and lower `IGP` cost. Operators assign customers the highest `LP` (`200`) so traffic stays on revenue-generating links.",
  },
  {
    mode: "routes",
    title: "BGP Rule 2: Shortest AS-PATH",
    prefixLabel: "203.0.113.0/24",
    ruleLabel: "Equal LP=100",
    destLabel: "AS 600",
    promptMd: "All three transit providers carry equal **`LOCAL-PREF = 100`**. Which route does **`AS 100`** select for `203.0.113.0/24`?",
    routes: [
      { id: "a", title: "Via AS 201", attrs: "LP=100 · PATH [201, 410, 600] · MED=10", tag: "len 3" },
      { id: "b", title: "Via AS 202", attrs: "LP=100 · PATH [202, 600] · MED=50", tag: "len 2" },
      { id: "c", title: "Via AS 203", attrs: "LP=100 · PATH [203, 420, 430, 600] · MED=5", tag: "len 4" },
    ],
    choices: [
      { id: "a", routeId: "a", label: "**Via `AS 201`** — `AS-PATH` length 3, `MED = 10`", correct: false },
      { id: "b", routeId: "b", label: "**Via `AS 202`** — shortest `AS-PATH` length 2 (`[202, 600]`)", correct: true },
      { id: "c", routeId: "c", label: "**Via `AS 203`** — lowest `MED = 5`, `AS-PATH` length 4", correct: false },
    ],
    explanation: "When `LOCAL-PREF` ties, BGP picks the **shortest `AS-PATH`** (`len 2` via **`AS 202`**) before ever considering `MED` or internal `IGP` cost.",
  },
  {
    mode: "routes",
    title: "BGP Rule 3: Same-AS MED & Hot-Potato IGP",
    prefixLabel: "198.18.4.0/24",
    ruleLabel: "Same Peer AS 210",
    destLabel: "AS 700",
    promptMd: "Three border links connect to the **same** peer **`AS 210`** with equal `LP = 100` and `AS-PATH = [210, 700]`. Apply **lowest `MED`**, then **Hot-Potato (lowest `IGP`)**.",
    routes: [
      { id: "a", title: "Border G1 → AS 210", attrs: "LP=100 · len=2 · MED=90 · IGP=8", tag: "MED 90" },
      { id: "b", title: "Border G2 → AS 210", attrs: "LP=100 · len=2 · MED=20 · IGP=42", tag: "IGP 42" },
      { id: "c", title: "Border G3 → AS 210", attrs: "LP=100 · len=2 · MED=20 · IGP=12", tag: "MED 20" },
    ],
    choices: [
      { id: "a", routeId: "a", label: "**Border `G1`** — lowest `IGP = 8` despite higher `MED = 90`", correct: false },
      { id: "b", routeId: "b", label: "**Border `G2`** — `MED = 20`, internal `IGP = 42`", correct: false },
      { id: "c", routeId: "c", label: "**Border `G3`** — lowest `MED = 20`, wins Hot-Potato tie with `IGP = 12`", correct: true },
    ],
    explanation: "Because all 3 routes come from the **same** neighbor `AS 210`, lowest `MED` (`20`) eliminates `G1` (`MED=90`). Between `G2` and `G3`, **Hot-Potato routing** picks the closest exit router: **`G3`** (`IGP = 12 < 42`).",
  },
  {
    mode: "routes",
    title: "AS-PATH Routing Loop Prevention",
    prefixLabel: "192.0.2.0/24",
    ruleLabel: "Self ASN = 100",
    destLabel: "AS 800",
    promptMd: "Your router is **`AS 100`**. Inspect every `AS-PATH` carefully before comparing `LOCAL-PREF`—which advertisement is actually installed?",
    routes: [
      { id: "a", title: "Via AS 200", attrs: "LP=250 · PATH [200, 100, 800]", tag: "ASN 100!", danger: true },
      { id: "b", title: "Via AS 300", attrs: "LP=150 · PATH [300, 400, 800]", tag: "len 3" },
      { id: "c", title: "Via AS 350", attrs: "LP=100 · PATH [350, 800]", tag: "len 2" },
    ],
    choices: [
      { id: "a", routeId: "a", label: "**Via `AS 200`** — highest `LP = 250` (`PATH [200, 100, 800]`)", correct: false },
      { id: "b", routeId: "b", label: "**Via `AS 300`** — `AS 200` is dropped for looping; `LP = 150` beats `AS 350`", correct: true },
      { id: "c", routeId: "c", label: "**Via `AS 350`** — shortest clean `AS-PATH` (`len 2`, `LP = 100`)", correct: false },
    ],
    explanation: "BGP immediately **discards** routes whose `AS-PATH` already contains its own ASN (`100`) to prevent inter-AS loops. Between the surviving loop-free routes, **`AS 300`** (`LP = 150`) beats `AS 350` (`LP = 100`).",
  },
  {
    mode: "valley",
    title: "Gao-Rexford Valley-Free Export Policy",
    prefixLabel: "198.18.0.0/16",
    ruleLabel: "Learned from Peer AS 2",
    destLabel: "Export Policy",
    promptMd: "You operate regional ISP **`AS 100`** and just learned `198.18.0.0/16` from **settlement-free Peer `AS 2`**. Which export policy respects **valley-free economics** (no unpaid transit)?",
    choices: [
      { id: "a", label: "**Export ONLY to Customer `AS 3`** — customers pay `AS 100` for transit", correct: true },
      { id: "b", label: "**Export to Provider `AS 1` & Customer `AS 3`** — maximizes reachability", correct: false },
      { id: "c", label: "**Export to Peer `AS 4` & Customer `AS 3`** — helps both peers reach each other", correct: false },
      { id: "d", label: "**Export to ALL neighbors** — full mesh forwarding", correct: false },
    ],
    explanation: "Under Gao-Rexford valley-free rules, routes learned from a **peer or provider** may **only** be exported to **paying customers (`AS 3`)**. Advertising a peer's route to `AS 1` or `AS 4` forces `AS 100` to carry unpaid transit traffic!",
  },
  {
    mode: "routes",
    title: "Longest-Prefix-Match vs. BGP Hijack",
    prefixLabel: "Dst: 203.0.113.200",
    ruleLabel: "Data-Plane FIB (No RPKI)",
    destLabel: "Packet Dst",
    promptMd: "Legitimate `AS 900` announces `203.0.113.0/24` (`len 2`). Rogue `AS 666` leaks **`203.0.113.128/25`** (`len 4`). Without RPKI ROA filtering, where does the router forward **`203.0.113.200`**?",
    routes: [
      { id: "a", title: "203.0.113.0/24 · AS 900", attrs: "LP=100 · PATH [300, 900] (legitimate)", tag: "/24 · len 2" },
      { id: "b", title: "203.0.113.128/25 · AS 666", attrs: "LP=100 · PATH [200, 400, 500, 666]", tag: "/25 · len 4", danger: true },
    ],
    choices: [
      { id: "a", routeId: "a", label: "**Legitimate `/24` via `AS 900`** — shorter `AS-PATH` (2 < 4) wins in FIB", correct: false },
      { id: "b", routeId: "b", label: "**Rogue `/25` via `AS 666`** — data-plane LPM (`/25 > /24`) overrides `AS-PATH`", correct: true },
      { id: "c", routeId: "c", label: "**ECMP 50/50 split** — router balances across both matching prefixes", correct: false },
    ],
    explanation: "BGP only compares attributes for the **exact same prefix**. Once both `/24` and `/25` enter the FIB, hardware **Longest-Prefix Match** always routes `203.0.113.200` to the more-specific **`/25` hijack**—which is why RPKI ROA validation is essential!",
  },
];

function BgpTopologySvg({ round, pickedId, submitted, onPickRoute }: { round: BgpRound; pickedId: string | null; submitted: boolean; onPickRoute(id: string): void }) {
  if (round.mode === "valley") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 198" role="img" aria-label="Gao-Rexford customer provider peer topology">
        <line x1={270} y1={50} x2={270} y2={76} stroke={submitted ? "var(--cb-rose)" : "var(--border)"} strokeWidth={2} strokeDasharray={submitted ? "4 3" : undefined} />
        <line x1={146} y1={99} x2={208} y2={99} stroke={submitted ? "var(--cb-rose)" : "var(--border)"} strokeWidth={2} strokeDasharray={submitted ? "4 3" : undefined} />
        <line x1={332} y1={99} x2={394} y2={99} stroke="var(--cb-amber)" strokeWidth={2.4} />
        <line x1={270} y1={122} x2={270} y2={148} stroke={submitted ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={submitted ? 3 : 2} />

        <rect x={196} y={10} width={148} height={40} rx={6} fill="var(--card)" stroke={submitted ? "var(--cb-rose)" : "var(--border)"} strokeWidth={1.5} />
        <text x={270} y={27} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 700 }}>Provider AS 1</text>
        <text x={270} y={42} textAnchor="middle" style={{ fill: submitted ? "var(--cb-rose)" : "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>{submitted ? "✗ Block export" : "You pay ($ ↑)"}</text>

        <rect x={16} y={76} width={130} height={46} rx={6} fill="var(--card)" stroke={submitted ? "var(--cb-rose)" : "var(--border)"} strokeWidth={1.5} />
        <text x={81} y={96} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 700 }}>Peer AS 4</text>
        <text x={81} y={112} textAnchor="middle" style={{ fill: submitted ? "var(--cb-rose)" : "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>{submitted ? "✗ Block export" : "Settlement-free"}</text>

        <rect x={208} y={76} width={124} height={46} rx={6} fill="var(--cb-teal)" stroke="var(--cb-teal)" strokeWidth={1.6} />
        <text x={270} y={96} textAnchor="middle" style={{ fill: "var(--card)", fontSize: 12, fontWeight: 700 }}>AS 100 (You)</text>
        <text x={270} y={112} textAnchor="middle" style={{ fill: "var(--card)", fontFamily: "var(--font-mono)", fontSize: 10 }}>Regional ISP</text>

        <rect x={394} y={76} width={130} height={46} rx={6} fill="color-mix(in oklab, var(--cb-amber) 18%, var(--card))" stroke="var(--cb-amber)" strokeWidth={1.6} />
        <text x={459} y={96} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 700 }}>Peer AS 2</text>
        <text x={459} y={112} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontFamily: "var(--font-mono)", fontSize: 9.5, fontWeight: 700 }}>← 198.18.0.0/16</text>

        <rect x={196} y={148} width={148} height={40} rx={6} fill={submitted ? "var(--cb-sage)" : "var(--card)"} stroke={submitted ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={1.8} />
        <text x={270} y={165} textAnchor="middle" style={{ fill: submitted ? "var(--card)" : "var(--foreground)", fontSize: 11.5, fontWeight: 700 }}>Customer AS 3</text>
        <text x={270} y={180} textAnchor="middle" style={{ fill: submitted ? "var(--card)" : "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>{submitted ? "✓ Export allowed ($)" : "Pays you ($ ↓)"}</text>
      </svg>
    );
  }

  const routes = round.routes ?? [];
  const correctChoice = round.choices.find((c) => c.correct);
  const yPositions = routes.length === 2 ? [42, 114] : [18, 76, 134];
  const boxH = routes.length === 2 ? 52 : 46;

  return (
    <svg className="cb-game-svg" viewBox="0 0 540 198" role="img" aria-label={`BGP route comparison for ${round.prefixLabel}`}>
      {routes.map((rt, idx) => {
        const cy = yPositions[idx] + boxH / 2;
        const isWin = submitted && correctChoice?.routeId === rt.id;
        const isWrong = submitted && pickedId === rt.id && !isWin;
        const stroke = isWin ? "var(--cb-sage)" : isWrong ? "var(--cb-rose)" : "var(--border)";
        return (
          <g key={`e-${rt.id}`}>
            <line x1={102} y1={99} x2={146} y2={cy} stroke={stroke} strokeWidth={isWin ? 2.6 : 1.6} />
            <line x1={414} y1={cy} x2={446} y2={99} stroke={stroke} strokeWidth={isWin ? 2.6 : 1.6} />
          </g>
        );
      })}

      <rect x={14} y={72} width={88} height={54} rx={7} fill="var(--cb-teal)" stroke="var(--cb-teal)" strokeWidth={1.6} />
      <text x={58} y={96} textAnchor="middle" style={{ fill: "var(--card)", fontSize: 12, fontWeight: 700 }}>AS 100</text>
      <text x={58} y={113} textAnchor="middle" style={{ fill: "var(--card)", fontFamily: "var(--font-mono)", fontSize: 10 }}>Your Router</text>

      <rect x={446} y={72} width={80} height={54} rx={7} fill="var(--card)" stroke="var(--cb-teal)" strokeWidth={1.5} />
      <text x={486} y={96} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 700 }}>{round.destLabel}</text>
      <text x={486} y={113} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 9.5 }}>Target</text>

      {routes.map((rt, idx) => {
        const y = yPositions[idx];
        const isWin = submitted && correctChoice?.routeId === rt.id;
        const isWrong = submitted && pickedId === rt.id && !isWin;
        const fill = isWin ? "color-mix(in oklab, var(--cb-sage) 18%, var(--card))" : isWrong ? "color-mix(in oklab, var(--cb-rose) 18%, var(--card))" : "var(--card)";
        const stroke = isWin ? "var(--cb-sage)" : isWrong ? "var(--cb-rose)" : "var(--border)";
        return (
          <g
            key={rt.id}
            role={!submitted ? "button" : undefined}
            tabIndex={!submitted ? 0 : undefined}
            aria-label={`Choose ${rt.title}: ${rt.attrs}`}
            style={{ cursor: submitted ? "default" : "pointer" }}
            onClick={() => !submitted && onPickRoute(rt.id)}
            onKeyDown={(ev) => { if (!submitted && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); onPickRoute(rt.id); } }}
          >
            <rect x={146} y={y} width={268} height={boxH} rx={6} fill={fill} stroke={stroke} strokeWidth={isWin || isWrong ? 2.2 : 1.4} />
            <text x={156} y={y + 19} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 700 }}>{rt.title}</text>
            <rect x={346} y={y + 6} width={60} height={16} rx={3} fill={rt.danger && submitted ? "var(--cb-rose)" : "var(--muted)"} />
            <text x={376} y={y + 17.5} textAnchor="middle" style={{ fill: rt.danger && submitted ? "var(--card)" : "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 9.5, fontWeight: 700 }}>{rt.tag}</text>
            <text x={156} y={y + 37} style={{ fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>{rt.attrs}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function NetBgpRouterSimGame({
  gameId,
  title,
  subtitle,
  savedBest,
  onComplete,
}: {
  gameId: string;
  title: string;
  subtitle: string;
  savedBest: number;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;
  const picked = round.choices.find((c) => c.id === pickedId) ?? null;
  const submitted = picked !== null;

  useEffect(() => { setPickedId(null); }, [roundIdx]);

  const pickById = (choiceId: string) => {
    if (submitted) return;
    const match = round.choices.find((c) => c.id === choiceId || c.routeId === choiceId);
    if (!match) return;
    setPickedId(match.id);
    if (match.correct) { setScore((s) => s + 1); setStreak((st) => st + 1); }
    else setStreak(0);
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => { setRoundIdx(0); setScore(0); setStreak(0); setPickedId(null); setDone(false); };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Networking Mini-Game · BGP &amp; LPM Router Sim</span></div>
          <h3 className="cb-title">{title}</h3>
          <div className="cb-subtitle">
            <Markdown className="cb-md cb-md-inline">{subtitle || "Select winning BGP routes under LOCAL-PREF, AS-PATH, MED, Hot-Potato, valley-free export, and LPM rules."}</Markdown>
          </div>
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Round {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score}
          maxScore={maxScore}
          bestScore={savedBest}
          summary="You applied BGP's full policy pipeline—LOCAL-PREF, shortest AS-PATH, MED + Hot-Potato, AS-PATH loop rejection, Gao-Rexford valley-free export, and data-plane LPM hijack mechanics."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill cb-pill-teal">{round.title}</span>
            <span className="cb-pill cb-tabular">{round.prefixLabel}</span>
            <span className="cb-pill cb-pill-warn">{round.ruleLabel}</span>
          </div>

          <div className="cb-game-stage">
            <BgpTopologySvg round={round} pickedId={pickedId} submitted={submitted} onPickRoute={pickById} />
          </div>

          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          <div className="cb-ex-options" role="group" aria-label="BGP routing decisions">
            {round.choices.map((ch, idx) => {
              const state: "idle" | "correct" | "wrong" = !submitted ? "idle" : ch.correct ? "correct" : ch.id === pickedId ? "wrong" : "idle";
              return (
                <button key={ch.id} type="button" className="cb-ex-option" style={{ minHeight: 44 }} data-state={state} disabled={submitted} onClick={() => pickById(ch.id)}>
                  <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                  <div className="cb-ex-option-body"><Markdown className="cb-md cb-md-inline">{ch.label}</Markdown></div>
                  {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                  {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                </button>
              );
            })}
          </div>

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={picked.correct ? "correct" : "wrong"} role="status">
                {picked.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{round.explanation}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Topology"}</span><ArrowRight size={14} aria-hidden />
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
