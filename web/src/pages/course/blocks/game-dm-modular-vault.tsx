import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Clock, Flame, Lock, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type VaultVisual = "fermat" | "inverse" | "zerodiv" | "crt2" | "euler" | "crt3";
interface VaultChoice { id: string; labelMd: string; correct: boolean }
interface DialCfg { min: number; max: number; init: number; exact: number; modulus: number; label: string }
interface VaultLock {
  id: string; visual: VaultVisual; title: string; badge: string;
  promptMd: string; dial?: DialCfg; choices?: readonly VaultChoice[]; explanation: string;
}

const TAP = { minHeight: 44 };
const KEYS = ["A", "B", "C", "D"] as const;

const LOCKS: readonly VaultLock[] = [
  {
    id: "fermat-pow", visual: "fermat", title: "Lock 1 · Fermat Power Reduction", badge: "Fermat's Little Theorem",
    dial: { min: 0, max: 12, init: 7, exact: 3, modulus: 13, label: "Residue x mod 13" },
    promptMd: "Crack Vault Lock 1 by computing $x \\equiv 3^{100} \\pmod{13}$. Use **Fermat's Little Theorem** ($3^{12} \\equiv 1 \\pmod{13}$) to reduce the exponent and dial the exact residue $x \\in \\{0, \\dots, 12\\}$.",
    explanation: "Since $13$ is prime and $13 \\nmid 3$, Fermat gives $3^{12} \\equiv 1 \\pmod{13}$. Writing $100 = 8 \\cdot 12 + 4$ yields $3^{100} \\equiv (3^{12})^8 \\cdot 3^4 \\equiv 81 = 6 \\cdot 13 + 3 \\equiv 3 \\pmod{13}$.",
  },
  {
    id: "euclid-inv", visual: "inverse", title: "Lock 2 · Extended Euclid Inverse", badge: "Bézout Inverse",
    dial: { min: 1, max: 16, init: 9, exact: 5, modulus: 17, label: "Inverse x = 7⁻¹ mod 17" },
    promptMd: "Unlock the cipher tumbler by finding the modular inverse $x \\equiv 7^{-1} \\pmod{17}$ — the unique $x \\in \\{1, \\dots, 16\\}$ satisfying $7x \\equiv 1 \\pmod{17}$.",
    explanation: "Extended Euclid on $(17, 7)$: $17 = 2 \\cdot 7 + 3$ and $7 = 2 \\cdot 3 + 1$, so $1 = 7 - 2(17 - 2 \\cdot 7) = 5 \\cdot 7 - 2 \\cdot 17$. Check: $7 \\cdot 5 = 35 = 2 \\cdot 17 + 1 \\equiv 1 \\pmod{17}$, hence $x = 5$.",
  },
  {
    id: "zero-divisor", visual: "zerodiv", title: "Lock 3 · Zero-Divisor Obstruction", badge: "Linear Congruence Audit",
    promptMd: "An intruder tries to invert $a = 6$ modulo $15$ to solve $6x \\equiv 4 \\pmod{15}$. Why does the lock stay **permanently jammed** for every integer $x$?",
    choices: [
      { id: "a", labelMd: "$15$ is composite, and linear congruences never have solutions modulo composite integers.", correct: false },
      { id: "b", labelMd: "$\\gcd(6, 15) = 3 \\nmid 4$, so $6x \\bmod 15$ only visits $\\{0, 3, 6, 9, 12\\}$ and can never reach $4$.", correct: true },
      { id: "c", labelMd: "Because $6 < 15$, you must instead invert $15$ modulo $6$ to find $x$.", correct: false },
      { id: "d", labelMd: "A unique solution exists via Euler's Theorem: $x \\equiv 4 \\cdot 6^{\\varphi(15)-1} \\pmod{15}$.", correct: false },
    ],
    explanation: "A linear congruence $ax \\equiv c \\pmod m$ is solvable iff $d = \\gcd(a, m)$ divides $c$. Here $d = \\gcd(6, 15) = 3$, which does **not** divide $4$, so every multiple $6x \\bmod 15$ stays trapped inside $3\\mathbb{Z}_{15} = \\{0, 3, 6, 9, 12\\}$.",
  },
  {
    id: "crt-pair", visual: "crt2", title: "Lock 4 · Twin-Gear CRT Pin", badge: "Chinese Remainder Theorem",
    dial: { min: 0, max: 34, init: 11, exact: 18, modulus: 35, label: "CRT solution x mod 35" },
    promptMd: "Reconstruct the unique PIN $x \\in \\{0, \\dots, 34\\}$ satisfying the simultaneous congruences $x \\equiv 3 \\pmod 5$ and $x \\equiv 4 \\pmod 7$.",
    explanation: "Listing candidates $x \\equiv 4 \\pmod 7$ gives $4, 11, 18, 25, 32$. Reducing modulo $5$: $4 \\equiv 4$, $11 \\equiv 1$, **$18 \\equiv 3$**! Since $\\gcd(5, 7) = 1$, CRT guarantees $x = 18$ is unique modulo $35$.",
  },
  {
    id: "euler-totient", visual: "euler", title: "Lock 5 · Euler Totient Exponent Fold", badge: "Euler's Theorem",
    promptMd: "Compute the vault digit $x \\equiv 7^{82} \\pmod{20}$. Use $\\gcd(7, 20) = 1$ and Euler's totient $\\varphi(20) = \\varphi(4)\\varphi(5) = 8$.",
    choices: [
      { id: "a", labelMd: "$x = 1$", correct: false },
      { id: "b", labelMd: "$x = 7$", correct: false },
      { id: "c", labelMd: "$x = 9$", correct: true },
      { id: "d", labelMd: "$x = 13$", correct: false },
    ],
    explanation: "By Euler's Theorem, $7^{\\varphi(20)} = 7^8 \\equiv 1 \\pmod{20}$. Writing $82 = 10 \\cdot 8 + 2$ gives $7^{82} \\equiv (7^8)^{10} \\cdot 7^2 \\equiv 49 \\equiv 9 \\pmod{20}$.",
  },
  {
    id: "crt-triple", visual: "crt3", title: "Lock 6 · Master Triple-Modulus Vault", badge: "3-Modulus CRT",
    promptMd: "Crack the final lock: find the unique integer $x \\in \\{0, \\dots, 104\\}$ satisfying $x \\equiv 2 \\pmod 3$, $x \\equiv 3 \\pmod 5$, and $x \\equiv 2 \\pmod 7$.",
    choices: [
      { id: "a", labelMd: "$x = 38$", correct: false },
      { id: "b", labelMd: "$x = 23$", correct: true },
      { id: "c", labelMd: "$x = 53$", correct: false },
      { id: "d", labelMd: "$x = 83$", correct: false },
    ],
    explanation: "All four options satisfy $x \\equiv 2 \\pmod 3$ and $x \\equiv 3 \\pmod 5$ (since $x \\equiv 8 \\pmod{15}$). Checking modulo $7$: $23 = 3 \\cdot 7 + 2 \\equiv 2 \\pmod 7$ (whereas $38 \\equiv 3$, $53 \\equiv 4$, $83 \\equiv 6$). Unique solution modulo $105$ is $x = 23$.",
  },
];

