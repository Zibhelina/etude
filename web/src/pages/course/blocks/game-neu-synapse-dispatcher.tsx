import { useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, makeProjector, type PlotViewport } from "./game-shared";

type VisualKind = "ampa" | "m2" | "shunting" | "benzo" | "nmda" | "isolate";
interface DispatchChoice { id: string; label: string; correct: boolean }
interface DispatchCase {
  id: string; visual: VisualKind; title: string;
  pills: Array<{ text: string; tone?: "teal" | "warn" }>;
  promptMd: string; choices: DispatchChoice[]; explanation: string;
}

const TAP = { minHeight: 44 };

const CASES: DispatchCase[] = [
  {
    id: "fast-ampa", visual: "ampa", title: "Dispatch #1 · Fast Sub-Millisecond EPSP at Rest",
    pills: [{ text: "Vrest −70 mV" }, { text: "Extracellular Mg²⁺ 1 mM", tone: "warn" }, { text: "Target: 2 ms EPSP", tone: "teal" }],
    promptMd: "A resting cortical pyramidal cell ($V_m = -70\\text{ mV}$) needs a **fast, sub-millisecond depolarizing EPSP** despite normal extracellular $\\text{Mg}^{2+}$. Which ligand–receptor pair achieves this?",
    choices: [
      { id: "a", label: "Glutamate $\\to$ **AMPA receptor** (fast nonselective $\\text{Na}^+/\\text{K}^+$ pore, $E_{\\text{rev}} \\approx 0\\text{ mV}$)", correct: true },
      { id: "b", label: "Glutamate $\\to$ **NMDA receptor alone** while holding $V_m = -70\\text{ mV}$", correct: false },
      { id: "c", label: "GABA $\\to$ **$\\text{GABA}_B$ GPCR** ($\\text{G}_{i/o}$-coupled GIRK $\\text{K}^+$ channel)", correct: false },
      { id: "d", label: "Glycine $\\to$ **Glycine receptor** (ionotropic $\\text{Cl}^-$ channel, $E_{\\text{Cl}} = -74\\text{ mV}$)", correct: false },
    ],
    explanation: "At $-70\\text{ mV}$, extracellular $\\text{Mg}^{2+}$ plugs NMDA pores, so fast central excitatory transmission relies on **AMPA receptors**, which open within $< 1\\text{ ms}$ to admit $\\text{Na}^+$ ($E_{\\text{rev}} \\approx 0\\text{ mV}$).",
  },
  {
    id: "m2-heart", visual: "m2", title: "Dispatch #2 · First Law Paradox: Slowing the Heart",
    pills: [{ text: "Ligand: Acetylcholine", tone: "teal" }, { text: "SA-Node Pacemaker" }, { text: "Target: Slow K⁺ Outflow", tone: "warn" }],
    promptMd: "The **same acetylcholine (ACh)** molecule that twitches skeletal muscle in $1\\text{ ms}$ must now **hyperpolarize and slow** cardiac SA-node pacemaker cells over $200\\text{–}400\\text{ ms}$. Dispatch the postsynaptic receptor:",
    choices: [
      { id: "a", label: "**Nicotinic ACh receptor (nAChR)** — pentameric ligand-gated $\\text{Na}^+/\\text{K}^+$ channel", correct: false },
      { id: "b", label: "**$\\text{M}_2$ Muscarinic GPCR** — $\\text{G}_{i/o}$ releases $\\text{G}_{\\beta\\gamma}$ to open **GIRK $\\text{K}^+$ channels**", correct: true },
      { id: "c", label: "**AMPA receptor** — permeable to $\\text{Na}^+$ with $E_{\\text{rev}} = 0\\text{ mV}$", correct: false },
      { id: "d", label: "**Acetylcholinesterase inhibitor** applied to nicotinic neuromuscular junctions", correct: false },
    ],
    explanation: "The **First Law of Neuropharmacology** states that the postsynaptic receptor—not the transmitter—sets the response. On heart pacemaker cells, ACh binds **$\\text{M}_2$ metabotropic GPCRs**, whose $\\text{G}_{\\beta\\gamma}$ subunits open outward **GIRK $\\text{K}^+$ channels**, pulling $V_m$ toward $E_{\\text{K}}$.",
  },
  {
    id: "shunting", visual: "shunting", title: "Dispatch #3 · Silent Voltage, Halved EPSP",
    pills: [{ text: "Vrest −68 mV" }, { text: "ECl −68 mV", tone: "teal" }, { text: "EPSP Cut 55%", tone: "warn" }],
    promptMd: "Dispatch an inhibitory conductance when $E_{\\text{Cl}} = V_{\\text{rest}} = -68\\text{ mV}$: firing it alone produces **zero voltage change ($0\\text{ mV}$)**, yet paired with a nearby EPSP it **cuts the EPSP in half** by collapsing input resistance $R_{\\text{in}}$.",
    choices: [
      { id: "a", label: "Apply **TTX** to block dendritic voltage-gated $\\text{Na}^+$ channels", correct: false },
      { id: "b", label: "Activate **$\\text{G}_s$-coupled $\\beta$-adrenergic receptors** to elevate cAMP", correct: false },
      { id: "c", label: "GABA $\\to$ **$\\text{GABA}_A$ $\\text{Cl}^-$ channels** driving **divisive shunting inhibition**", correct: true },
      { id: "d", label: "Glutamate $\\to$ **Kainate receptors** raising excitatory membrane conductance", correct: false },
    ],
    explanation: "Even when $V_m - E_{\\text{Cl}} = 0$ (zero driving force at rest), opening **$\\text{GABA}_A$ $\\text{Cl}^-$ pores** dramatically increases total membrane conductance $g_{\\text{tot}}$ (slashing $R_{\\text{in}} = 1/g_{\\text{tot}}$), shunting incoming excitatory currents out of the dendrite.",
  },
  {
    id: "benzo-ceiling", visual: "benzo", title: "Dispatch #4 · Ceiling-Capped GABA Potentiation",
    pills: [{ text: "Target: Boost GABA-A" }, { text: "Must Preserve Ceiling", tone: "teal" }, { text: "Avoid Direct Agonism", tone: "warn" }],
    promptMd: "Select a clinical modulator that **enhances endogenous $\\text{GABA}_A$ inhibition** while retaining a built-in safety ceiling—never forcing $\\text{Cl}^-$ pores open in the absence of released GABA:",
    choices: [
      { id: "a", label: "**Benzodiazepine** — positive allosteric modulator raising $\\text{GABA}_A$ **opening frequency** only with GABA", correct: true },
      { id: "b", label: "**High-dose barbiturate** — prolongs open time and acts as a **direct $\\text{GABA}_A$ agonist** without GABA", correct: false },
      { id: "c", label: "**Bicuculline** — competitive antagonist at the orthosteric GABA binding pocket", correct: false },
      { id: "d", label: "**Picrotoxin** — noncompetitive blocker plugging the $\\text{GABA}_A$ $\\text{Cl}^-$ pore", correct: false },
    ],
    explanation: "**Benzodiazepines** bind a distinct allosteric site and require endogenous GABA to increase channel opening frequency, capping maximal respiratory suppression. **Barbiturates** directly open $\\text{GABA}_A$ channels at high doses with no ceiling, explaining their steep overdose lethality.",
  },
  {
    id: "nmda-coincide", visual: "nmda", title: "Dispatch #5 · Unlocking Spine Ca²⁺ Coincidence",
    pills: [{ text: "Glutamate Bound" }, { text: "Mg²⁺ Plug Active", tone: "warn" }, { text: "Target: Spine Ca²⁺ Surge", tone: "teal" }],
    promptMd: "Presynaptic glutamate is already bound to postsynaptic **NMDA receptors**, yet at $V_m = -70\\text{ mV}$ almost zero $\\text{Ca}^{2+}$ enters the spine. What completes **molecular coincidence detection**?",
    choices: [
      { id: "a", label: "Hyperpolarize the spine to $-90\\text{ mV}$ to increase electrical attraction for $\\text{Ca}^{2+}$", correct: false },
      { id: "b", label: "Apply **APV** to stabilize the open GluN1/GluN2 conformation", correct: false },
      { id: "c", label: "Add extracellular $\\text{Mg}^{2+}$ up to $10\\text{ mM}$ to shield negative surface charges", correct: false },
      { id: "d", label: "**Postsynaptic depolarization** (expelling the $\\text{Mg}^{2+}$ pore plug) plus co-agonist **glycine / D-serine**", correct: true },
    ],
    explanation: "NMDA receptors require **both** chemical ligands (glutamate + glycine/D-serine) **and** postsynaptic depolarization (via AMPA EPSPs or a backpropagating spike) to electrostatically expel $\\text{Mg}^{2+}$ from the pore and admit plasticity-triggering $\\text{Ca}^{2+}$.",
  },
  {
    id: "isolate-nmda", visual: "isolate", title: "Dispatch #6 · Isolate the Pure Slow NMDA EPSC",
    pills: [{ text: "CA1 Slice Recording" }, { text: "Mixed AMPA + NMDA + GABA" }, { text: "Target: Pure 120 ms NMDA", tone: "teal" }],
    promptMd: "You are voltage-clamping a CA1 neuron at $+40\\text{ mV}$ (removing $\\text{Mg}^{2+}$ block) during Schaffer collateral stimulation. Which pharmacological cocktail isolates the **pure slow NMDA current** ($50\\text{–}200\\text{ ms}$)?",
    choices: [
      { id: "a", label: "**APV** alone (blocks NMDA) + **TEA** (blocks voltage-gated $\\text{K}^+$)", correct: false },
      { id: "b", label: "**CNQX / NBQX** (blocks fast AMPA) + **Bicuculline** (blocks $\\text{GABA}_A$ inhibition)", correct: true },
      { id: "c", label: "**TTX** (blocks presynaptic axonal $\\text{Na}_v$ channels) + **Curare** (blocks nAChR)", correct: false },
      { id: "d", label: "**EAAT2 blocker** alone to flood the cleft with extra glutamate", correct: false },
    ],
    explanation: "**CNQX/NBQX** selectively eliminates the fast $5\\text{ ms}$ AMPA spike while **Bicuculline** removes contaminating $\\text{GABA}_A$ IPSCs, leaving behind the pure slow NMDA EPSC (which then vanishes completely if you subsequently add APV).",
  },
];

