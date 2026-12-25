import { useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, makeProjector, type PlotViewport } from "./game-shared";

type VisualKind = "negtemp" | "chempot" | "helmholtz" | "gibbs" | "quantum" | "ising";

interface OracleChoice {
  id: string;
  label: string;
  correct: boolean;
}

interface OracleCase {
  id: string;
  visual: VisualKind;
  title: string;
  pills: Array<{ text: string; tone?: "teal" | "warn" }>;
  promptMd: string;
  choices: OracleChoice[];
  explanation: string;
}

const TAP = { minHeight: 44 };

const CASES: OracleCase[] = [
  {
    id: "neg-temp-flow",
    visual: "negtemp",
    title: "Scenario #1 · Inverted Spin System Meets Copper",
    pills: [{ text: "Spin Lattice TA = −200 K", tone: "warn" }, { text: "Copper Block TB = +300 K", tone: "teal" }],
    promptMd: "A population-inverted two-state paramagnet ($T_A = -200\\,\\text{K}$, where $\\partial S_A/\\partial U_A < 0$) is placed in thermal contact with copper at $T_B = +300\\,\\text{K}$. Predict the heat flow and entropy signs:",
    choices: [
      { id: "a", label: "Heat flows B → A because +300 K is arithmetically greater than −200 K", correct: false },
      { id: "b", label: "Heat flows A → B, and BOTH ΔSA > 0 and ΔSB > 0 so ΔStot > 0", correct: true },
      { id: "c", label: "No heat flows because negative temperatures are permanently frozen", correct: false },
      { id: "d", label: "Heat flows A → B while ΔSA < 0 cancels ΔSB > 0", correct: false },
    ],
    explanation: "Because $1/T_A = -0.005\\,\\text{K}^{-1} < 1/T_B = +0.0033\\,\\text{K}^{-1}$, losing energy **increases** the spin lattice's entropy ($\\partial S_A/\\partial U_A < 0$) while gaining energy increases copper's entropy too. Negative temperatures are **hotter than $+\\infty$**!",
  },
  {
    id: "diffusive-mu",
    visual: "chempot",
    title: "Scenario #2 · Diffusive Membrane at Equal T",
    pills: [{ text: "T = 300 K (Isothermal)" }, { text: "μA = −0.32 eV", tone: "warn" }, { text: "μB = −0.45 eV", tone: "teal" }],
    promptMd: "Two ideal-gas chambers at the **same temperature** $T = 300\\,\\text{K}$ open a particle-permeable membrane. Chamber $A$ has $\\mu_A = -0.32\\,\\text{eV}$ and Chamber $B$ has $\\mu_B = -0.45\\,\\text{eV}$. Which way do particles flow?",
    choices: [
      { id: "a", label: "Particles flow A → B (from higher μ = −0.32 eV to lower μ = −0.45 eV) with ΔStot > 0", correct: true },
      { id: "b", label: "Particles flow B → A because |−0.45| > |−0.32|", correct: false },
      { id: "c", label: "No net flow occurs whenever TA = TB", correct: false },
      { id: "d", label: "Particles flow A → B while ΔStot < 0 because μ is negative", correct: false },
    ],
    explanation: "At fixed $T$ and $V$, $dS_{\\text{tot}} = \\frac{\\mu_A - \\mu_B}{T}\\,dN_B$. Since $-0.32 > -0.45$, $\\mu_A - \\mu_B = +0.13\\,\\text{eV} > 0$, so spontaneous diffusion sends particles **$A \\to B$** until $\\mu_A = \\mu_B$!",
  },
  {
    id: "protein-helmholtz",
    visual: "helmholtz",
    title: "Scenario #3 · Spontaneous Protein Folding at Fixed (T, V)",
    pills: [{ text: "T = 300 K Bath" }, { text: "ΔU = −40 kJ", tone: "teal" }, { text: "ΔSsys = −80 J/K", tone: "warn" }],
    promptMd: "Inside a constant-$(T, V, N)$ bath at $300\\,\\text{K}$, a chain folds into an ordered state with $\\Delta S_{\\text{sys}} = -80\\,\\text{J/K} < 0$ while releasing $\\Delta U = -40\\,\\text{kJ}$. Diagnose $\\Delta F$ and $\\Delta S_{\\text{univ}}$:",
    choices: [
      { id: "a", label: "Forbidden by the Second Law because ΔSsys < 0", correct: false },
      { id: "b", label: "ΔF = +16 kJ > 0 so folding requires external work input", correct: false },
      { id: "c", label: "ΔF = −16 kJ < 0 and ΔSuniv = +53.3 J/K > 0 — spontaneous!", correct: true },
      { id: "d", label: "ΔF = −40 kJ because entropy does not enter Helmholtz free energy", correct: false },
    ],
    explanation: "$\\Delta F = \\Delta U - T\\Delta S_{\\text{sys}} = -40\\,\\text{kJ} - (300)(-0.080\\,\\text{kJ/K}) = -16\\,\\text{kJ} < 0$. The $40\\,\\text{kJ}$ dumped into the bath raises bath entropy by $+133.3\\,\\text{J/K}$, giving $\\Delta S_{\\text{univ}} = -\\Delta F/T = +53.3\\,\\text{J/K} > 0$.",
  },
  {
    id: "gibbs-ice",
    visual: "gibbs",
    title: "Scenario #4 · High-Pressure Ice Coexistence",
    pills: [{ text: "0 °C Coexistence" }, { text: "vice > vliq", tone: "warn" }, { text: "Isothermal Compression" }],
    promptMd: "Ice ($v_{\\text{ice}} > v_{\\text{liq}}$) and liquid water coexist at $0^\\circ\\text{C}, 1\\,\\text{atm}$ ($\\mu_{\\text{ice}} = \\mu_{\\text{liq}}$). If you compress the mixture isothermally to high pressure $P \\gg 1\\,\\text{atm}$, what happens to $\\Delta G_{\\text{melt}} = \\mu_{\\text{liq}} - \\mu_{\\text{ice}}$?",
    choices: [
      { id: "a", label: "ΔGmelt > 0 — extra pressure forces liquid water to freeze into ice", correct: false },
      { id: "b", label: "ΔGmelt < 0 — ice melts because (∂μ/∂P)T = v raises μice faster than μliq", correct: true },
      { id: "c", label: "ΔGmelt = 0 — pressure cannot shift a phase boundary at constant T", correct: false },
      { id: "d", label: "Both phases sublimate because Gibbs free energy decreases with pressure", correct: false },
    ],
    explanation: "From $dG = -S\\,dT + V\\,dP$, $(\\partial \\mu/\\partial P)_T = v$. Because ice is less dense ($v_{\\text{ice}} > v_{\\text{liq}}$), increasing $P$ raises $\\mu_{\\text{ice}}$ more steeply than $\\mu_{\\text{liq}}$, making $\\Delta G_{\\text{melt}} < 0$ and driving melting!",
  },
  {
    id: "quantum-regime",
    visual: "quantum",
    title: "Scenario #5 · Classical vs. Degenerate Quantum Gas",
    pills: [{ text: "Cu e⁻: λth = 4.3 nm, d = 0.23 nm", tone: "warn" }, { text: "N₂ Gas: λth = 0.019 nm, d = 3.4 nm", tone: "teal" }],
    promptMd: "Compare room-temperature conduction electrons in copper ($\\lambda_{\\text{th}} \\approx 4.3\\,\\text{nm}, d \\approx 0.23\\,\\text{nm}$) against atmospheric $\\text{N}_2$ gas ($\\lambda_{\\text{th}} \\approx 0.019\\,\\text{nm}, d \\approx 3.4\\,\\text{nm}$). Classify both regimes:",
    choices: [
      { id: "a", label: "Both are classical Maxwell–Boltzmann gases because T = 300 K is warm", correct: false },
      { id: "b", label: "Electrons are classical (small mass), while heavy N₂ molecules are quantum degenerate", correct: false },
      { id: "c", label: "Cu electrons have λth ≫ d (degenerate Fermi–Dirac); N₂ has λth ≪ d (classical Boltzmann)", correct: true },
      { id: "d", label: "Cu electrons condense into a Bose–Einstein condensate at 300 K", correct: false },
    ],
    explanation: "Quantum degeneracy activates when thermal wavepackets overlap ($n\\lambda_{\\text{th}}^3 = (\\lambda_{\\text{th}}/d)^3 \\gtrsim 1$). In copper, $(\\lambda_{\\text{th}}/d)^3 \\approx 6{,}500 \\gg 1$ (deep Fermi–Dirac sea, $T \\ll T_F$); in $\\text{N}_2$, $(\\lambda_{\\text{th}}/d)^3 \\sim 10^{-7} \\ll 1$ (purely classical).",
  },
  {
    id: "ising-criticality",
    visual: "ising",
    title: "Scenario #6 · Cooling a 2D Ising Magnet Across Tc",
    pills: [{ text: "2D Square Lattice · B = 0" }, { text: "kBTc / J ≈ 2.269", tone: "teal" }, { text: "T: 1.4 Tc → 0.7 Tc", tone: "warn" }],
    promptMd: "A zero-field 2D Ising ferromagnet cools from $1.4\\,T_c$ down to $0.7\\,T_c$. What happens to $F = U - TS$, the spontaneous order parameter $|M|$, and correlation length $\\xi$?",
    choices: [
      { id: "a", label: "Below Tc, bond energy U beats entropy TS in F = U − TS; |M| rises continuously as ξ diverges at Tc", correct: true },
      { id: "b", label: "|M| remains identically zero at all T > 0 in 2D, just like a 1D spin chain", correct: false },
      { id: "c", label: "Entropy maximization wins below Tc, shattering domains into uncorrelated spins", correct: false },
      { id: "d", label: "Correlation length ξ drops to zero right at Tc while F jumps discontinuously", correct: false },
    ],
    explanation: "Unlike 1D chains, a 2D lattice pays domain-wall energy $\\propto L$ that outweighs wall entropy below Onsager's $T_c$. Minimizing $F = U - TS$ breaks $\\mathbb{Z}_2$ symmetry continuously ($|M| \\propto (T_c - T)^{1/8}$) with diverging $\\xi$ right at $T_c$!",
  },
];