function VaultStageSvg({ lock, guess, submitted }: { lock: VaultLock; guess: number; submitted: { correct: boolean } | null }) {
  if (lock.visual === "fermat" || lock.visual === "inverse") {
    const [m, isFermat, cx, cy, r] = [lock.dial?.modulus ?? 13, lock.visual === "fermat", 104, 84, 56];
    const angFor = (k: number) => -Math.PI / 2 + (k / m) * Math.PI * 2;
    const gAng = angFor(guess);
    const col = submitted ? (submitted.correct ? "var(--cb-sage)" : "var(--cb-rose)") : "var(--cb-teal)";
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 168" role="img" aria-label={`Modular vault dial modulo ${m}`}>
        <circle cx={cx} cy={cy} r={r} fill="var(--card)" stroke="var(--border)" strokeWidth={1.4} />
        {Array.from({ length: m }, (_, k) => {
          const a = angFor(k);
          const [isP, isAns] = [k === guess, Boolean(submitted) && k === lock.dial?.exact];
          const tc = isAns ? "var(--cb-sage)" : isP ? col : "var(--muted-foreground)";
          return (
            <g key={k}>
              <circle cx={cx + Math.cos(a) * r} cy={cy + Math.sin(a) * r} r={isAns || isP ? 4.8 : 2.3} fill={tc} />
              <text x={cx + Math.cos(a) * (r + 14)} y={cy + Math.sin(a) * (r + 14) + 3.5} textAnchor="middle" fontSize={m > 14 ? "9" : "10"} fontFamily="var(--font-mono)" fontWeight={isP || isAns ? 700 : 400} style={{ fill: tc }}>{k}</text>
            </g>
          );
        })}
        <line x1={cx} y1={cy} x2={cx + Math.cos(gAng) * (r - 12)} y2={cy + Math.sin(gAng) * (r - 12)} stroke={col} strokeWidth={2.4} strokeLinecap="round" />
        <circle cx={cx} cy={cy} r={16} fill="var(--card)" stroke={col} strokeWidth={1.5} />
        <text x={cx} y={cy + 4.5} textAnchor="middle" fontSize="12" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: col }}>{guess}</text>

        <rect x={208} y={18} width={316} height={132} rx={8} fill="var(--card)" stroke="var(--border)" strokeWidth={1.2} />
        <text x={226} y={42} fontSize="11.5" fontWeight={700} style={{ fill: "var(--cb-teal)" }}>{isFermat ? "FERMAT EXPONENT ENGINE (mod 13)" : "BÉZOUT INVERSE ENGINE (mod 17)"}</text>
        <text x={226} y={66} fontSize="12" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>{isFermat ? "Target: x ≡ 3¹⁰⁰ (mod 13)" : "Target: 7 · x ≡ 1 (mod 17)"}</text>
        <text x={226} y={90} fontSize="11.5" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>{isFermat ? "Cycle: 3¹² ≡ 1 · 100 = 8·12 + 4" : "Euclid: 17 = 2·7 + 3,  7 = 2·3 + 1"}</text>
        <text x={226} y={114} fontSize="12" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: submitted ? "var(--cb-sage)" : "var(--cb-amber)" }}>
          {submitted ? (isFermat ? "Unlocked: 3⁴ = 81 ≡ 3 (mod 13)" : "Unlocked: 5·7 − 2·17 = 1 ⇒ x = 5") : `Dial locked on candidate x = ${guess}`}
        </text>
        <text x={226} y={136} fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>{isFermat ? "Reduce 100 mod 12 before exponentiating" : "Back-substitute to express 1 = s·7 + t·17"}</text>
      </svg>
    );
  }

  if (lock.visual === "zerodiv") {
    const [cx, cy, r, hits] = [104, 84, 56, new Set([0, 3, 6, 9, 12])];
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 168" role="img" aria-label="Modulo 15 residue ring showing multiples of 6 missing target 4">
        <circle cx={cx} cy={cy} r={r} fill="var(--card)" stroke="var(--border)" strokeWidth={1.3} />
        {[0, 3, 6, 9, 12].map((val, i, arr) => {
          const [a1, a2] = [-Math.PI / 2 + (val / 15) * Math.PI * 2, -Math.PI / 2 + (arr[(i + 1) % arr.length] / 15) * Math.PI * 2];
          return <line key={val} x1={cx + Math.cos(a1) * r} y1={cy + Math.sin(a1) * r} x2={cx + Math.cos(a2) * r} y2={cy + Math.sin(a2) * r} stroke="var(--cb-teal)" strokeWidth={1.6} />;
        })}
        {Array.from({ length: 15 }, (_, k) => {
          const a = -Math.PI / 2 + (k / 15) * Math.PI * 2;
          const [isHit, isT] = [hits.has(k), k === 4];
          const tc = isT ? "var(--cb-rose)" : isHit ? "var(--cb-teal)" : "var(--muted-foreground)";
          return (
            <g key={k}>
              <circle cx={cx + Math.cos(a) * r} cy={cy + Math.sin(a) * r} r={isT || isHit ? 4.6 : 2.5} fill={isT || isHit ? tc : "var(--card)"} stroke={isT || isHit ? tc : "var(--border)"} strokeWidth={1.2} />
              <text x={cx + Math.cos(a) * (r + 14)} y={cy + Math.sin(a) * (r + 14) + 3.5} textAnchor="middle" fontSize="9.5" fontFamily="var(--font-mono)" fontWeight={isT || isHit ? 700 : 400} style={{ fill: tc }}>{k}</text>
            </g>
          );
        })}
        <rect x={208} y={20} width={316} height={128} rx={8} fill="var(--card)" stroke="var(--cb-rose)" strokeWidth={1.3} />
        <text x={226} y={44} fontSize="11.5" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>CONGRUENCE AUDIT: 6x ≡ 4 (mod 15)</text>
        <text x={226} y={70} fontSize="11.5" fontFamily="var(--font-mono)" style={{ fill: "var(--cb-teal)" }}>Reachable 6x mod 15: {"{0, 3, 6, 9, 12}"}</text>
        <text x={226} y={94} fontSize="11.5" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>Target residue 4: UNREACHABLE!</text>
        <text x={226} y={122} fontSize="11" style={{ fill: "var(--muted-foreground)" }}>Test gcd(6, 15) against target 4 to diagnose why</text>
      </svg>
    );
  }

  if (lock.visual === "crt2") {
    const col = submitted ? (submitted.correct ? "var(--cb-sage)" : "var(--cb-rose)") : "var(--cb-teal)";
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 162" role="img" aria-label="Twin modulus Chinese Remainder Theorem interlock mod 5 and mod 7">
        <rect x={16} y={22} width={150} height={116} rx={8} fill="var(--card)" stroke="var(--cb-teal)" strokeWidth={1.4} />
        <text x={91} y={46} textAnchor="middle" fontSize="11" fontWeight={700} style={{ fill: "var(--cb-teal)" }}>GEAR A (mod 5)</text>
        <text x={91} y={76} textAnchor="middle" fontSize="15" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: "var(--foreground)" }}>x ≡ 3 (mod 5)</text>
        <text x={91} y={104} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>3, 8, 13, 18, 23…</text>

        <rect x={195} y={22} width={150} height={116} rx={8} fill="var(--card)" stroke="var(--cb-amber)" strokeWidth={1.4} />
        <text x={270} y={46} textAnchor="middle" fontSize="11" fontWeight={700} style={{ fill: "var(--cb-amber)" }}>GEAR B (mod 7)</text>
        <text x={270} y={76} textAnchor="middle" fontSize="15" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: "var(--foreground)" }}>x ≡ 4 (mod 7)</text>
        <text x={270} y={104} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>4, 11, 18, 25, 32</text>

        <line x1={166} y1={80} x2={195} y2={80} stroke="var(--muted-foreground)" strokeWidth={1.5} />
        <line x1={345} y1={80} x2={374} y2={80} stroke={col} strokeWidth={1.8} />
        <rect x={374} y={22} width={150} height={116} rx={8} fill={`color-mix(in oklab, ${col} 12%, var(--card))`} stroke={col} strokeWidth={1.6} />
        <text x={449} y={46} textAnchor="middle" fontSize="11" fontWeight={700} style={{ fill: col }}>PIN (mod 35)</text>
        <text x={449} y={84} textAnchor="middle" fontSize="22" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: col }}>{guess}</text>
        <text x={449} y={114} textAnchor="middle" fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>{submitted ? "Unique PIN: x = 18" : "gcd(5, 7) = 1 → unique"}</text>
      </svg>
    );
  }

  if (lock.visual === "euler") {
    const boxes = [
      { x: 16, t: "STEP 1 · TOTIENT", v: "φ(20) = 2·4 = 8", s: "20 = 2² · 5", col: "var(--cb-teal)" },
      { x: 196, t: "STEP 2 · FOLD EXP", v: "82 = 10·8 + 2", s: "7⁸ ≡ 1 (mod 20)", col: "var(--cb-amber)" },
      { x: 376, t: "STEP 3 · RESIDUE", v: submitted ? "7² = 49 ≡ 9" : "7² mod 20 = ?", s: "Reduce final power", col: submitted ? "var(--cb-sage)" : "var(--cb-teal)" },
    ];
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 144" role="img" aria-label="Euler theorem exponent folding pipeline for 7 to the 82 modulo 20">
        {boxes.map((b, i) => (
          <g key={b.t}>
            <rect x={b.x} y={22} width={148} height={98} rx={8} fill="var(--card)" stroke={b.col} strokeWidth={1.4} />
            <text x={b.x + 74} y={46} textAnchor="middle" fontSize="10.5" fontWeight={700} style={{ fill: b.col }}>{b.t}</text>
            <text x={b.x + 74} y={76} textAnchor="middle" fontSize="13.5" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: "var(--foreground)" }}>{b.v}</text>
            <text x={b.x + 74} y={102} textAnchor="middle" fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>{b.s}</text>
            {i < 2 && <line x1={b.x + 148} y1={71} x2={b.x + 180} y2={71} stroke="var(--muted-foreground)" strokeWidth={1.6} />}
          </g>
        ))}
      </svg>
    );
  }

  const tumblers = [
    { y: 18, eq: "x ≡ 2 (mod 3)", wt: "M₁ = 35", col: "var(--cb-teal)" },
    { y: 64, eq: "x ≡ 3 (mod 5)", wt: "M₂ = 21", col: "var(--cb-amber)" },
    { y: 110, eq: "x ≡ 2 (mod 7)", wt: "M₃ = 15", col: "var(--cb-sage)" },
  ];
  return (
    <svg className="cb-game-svg" viewBox="0 0 540 162" role="img" aria-label="Three modulus Chinese Remainder Theorem vault schematic">
      {tumblers.map((t) => (
        <g key={t.eq}>
          <rect x={16} y={t.y} width={236} height={36} rx={7} fill="var(--card)" stroke={t.col} strokeWidth={1.3} />
          <text x={30} y={t.y + 22} fontSize="12" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: "var(--foreground)" }}>{t.eq}</text>
          <text x={238} y={t.y + 22} textAnchor="end" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: t.col }}>{t.wt}</text>
          <line x1={252} y1={t.y + 18} x2={316} y2={82} stroke={t.col} strokeWidth={1.5} />
        </g>
      ))}
      <rect x={316} y={24} width={208} height={116} rx={10} fill="var(--card)" stroke={submitted ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={1.6} />
      <text x={420} y={50} textAnchor="middle" fontSize="11" fontWeight={700} style={{ fill: "var(--cb-teal)" }}>MASTER VAULT CORE</text>
      <text x={420} y={78} textAnchor="middle" fontSize="15" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: submitted ? "var(--cb-sage)" : "var(--foreground)" }}>
        {submitted ? "x = 23 (mod 105)" : "M = 3·5·7 = 105"}
      </text>
      <text x={420} y={104} textAnchor="middle" fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>Pairwise coprime moduli</text>
      <text x={420} y={124} textAnchor="middle" fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>Unique solution in {"{0, …, 104}"}</text>
    </svg>
  );
}