function SynapseSvg({ kind }: { kind: VisualKind }) {
  if (kind === "ampa") {
    const vp: PlotViewport = { width: 256, height: 152, padL: 36, padR: 12, padT: 22, padB: 24, xMin: 0, xMax: 16, yMin: -74, yMax: -50 };
    const { toX, toY } = makeProjector(vp);
    const pts = Array.from({ length: 65 }, (_, i) => {
      const t = (16 * i) / 64;
      const v = t <= 2 ? -70 : -70 + 15 * ((t - 2) / 1.8) * Math.exp(1 - (t - 2) / 1.8);
      return `${i === 0 ? "M" : "L"}${toX(t).toFixed(1)},${toY(v).toFixed(1)}`;
    }).join(" ");
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Resting synapse with Mg2+ plugged NMDA versus fast AMPA EPSP">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Postsynaptic Membrane at −70 mV vs Target EPSP</text>
        <rect x={16} y={32} width={236} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
        <rect x={28} y={86} width={212} height={16} rx={3} fill="color-mix(in oklab, var(--foreground) 12%, var(--card))" />
        <rect x={64} y={76} width={36} height={36} rx={5} fill="color-mix(in oklab, var(--cb-teal) 20%, var(--card))" stroke="var(--cb-teal)" strokeWidth={1.6} />
        <text x={82} y={98} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 700 }}>Open</text>
        <text x={82} y={64} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10, fontWeight: 600 }}>Na⁺ ↓</text>
        <text x={82} y={132} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 10.5, fontWeight: 600 }}>Target Pore</text>
        <rect x={156} y={76} width={44} height={36} rx={5} fill="color-mix(in oklab, var(--cb-rose) 14%, var(--card))" stroke="var(--cb-rose)" strokeWidth={1.5} />
        <circle cx={178} cy={94} r={10} fill="var(--cb-rose)" />
        <text x={178} y={97.5} textAnchor="middle" style={{ fill: "var(--card)", fontSize: 8.5, fontWeight: 700 }}>Mg²⁺</text>
        <text x={178} y={132} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10, fontWeight: 600 }}>NMDA Plugged</text>
        <g transform="translate(274, 20)">
          <rect x={vp.padL} y={vp.padT} width={vp.width - vp.padL - vp.padR} height={vp.height - vp.padT - vp.padB} fill="var(--card)" stroke="var(--border)" />
          <path d={pts} fill="none" stroke="var(--cb-teal)" strokeWidth={2.4} />
          <text x={vp.padL + 6} y={vp.padT + 14} style={{ fill: "var(--cb-teal)", fontSize: 10, fontWeight: 600 }}>Fast EPSP (+15 mV)</text>
          <text x={vp.padL - 5} y={toY(-70) + 3} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>−70</text>
          <text x={vp.padL - 5} y={toY(-55) + 3} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>−55</text>
          <text x={vp.padL + 104} y={vp.height - 6} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Time (0–16 ms)</text>
        </g>
      </svg>
    );
  }
  if (kind === "m2") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Same acetylcholine ligand evoking fast muscle depolarization versus slow cardiac hyperpolarization">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>One Ligand (ACh), Opposite Outcomes Across Two Tissues</text>
        <rect x={16} y={32} width={242} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={30} y={52} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Skeletal Muscle (nAChR)</text>
        <path d="M 32,126 L 68,126 L 84,68 L 116,120 L 236,126" fill="none" stroke="var(--cb-amber)" strokeWidth={2.4} />
        <text x={30} y={146} style={{ fill: "var(--cb-amber)", fontSize: 10.5, fontWeight: 600 }}>Fast Na⁺ Depolarization (1 ms)</text>
        <text x={30} y={160} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Ionotropic cation channel</text>
        <rect x={282} y={32} width={242} height={138} rx={7} fill="color-mix(in oklab, var(--cb-teal) 10%, var(--card))" stroke="var(--cb-teal)" strokeWidth={1.5} />
        <text x={296} y={52} style={{ fill: "var(--cb-teal)", fontSize: 11.5, fontWeight: 700 }}>Target: Cardiac SA Node (?)</text>
        <path d="M 298,82 L 340,82 Q 395,134 456,128 L 508,112" fill="none" stroke="var(--cb-teal)" strokeWidth={2.4} />
        <text x={296} y={146} style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 600 }}>Slow K⁺ Hyperpolarization (300 ms)</text>
        <text x={296} y={160} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>GPCR → G(βγ) → GIRK K⁺</text>
      </svg>
    );
  }
  if (kind === "shunting") {
    const vp: PlotViewport = { width: 320, height: 152, padL: 38, padR: 12, padT: 22, padB: 24, xMin: 0, xMax: 24, yMin: -72, yMax: -50 };
    const { toX, toY } = makeProjector(vp);
    const makeEpsp = (amp: number) =>
      Array.from({ length: 65 }, (_, i) => {
        const t = (24 * i) / 64;
        const v = t <= 3 ? -68 : -68 + amp * ((t - 3) / 3.5) * Math.exp(1 - (t - 3) / 3.5);
        return `${i === 0 ? "M" : "L"}${toX(t).toFixed(1)},${toY(v).toFixed(1)}`;
      }).join(" ");
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Shunting inhibition cutting EPSP amplitude in half without changing resting voltage">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Silent Resting Voltage (ECl = Vrest = −68 mV), Halved EPSP</text>
        <g transform="translate(12, 20)">
          <rect x={vp.padL} y={vp.padT} width={vp.width - vp.padL - vp.padR} height={vp.height - vp.padT - vp.padB} fill="var(--card)" stroke="var(--border)" />
          <line x1={vp.padL} x2={vp.width - vp.padR} y1={toY(-68)} y2={toY(-68)} stroke="var(--muted-foreground)" strokeDasharray="3 3" />
          <path d={makeEpsp(14)} fill="none" stroke="var(--cb-amber)" strokeWidth={2.2} strokeDasharray="5 3" />
          <path d={makeEpsp(6.3)} fill="none" stroke="var(--cb-teal)" strokeWidth={2.5} />
          <text x={vp.width - 18} y={vp.padT + 14} textAnchor="end" style={{ fill: "var(--cb-amber)", fontSize: 10, fontWeight: 600 }}>--- EPSP Alone (+14 mV)</text>
          <text x={vp.width - 18} y={vp.padT + 28} textAnchor="end" style={{ fill: "var(--cb-teal)", fontSize: 10, fontWeight: 700 }}>— + Shunt (+6.3 mV)</text>
          <text x={vp.padL - 5} y={toY(-68) + 3} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>−68</text>
          <text x={vp.padL - 5} y={toY(-54) + 3} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>−54</text>
        </g>
        <rect x={348} y={42} width={176} height={116} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={362} y={64} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 700 }}>Circuit Readout</text>
        <text x={362} y={88} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Alone: ΔV = 0.0 mV</text>
        <text x={362} y={110} style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 700 }}>Paired: Rin drops 55%</text>
        <text x={362} y={134} style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Current leaks out Cl⁻ pores</text>
      </svg>
    );
  }
  if (kind === "benzo") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Ceiling-capped benzodiazepine dose response versus lethal barbiturate direct agonism">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Dose–Response Safety: Physiological Ceiling vs Direct Agonism</text>
        <rect x={44} y={32} width={474} height={124} fill="var(--card)" stroke="var(--border)" />
        <rect x={44} y={32} width={474} height={36} fill="color-mix(in oklab, var(--cb-rose) 14%, transparent)" />
        <line x1={44} x2={518} y1={68} y2={68} stroke="var(--cb-rose)" strokeDasharray="4 3" strokeWidth={1.3} />
        <text x={510} y={53} textAnchor="end" style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>Fatal Respiratory Arrest Zone</text>
        <path d="M 52,146 C 145,142 195,92 275,86 L 508,85" fill="none" stroke="var(--cb-teal)" strokeWidth={2.6} />
        <path d="M 52,146 C 155,140 245,112 340,72 L 495,38" fill="none" stroke="var(--cb-rose)" strokeWidth={2.3} strokeDasharray="6 4" />
        <text x={315} y={102} style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 700 }}>Target PAM: Caps at endogenous GABA</text>
        <text x={490} y={81} textAnchor="end" style={{ fill: "var(--cb-rose)", fontSize: 10, fontWeight: 600 }}>Direct Agonist (no ceiling!)</text>
        <text x={280} y={172} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Increasing Drug Concentration (log scale →)</text>
      </svg>
    );
  }
  if (kind === "nmda") {
    const vp: PlotViewport = { width: 472, height: 148, padL: 48, padR: 16, padT: 20, padB: 26, xMin: -80, xMax: 40, yMin: -1.1, yMax: 0.9 };
    const { toX, toY } = makeProjector(vp);
    const ivPts = Array.from({ length: 80 }, (_, i) => {
      const v = -80 + (120 * i) / 79;
      const curr = (v / 55) / (1 + 0.28 * Math.exp(-0.062 * v));
      return `${i === 0 ? "M" : "L"}${toX(v).toFixed(1)},${toY(curr).toFixed(1)}`;
    }).join(" ");
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="NMDA J-shaped current-voltage curve showing Mg2+ block at -70 mV and unblock at -30 mV">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>NMDA J-Shaped I–V Curve (Voltage-Dependent Mg²⁺ Unblock)</text>
        <g transform="translate(26, 22)">
          <rect x={vp.padL} y={vp.padT} width={vp.width - vp.padL - vp.padR} height={vp.height - vp.padT - vp.padB} fill="var(--card)" stroke="var(--border)" />
          <line x1={vp.padL} x2={vp.width - vp.padR} y1={toY(0)} y2={toY(0)} stroke="var(--muted-foreground)" strokeWidth={1.1} />
          <line x1={toX(0)} x2={toX(0)} y1={vp.padT} y2={vp.height - vp.padB} stroke="var(--muted-foreground)" strokeWidth={1.1} />
          <path d={ivPts} fill="none" stroke="var(--cb-teal)" strokeWidth={2.6} />
          <circle cx={toX(-70)} cy={toY(-0.06)} r={5} fill="var(--cb-rose)" stroke="var(--card)" strokeWidth={1.5} />
          <circle cx={toX(-30)} cy={toY(-0.26)} r={5.5} fill="var(--cb-sage)" stroke="var(--card)" strokeWidth={1.5} />
          <text x={toX(-68)} y={toY(0.18)} style={{ fill: "var(--cb-rose)", fontSize: 10, fontWeight: 700 }}>−70 mV: Mg²⁺ Plugged</text>
          <text x={toX(-24)} y={toY(-0.56)} style={{ fill: "var(--cb-sage)", fontSize: 10, fontWeight: 700 }}>Depolarized: Ca²⁺ Flows!</text>
          {[-80, -40, 0, 40].map((v) => <text key={v} x={toX(v)} y={vp.height - 9} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>{v} mV</text>)}
        </g>
      </svg>
    );
  }
  const vp: PlotViewport = { width: 472, height: 148, padL: 44, padR: 16, padT: 20, padB: 26, xMin: 0, xMax: 160, yMin: 0, yMax: 1.1 };
  const { toX, toY } = makeProjector(vp);
  const compPath = Array.from({ length: 90 }, (_, i) => {
    const t = (160 * i) / 89;
    const y = t < 8 ? 0 : 0.85 * Math.exp(-(t - 8) / 4.5) * (1 - Math.exp(-(t - 8) / 1.2)) + 0.45 * Math.exp(-(t - 8) / 55) * (1 - Math.exp(-(t - 8) / 8));
    return `${i === 0 ? "M" : "L"}${toX(t).toFixed(1)},${toY(y).toFixed(1)}`;
  }).join(" ");
  const nmdaPath = Array.from({ length: 90 }, (_, i) => {
    const t = (160 * i) / 89;
    const y = t < 8 ? 0 : 0.45 * Math.exp(-(t - 8) / 55) * (1 - Math.exp(-(t - 8) / 8));
    return `${i === 0 ? "M" : "L"}${toX(t).toFixed(1)},${toY(y).toFixed(1)}`;
  }).join(" ");
  return (
    <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Dual-component EPSC separating fast AMPA spike from slow isolated NMDA tail">
      <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Dual-Component EPSC (+40 mV): Isolating the Slow NMDA Tail</text>
      <g transform="translate(26, 22)">
        <rect x={vp.padL} y={vp.padT} width={vp.width - vp.padL - vp.padR} height={vp.height - vp.padT - vp.padB} fill="var(--card)" stroke="var(--border)" />
        <path d={compPath} fill="none" stroke="var(--cb-amber)" strokeWidth={2} strokeDasharray="5 3" />
        <path d={nmdaPath} fill="none" stroke="var(--cb-teal)" strokeWidth={2.6} />
        <text x={toX(22)} y={toY(0.88)} style={{ fill: "var(--cb-amber)", fontSize: 10, fontWeight: 600 }}>Fast AMPA Peak (block!)</text>
        <text x={toX(76)} y={toY(0.32)} style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 700 }}>Target: Pure Slow NMDA (120 ms)</text>
        {[0, 40, 80, 120, 160].map((t) => <text key={t} x={toX(t)} y={vp.height - 9} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>{t} ms</text>)}
      </g>
    </svg>
  );
}

export function NeuSynapseDispatcherGame({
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

  const submitChoice = (ch: DispatchChoice) => {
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
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Neuroscience Mini-Game · Synaptic Pharmacology</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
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
          score={score} maxScore={maxScore} bestScore={savedBest}
          summary="You mastered fast AMPA EPSPs, muscarinic GIRK signaling, GABA shunting inhibition, allosteric safety ceilings, NMDA Mg²⁺ coincidence detection, and pharmacological isolation."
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
          <div className="cb-game-stage"><SynapseSvg kind={cur.visual} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{cur.promptMd}</Markdown></div>
          <div className="cb-ex-options" role="group" aria-label="Synaptic dispatch options">
            {cur.choices.map((ch, idx) => {
              const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
              return (
                <button key={ch.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => submitChoice(ch)}>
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
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{cur.explanation}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Dispatch"}</span>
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