function OracleVisualSvg({ kind }: { kind: VisualKind }) {
  if (kind === "negtemp") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 180" role="img" aria-label="Inverted spin entropy arch with negative slope meeting copper positive slope">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Entropy Slopes 1/T = ∂S/∂U at Contact</text>
        <rect x={16} y={30} width={236} height={136} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={30} y={48} style={{ fill: "var(--cb-rose)", fontSize: 11, fontWeight: 700 }}>System A: Inverted Spins (TA = −200 K)</text>
        <path d="M40,146 Q134,46 228,146" fill="none" stroke="var(--foreground)" strokeWidth={2} />
        <line x1={164} y1={90} x2={220} y2={132} stroke="var(--cb-rose)" strokeWidth={2.4} />
        <circle cx={192} cy={111} r={5} fill="var(--cb-rose)" stroke="var(--card)" strokeWidth={1.6} />
        <text x={134} y={158} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Slope &lt; 0: losing U raises SA!</text>
        <text x={270} y={102} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 13, fontWeight: 700 }}>Q ?</text>
        <rect x={288} y={30} width={236} height={136} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={302} y={48} style={{ fill: "var(--cb-teal)", fontSize: 11, fontWeight: 700 }}>System B: Copper Block (TB = +300 K)</text>
        <path d="M312,146 Q380,82 496,64" fill="none" stroke="var(--foreground)" strokeWidth={2} />
        <line x1={356} y1={112} x2={428} y2={78} stroke="var(--cb-teal)" strokeWidth={2.4} />
        <circle cx={392} cy={95} r={5} fill="var(--cb-teal)" stroke="var(--card)" strokeWidth={1.6} />
        <text x={406} y={158} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Slope &gt; 0: gaining U raises SB!</text>
      </svg>
    );
  }
  if (kind === "chempot") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 180" role="img" aria-label="Two isothermal gas chambers with chemical potential levels">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Isothermal Diffusive Contact (T = 300 K)</text>
        <rect x={24} y={32} width={220} height={134} rx={8} fill="var(--cb-amber-soft)" stroke="var(--cb-amber)" />
        <text x={134} y={54} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 700 }}>Chamber A (Denser)</text>
        <line x1={48} y1={82} x2={220} y2={82} stroke="var(--cb-amber)" strokeWidth={2.5} />
        <text x={134} y={76} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 11.5, fontWeight: 700, fontFamily: "var(--font-mono)" }}>μA = −0.32 eV (Higher)</text>
        <text x={134} y={148} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Higher μ = steeper entropy gain on exit</text>
        <line x1={270} y1={32} x2={270} y2={166} stroke="var(--foreground)" strokeWidth={2} strokeDasharray="5 4" />
        <text x={270} y={104} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 700 }}>ΔN ?</text>
        <rect x={296} y={32} width={220} height={134} rx={8} fill="var(--cb-teal-soft)" stroke="var(--cb-teal)" />
        <text x={406} y={54} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 700 }}>Chamber B (Diluter)</text>
        <line x1={320} y1={124} x2={492} y2={124} stroke="var(--cb-teal)" strokeWidth={2.5} />
        <text x={406} y={118} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 11.5, fontWeight: 700, fontFamily: "var(--font-mono)" }}>μB = −0.45 eV (Lower)</text>
        <text x={406} y={148} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>More empty phase-space states</text>
      </svg>
    );
  }
  if (kind === "helmholtz") {
    const rows = [
      { label: "Energy release ΔU", val: "−40 kJ", w: 200, color: "var(--cb-teal)" },
      { label: "Entropy penalty −TΔS", val: "+24 kJ", w: 120, color: "var(--cb-amber)" },
      { label: "Net Free Energy ΔF", val: "−16 kJ", w: 80, color: "var(--cb-sage)" },
    ];
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 180" role="img" aria-label="Helmholtz free energy budget ΔF = ΔU minus TΔS">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Helmholtz Budget at Fixed (T = 300 K, V, N)</text>
        <line x1={270} y1={34} x2={270} y2={156} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
        <text x={270} y={170} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>0 kJ</text>
        {rows.map((r, i) => {
          const isNeg = r.val.startsWith("−");
          const x = isNeg ? 270 - r.w : 270;
          return (
            <g key={r.label}>
              <text x={16} y={62 + i * 40} style={{ fill: "var(--foreground)", fontSize: 11 }}>{r.label}</text>
              <rect x={x} y={48 + i * 40} width={r.w} height={20} rx={3} fill={r.color} />
              <text x={isNeg ? x - 6 : x + r.w + 6} y={62 + i * 40} textAnchor={isNeg ? "end" : "start"} style={{ fill: r.color, fontSize: 11.5, fontWeight: 700, fontFamily: "var(--font-mono)" }}>{r.val}</text>
            </g>
          );
        })}
      </svg>
    );
  }
  if (kind === "gibbs") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 180" role="img" aria-label="Chemical potential versus pressure for ice and liquid water">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Chemical Potential μ(P) at T = 0 °C · Slope = Molar Volume v</text>
        <rect x={44} y={30} width={466} height={120} fill="var(--card)" stroke="var(--border)" />
        <line x1={80} y1={134} x2={470} y2={42} stroke="var(--cb-rose)" strokeWidth={2.5} />
        <line x1={80} y1={112} x2={470} y2={66} stroke="var(--cb-teal)" strokeWidth={2.5} />
        <circle cx={196} cy={98} r={5.5} fill="var(--foreground)" stroke="var(--card)" strokeWidth={1.8} />
        <line x1={196} y1={98} x2={196} y2={150} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
        <text x={196} y={165} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>1 atm (Coexistence)</text>
        <text x={464} y={39} textAnchor="end" style={{ fill: "var(--cb-rose)", fontSize: 11, fontWeight: 700 }}>Ice (steeper slope vice)</text>
        <text x={464} y={84} textAnchor="end" style={{ fill: "var(--cb-teal)", fontSize: 11, fontWeight: 700 }}>Liquid (lower μ at high P!)</text>
        <text x={410} y={165} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 600 }}>High Pressure P →</text>
      </svg>
    );
  }
  if (kind === "quantum") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 180" role="img" aria-label="Overlapping quantum wavepackets in copper versus isolated classical nitrogen molecules">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Thermal Wavepacket Overlap: λth vs Mean Spacing d</text>
        <rect x={16} y={30} width={244} height={138} rx={8} fill="var(--cb-amber-soft)" stroke="var(--cb-amber)" />
        <text x={138} y={50} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 700 }}>Copper Electrons (300 K)</text>
        {[82, 118, 154, 190].map((cx) => (
          <circle key={cx} cx={cx} cy={104} r={34} fill="color-mix(in oklab, var(--cb-amber) 24%, transparent)" stroke="var(--cb-amber)" strokeWidth={1.4} />
        ))}
        <text x={138} y={156} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 11, fontWeight: 700 }}>λth = 4.3 nm ≫ d = 0.23 nm</text>
        <rect x={280} y={30} width={244} height={138} rx={8} fill="var(--cb-teal-soft)" stroke="var(--cb-teal)" />
        <text x={402} y={50} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 700 }}>Nitrogen Gas N₂ (300 K, 1 atm)</text>
        {[324, 376, 428, 480].map((cx) => (
          <circle key={cx} cx={cx} cy={104} r={4.5} fill="var(--cb-teal)" />
        ))}
        <text x={402} y={156} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 11, fontWeight: 700 }}>λth = 0.019 nm ≪ d = 3.4 nm</text>
      </svg>
    );
  }
  const vp: PlotViewport = { width: 540, height: 180, padL: 48, padR: 20, padT: 28, padB: 28, xMin: 0.4, xMax: 1.6, yMin: 0, yMax: 1.1 };
  const { toX, toY } = makeProjector(vp);
  const magPts: string[] = [];
  for (let i = 0; i <= 60; i++) {
    const tr = 0.4 + (1.2 * i) / 60;
    const m = tr >= 1 ? 0 : Math.pow(Math.max(0, 1 - Math.pow(Math.sinh(2 / (tr * 2.269185)), -4)), 0.125);
    magPts.push(`${i === 0 ? "M" : "L"}${toX(tr).toFixed(1)},${toY(m).toFixed(1)}`);
  }
  return (
    <svg className="cb-game-svg" viewBox="0 0 540 180" role="img" aria-label="2D Ising spontaneous magnetization order parameter versus T over Tc">
      <text x={48} y={18} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>2D Ising Order Parameter |M(T)| Across Tc</text>
      <rect x={vp.padL} y={vp.padT} width={vp.width - vp.padL - vp.padR} height={vp.height - vp.padT - vp.padB} fill="var(--card)" stroke="var(--border)" />
      <line x1={toX(1.0)} y1={vp.padT} x2={toX(1.0)} y2={vp.height - vp.padB} stroke="var(--cb-rose)" strokeWidth={1.5} strokeDasharray="4 3" />
      <path d={magPts.join(" ")} fill="none" stroke="var(--cb-teal)" strokeWidth={2.5} />
      <circle cx={toX(0.7)} cy={toY(0.98)} r={5} fill="var(--cb-teal)" stroke="var(--card)" strokeWidth={1.6} />
      <circle cx={toX(1.4)} cy={toY(0)} r={5} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={1.6} />
      <text x={toX(1.0) + 6} y={vp.padT + 16} style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>Tc (ξ → ∞)</text>
      {[0.5, 0.7, 1.0, 1.4].map((t) => (
        <text key={t} x={toX(t)} y={170} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5, fontFamily: "var(--font-mono)" }}>{t.toFixed(1)} Tc</text>
      ))}
    </svg>
  );
}