export function DmModularVaultGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [fastCracks, setFastCracks] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [guess, setGuess] = useState(LOCKS[0].dial?.init ?? 0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean; fast: boolean }>(null);
  const [done, setDone] = useState(false);

  const lock = LOCKS[roundIdx];
  const maxScore = LOCKS.length;
  const dial = lock.dial;

  useEffect(() => { setGuess(lock.dial?.init ?? 0); setPickedId(null); setSubmitted(null); setElapsedSec(0); }, [roundIdx, lock]);

  useEffect(() => {
    if (done || submitted) return;
    const timer = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [done, submitted, roundIdx]);

  const recordAnswer = (ok: boolean) => {
    const fast = ok && elapsedSec <= 30;
    setSubmitted({ correct: ok, fast });
    setScore((s) => (ok ? s + 1 : s));
    setStreak((st) => (ok ? st + 1 : 0));
    if (fast) setFastCracks((f) => f + 1);
  };

  const submitDial = () => { if (dial && !submitted) recordAnswer(guess === dial.exact); };
  const submitChoice = (ch: VaultChoice) => { if (!submitted) { setPickedId(ch.id); recordAnswer(ch.correct); } };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => {
    setRoundIdx(0); setScore(0); setStreak(0); setFastCracks(0); setElapsedSec(0);
    setGuess(LOCKS[0].dial?.init ?? 0); setPickedId(null); setSubmitted(null); setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Lock size={13} aria-hidden /><span>Number Theory Mini-Game · Modular Vault</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Lock {roundIdx + 1} / {maxScore}</span>}
          {!done && <span className="cb-pill cb-tabular"><Clock size={12} aria-hidden /><span>{elapsedSec}s</span></span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest} onRestart={handleRestart}
          summary={`You cracked Fermat exponent reductions, Extended Euclid inverses, zero-divisor congruence audits, Euler's totient theorem, and 2- and 3-modulus Chinese Remainder locks (${fastCracks} fast cracks ≤ 30s).`}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill">{lock.title}</span>
            <span className="cb-pill cb-pill-teal">{lock.badge}</span>
          </div>
          <div className="cb-game-stage"><VaultStageSvg lock={lock} guess={guess} submitted={submitted} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md">{lock.promptMd}</Markdown></div>

          {dial ? (
            <div className="cb-game-controls">
              <div className="cb-game-slider-row">
                <button type="button" className="cb-step-btn" style={TAP} disabled={Boolean(submitted) || guess <= dial.min} aria-label="Decrease vault dial" onClick={() => setGuess((v) => Math.max(dial.min, v - 1))}>−</button>
                <input type="range" className="cb-game-slider" style={TAP} min={dial.min} max={dial.max} step={1} value={guess} disabled={Boolean(submitted)} aria-label={dial.label} onChange={(e) => setGuess(Number(e.target.value))} />
                <button type="button" className="cb-step-btn" style={TAP} disabled={Boolean(submitted) || guess >= dial.max} aria-label="Increase vault dial" onClick={() => setGuess((v) => Math.min(dial.max, v + 1))}>+</button>
                <span className="cb-game-readout">x = {guess}</span>
              </div>
              {!submitted && <div><button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={submitDial}>Test Vault Combination</button></div>}
            </div>
          ) : (
            <div className="cb-ex-options" role="group" aria-label="Vault lock choices">
              {(lock.choices ?? []).map((ch, idx) => {
                const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
                return (
                  <button key={ch.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => submitChoice(ch)}>
                    <span className="cb-ex-key">{KEYS[idx]}</span>
                    <div className="cb-ex-option-body"><Markdown className="cb-md cb-md-inline">{ch.labelMd}</Markdown></div>
                    {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                    {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                  </button>
                );
              })}
            </div>
          )}

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body">
                  {submitted.fast && <span className="cb-pill cb-pill-success" style={{ marginBottom: 6 }}>Fast Crack ({elapsedSec}s)</span>}
                  <Markdown className="cb-md cb-md-inline">{lock.explanation}</Markdown>
                </div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Vault Score" : "Next Vault Lock"}</span>
                  <ArrowRight size={14} aria-hidden />
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