export function ThEntropyOracleGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const cur = CASES[roundIdx];
  const maxScore = CASES.length;

  const submitChoice = (ch: OracleChoice) => {
    if (submitted) return;
    setPickedId(ch.id);
    setSubmitted({ correct: ch.correct });
    setScore((s) => (ch.correct ? s + 1 : s));
    setStreak((st) => (ch.correct ? st + 1 : 0));
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else {
      setRoundIdx((i) => i + 1);
      setPickedId(null);
      setSubmitted(null);
    }
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Statistical Mechanics Mini-Game · Entropy Oracle</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Case {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest}
          summary="You predicted negative-temperature heat flow, chemical-potential diffusion, Helmholtz and Gibbs spontaneity signs, quantum degeneracy, and 2D Ising criticality."
          onRestart={() => { setRoundIdx(0); setScore(0); setStreak(0); setPickedId(null); setSubmitted(null); setDone(false); }}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill">{cur.title}</span>
            {cur.pills.map((p) => (
              <span key={p.text} className={`cb-pill cb-tabular ${p.tone === "teal" ? "cb-pill-teal" : p.tone === "warn" ? "cb-pill-warn" : ""}`}>{p.text}</span>
            ))}
          </div>
          <div className="cb-game-stage"><OracleVisualSvg kind={cur.visual} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{cur.promptMd}</Markdown></div>
          <div className="cb-ex-options" role="group" aria-label="Thermodynamic diagnosis options">
            {cur.choices.map((ch, idx) => {
              const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
              return (
                <button key={ch.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => submitChoice(ch)}>
                  <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                  <span className="cb-ex-option-body">{ch.label}</span>
                  {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                  {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                </button>
              );
            })}
          </div>
          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{cur.explanation}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Scenario"}</span>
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
