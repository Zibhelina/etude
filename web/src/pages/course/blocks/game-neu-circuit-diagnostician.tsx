import { useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type VisualKind = "chiasm" | "spinal" | "basal" | "wernicke" | "orexin" | "kcc2";
interface DiagChoice { id: string; label: string; correct: boolean }
interface DiagCase {
  id: string; visual: VisualKind; title: string;
  pills: Array<{ text: string; tone?: "teal" | "warn" }>;
  promptMd: string; choices: DiagChoice[]; explanation: string;
}

const TAP = { minHeight: 44 };

const CASES: DiagCase[] = [
  {
    id: "optic-chiasm", visual: "chiasm", title: "Case #1 · Symmetric Outer-Field Blindness",
    pills: [{ text: "Left Temporal Field: Lost", tone: "warn" }, { text: "Right Temporal Field: Lost", tone: "warn" }, { text: "Nasal Fields Intact", tone: "teal" }],
    promptMd: "Visual perimetry reveals **bitemporal hemianopia**: the patient cannot see the outer temporal visual field of **either** eye, while both inner nasal fields remain sharp. Localize the lesion:",
    choices: [
      { id: "a", label: "**Left optic nerve** (pre-chiasmal lesion)", correct: false },
      { id: "b", label: "**Optic chiasm midline compression** (e.g., pituitary adenoma) severing crossing nasal-retinal fibers", correct: true },
      { id: "c", label: "**Right primary visual cortex (V1)** along the calcarine sulcus", correct: false },
      { id: "d", label: "**Left lateral geniculate nucleus (LGN)** of the thalamus", correct: false },
    ],
    explanation: "Because the eye's lens inverts images, both **outer temporal visual fields** project onto the **inner nasal hemiretinas**, whose axons cross at the **optic chiasm**. Midline chiasmal compression selectively causes bitemporal hemianopia.",
  },
  {
    id: "brown-sequard", visual: "spinal", title: "Case #2 · Split Spinal Sensory Dissociation",
    pills: [{ text: "Right Leg: Vibration Lost", tone: "warn" }, { text: "Left Leg: Pain & Temp Lost", tone: "warn" }, { text: "Below T10 Level" }],
    promptMd: "Below dermatome T10, a patient loses **right-leg vibration, proprioception, and motor strength**, paired with **left-leg pain and temperature loss**. Identify the exact spinal lesion:",
    choices: [
      { id: "a", label: "**Right thoracic (T10) spinal hemisection** (Brown–Séquard syndrome)", correct: true },
      { id: "b", label: "**Left thoracic (T10) spinal hemisection** affecting crossing corticospinal fibers", correct: false },
      { id: "c", label: "**Right primary somatosensory cortex (S1)** postcentral gyrus stroke", correct: false },
      { id: "d", label: "**Isolated dorsal root ganglionopathy** affecting bilateral $\\text{A}\\delta$ fibers", correct: false },
    ],
    explanation: "The **dorsal column–medial lemniscus** tract (touch/proprioception) and lateral corticospinal tract run **ipsilaterally** in the spinal cord, whereas **spinothalamic** fibers (pain/temperature) decussate immediately upon entry—producing classic ipsilateral proprioceptive/motor loss and contralateral pain/temperature loss below a right T10 hemisection.",
  },
  {
    id: "parkinsons-snc", visual: "basal", title: "Case #3 · Rest Tremor & Excessive Thalamic Braking",
    pills: [{ text: "Pill-Rolling Rest Tremor", tone: "warn" }, { text: "Bradykinesia & Rigidity" }, { text: "GPi Output ↑↑", tone: "warn" }],
    promptMd: "A patient exhibits slow movement initiation (**bradykinesia**), cogwheel rigidity, and a $4\\text{–}6\\text{ Hz}$ resting tremor that **improves during intentional reaching**. Electrophysiology shows hyperactive GPi/SNr inhibition of motor thalamus:",
    choices: [
      { id: "a", label: "**Ipsilateral cerebellar hemisphere** Purkinje cell degeneration", correct: false },
      { id: "b", label: "**Lower motor neuron** loss in spinal ventral horn alpha pools", correct: false },
      { id: "c", label: "**Substantia Nigra pars compacta (SNc)** dopamine loss (weakening $\\text{D}_1$ direct and disinhibiting $\\text{D}_2$ indirect pathways)", correct: true },
      { id: "d", label: "**Striatal $\\text{D}_2$ medium spiny neuron** degeneration (Huntington's chorea)", correct: false },
    ],
    explanation: "Nigrostriatal dopamine excites the **$\\text{D}_1$ direct** (go) path and inhibits the **$\\text{D}_2$ indirect** (no-go) path. Losing **SNc** neurons tips both loops toward excessive tonic **GPi/SNr** GABAergic inhibition of VA/VL motor thalamus, causing Parkinsonian hypokinesia and rest tremor.",
  },
  {
    id: "wernicke-aphasia", visual: "wernicke", title: "Case #4 · Effortless Word Salad & Comprehension Failure",
    pills: [{ text: "Fluency: Preserved", tone: "teal" }, { text: "Comprehension: Severe Loss", tone: "warn" }, { text: "Repetition: Impaired", tone: "warn" }],
    promptMd: "After a left MCA inferior-division stroke, the patient speaks rapidly with intact prosody and grammar, yet inserts nonsensical paraphasias, fails simple spoken commands, and cannot repeat phrases:",
    choices: [
      { id: "a", label: "**Left inferior frontal gyrus (Broca's area)** — halting non-fluent speech", correct: false },
      { id: "b", label: "**Left arcuate fasciculus alone** — conduction aphasia with intact comprehension", correct: false },
      { id: "c", label: "**Right posterior parietal cortex** — left hemispatial neglect", correct: false },
      { id: "d", label: "**Left posterior superior temporal gyrus (Wernicke's area)** — fluent receptive aphasia", correct: true },
    ],
    explanation: "**Wernicke's area** (left posterior STG, ventral lexical-semantic interface) decodes spoken word meaning. Damage produces fluent, grammatically smooth speech empty of semantic accuracy paired with profound comprehension and repetition deficits.",
  },
  {
    id: "narcolepsy-orexin", visual: "orexin", title: "Case #5 · Laughter-Triggered Cataplexy & Sleep-Onset REM",
    pills: [{ text: "Emotion → Sudden Atonia", tone: "warn" }, { text: "Direct Wake → REM", tone: "warn" }, { text: "Flip-Flop Unstable" }],
    promptMd: "Polysomnography records repeated **sleep-onset REM (SOREM)** transitions bypassing NREM stages, alongside sudden skeletal muscle collapse (**cataplexy**) during laughter while consciousness stays clear:",
    choices: [
      { id: "a", label: "**Suprachiasmatic nucleus (SCN)** loss abolishing $24\\text{ h}$ circadian entrainment", correct: false },
      { id: "b", label: "**Lateral hypothalamic Orexin (Hypocretin) neuron loss** destabilizing the VLPO–monoaminergic flip-flop switch", correct: true },
      { id: "c", label: "**Ventrolateral preoptic nucleus (VLPO)** ablation causing chronic insomnia", correct: false },
      { id: "d", label: "**Bilateral hippocampal CA1** resection causing anterograde amnesia", correct: false },
    ],
    explanation: "**Orexin (hypocretin)** neurons in the lateral hypothalamus stabilize the mutually inhibitory **VLPO (sleep) $\\leftrightarrow$ monoaminergic (wake)** flip-flop switch and suppress REM atonia during waking emotion. Their selective autoimmune loss causes Narcolepsy Type 1 with cataplexy.",
  },
  {
    id: "epilepsy-kcc2", visual: "kcc2", title: "Case #6 · GABA Turns Excitatory in Epileptic Subiculum",
    pills: [{ text: "Intracellular [Cl⁻]i 30 mM", tone: "warn" }, { text: "ECl −34.7 mV (> Vth)", tone: "warn" }, { text: "GABA Triggers Spikes" }],
    promptMd: "In human temporal-lobe epileptic tissue, intracellular $[\\text{Cl}^-]_i$ climbs from $7\\text{ mM}$ to $30\\text{ mM}$, shifting $E_{\\text{Cl}}$ from $-73.6\\text{ mV}$ to **$-34.7\\text{ mV}$** (above spike threshold $-55\\text{ mV}$) so $\\text{GABA}_A$ pulses evoke action potentials! What molecular transporter failed?",
    choices: [
      { id: "a", label: "Loss of the neuronal **KCC2 $\\text{K}^+/\\text{Cl}^-$ cotransporter** that normally exports intracellular $\\text{Cl}^-$", correct: true },
      { id: "b", label: "Hyperactivation of astrocytic **EAAT2** glutamate reuptake transporters", correct: false },
      { id: "c", label: "Complete deletion of **ankyrin-G** clustering at the axon initial segment", correct: false },
      { id: "d", label: "Upregulation of **$\\text{K}_{\\text{ir}}4.1$** spatial potassium buffering in astrocytes", correct: false },
    ],
    explanation: "Mature cortical neurons depend on **KCC2** to pump $\\text{Cl}^-$ outward and hold $[\\text{Cl}^-]_i \\approx 7\\text{ mM}$ ($E_{\\text{Cl}} \\approx -74\\text{ mV}$). Downregulating KCC2 traps $\\text{Cl}^-$ inside ($E_{\\text{Cl}} = 61.5\\log_{10}(30/110) = -34.7\\text{ mV}$), so opening $\\text{GABA}_A$ drives $\\text{Cl}^-$ *outward* and depolarizes neurons into seizures.",
  },
];

function CircuitSvg({ kind }: { kind: VisualKind }) {
  if (kind === "chiasm") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Optic chiasm compression causing bilateral temporal visual field loss">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Visual Pathway Schematic &amp; Bilateral Perimetry</text>
        <circle cx={72} cy={46} r={14} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.6} />
        <circle cx={192} cy={46} r={14} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.6} />
        <text x={72} y={50} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 9.5, fontWeight: 600 }}>L Eye</text>
        <text x={192} y={50} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 9.5, fontWeight: 600 }}>R Eye</text>
        <path d="M 62,58 L 76,104 L 76,154" fill="none" stroke="var(--cb-teal)" strokeWidth={2.2} />
        <path d="M 202,58 L 188,104 L 188,154" fill="none" stroke="var(--cb-teal)" strokeWidth={2.2} />
        <path d="M 80,58 L 180,154" fill="none" stroke="var(--cb-rose)" strokeWidth={2.2} strokeDasharray="4 3" />
        <path d="M 184,58 L 84,154" fill="none" stroke="var(--cb-rose)" strokeWidth={2.2} strokeDasharray="4 3" />
        <circle cx={132} cy={106} r={15} fill="color-mix(in oklab, var(--cb-rose) 18%, var(--card))" stroke="var(--cb-rose)" strokeWidth={2} />
        <text x={132} y={110} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 12, fontWeight: 700 }}>?</text>
        <text x={132} y={172} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Crossing nasal axons severed</text>
        <rect x={282} y={32} width={242} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={403} y={50} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Patient Visual Fields</text>
        <circle cx={352} cy={104} r={34} fill="var(--card)" stroke="var(--border)" strokeWidth={1.4} />
        <path d="M 352,70 A 34,34 0 0 0 352,138 Z" fill="var(--cb-rose)" opacity={0.75} />
        <text x={352} y={154} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Left Eye (Outer Lost)</text>
        <circle cx={454} cy={104} r={34} fill="var(--card)" stroke="var(--border)" strokeWidth={1.4} />
        <path d="M 454,70 A 34,34 0 0 1 454,138 Z" fill="var(--cb-rose)" opacity={0.75} />
        <text x={454} y={154} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>Right Eye (Outer Lost)</text>
      </svg>
    );
  }
  if (kind === "spinal") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Spinal cord T10 hemisection showing ipsilateral dorsal column and contralateral spinothalamic deficits">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Spinal Cord Ascending Tracts (Lesion at T10)</text>
        <rect x={16} y={32} width={220} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={126} y={50} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 10.5, fontWeight: 600 }}>Cross-Section at T10</text>
        <ellipse cx={126} cy={108} rx={68} ry={40} fill="color-mix(in oklab, var(--foreground) 6%, var(--card))" stroke="var(--border)" strokeWidth={1.4} />
        <path d="M 126,68 A 68,40 0 0 1 126,148 Z" fill="color-mix(in oklab, var(--cb-rose) 28%, var(--card))" stroke="var(--cb-rose)" strokeWidth={1.8} />
        <text x={90} y={112} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 600 }}>Left Intact</text>
        <text x={160} y={112} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>Right Cut</text>
        <rect x={256} y={32} width={268} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={270} y={54} style={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}>Clinical Exam Below T10</text>
        <text x={270} y={82} style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>Right Leg: Touch / Proprioception LOST</text>
        <text x={270} y={98} style={{ fill: "var(--muted-foreground)", fontSize: 9.8 }}>DCML ascends ipsilaterally (crosses in medulla)</text>
        <text x={270} y={128} style={{ fill: "var(--cb-amber)", fontSize: 10.5, fontWeight: 700 }}>Left Leg: Pain &amp; Temperature LOST</text>
        <text x={270} y={144} style={{ fill: "var(--muted-foreground)", fontSize: 9.8 }}>Spinothalamic crosses immediately at T10</text>
      </svg>
    );
  }
  if (kind === "basal") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Basal ganglia motor circuit with reduced dopamine driving excessive GPi inhibition of thalamus">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Basal Ganglia Motor Loop Balance</text>
        <rect x={16} y={70} width={104} height={46} rx={6} fill="color-mix(in oklab, var(--cb-rose) 14%, var(--card))" stroke="var(--cb-rose)" strokeWidth={1.8} />
        <text x={68} y={90} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 11, fontWeight: 700 }}>Lesion (?)</text>
        <text x={68} y={106} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 9.5 }}>Dopamine ↓↓</text>
        <line x1={120} y1={84} x2={152} y2={58} stroke="var(--cb-rose)" strokeWidth={1.8} />
        <line x1={120} y1={102} x2={152} y2={128} stroke="var(--cb-amber)" strokeWidth={1.8} />
        <rect x={154} y={34} width={118} height={42} rx={6} fill="var(--card)" stroke="var(--border)" />
        <text x={213} y={53} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 10.5, fontWeight: 600 }}>D1 Direct (Go)</text>
        <text x={213} y={68} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10, fontWeight: 700 }}>Underactive ↓</text>
        <rect x={154} y={110} width={118} height={42} rx={6} fill="var(--card)" stroke="var(--border)" />
        <text x={213} y={129} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 10.5, fontWeight: 600 }}>D2 Indirect (Stop)</text>
        <text x={213} y={144} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 10, fontWeight: 700 }}>Overactive ↑</text>
        <line x1={272} y1={55} x2={302} y2={84} stroke="var(--border)" strokeWidth={1.8} />
        <line x1={272} y1={131} x2={302} y2={102} stroke="var(--cb-amber)" strokeWidth={1.8} />
        <rect x={304} y={68} width={96} height={50} rx={6} fill="color-mix(in oklab, var(--cb-amber) 14%, var(--card))" stroke="var(--cb-amber)" strokeWidth={1.6} />
        <text x={352} y={89} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 11, fontWeight: 700 }}>GPi / SNr</text>
        <text x={352} y={106} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 9.8 }}>Braking ↑↑</text>
        <line x1={400} y1={93} x2={424} y2={93} stroke="var(--cb-rose)" strokeWidth={2.2} />
        <rect x={426} y={68} width={98} height={50} rx={6} fill="var(--card)" stroke="var(--border)" />
        <text x={475} y={89} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 10.5, fontWeight: 600 }}>VA/VL Thal.</text>
        <text x={475} y={106} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10, fontWeight: 700 }}>M1 Drive ↓↓</text>
      </svg>
    );
  }
  if (kind === "wernicke") {
    const bars = [
      { label: "Speech Fluency", val: 92, fill: "var(--cb-sage)" },
      { label: "Comprehension", val: 14, fill: "var(--cb-rose)" },
      { label: "Phrase Repetition", val: 18, fill: "var(--cb-rose)" },
    ];
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Left hemisphere language cortex lesion with high fluency and severe comprehension loss">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Left Perisylvian Language Network &amp; Bedside Profile</text>
        <rect x={16} y={32} width={224} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
        <ellipse cx={128} cy={100} rx={88} ry={52} fill="color-mix(in oklab, var(--foreground) 5%, var(--card))" stroke="var(--border)" strokeWidth={1.4} />
        <path d="M 86,86 Q 130,62 174,92" fill="none" stroke="var(--cb-teal)" strokeWidth={2.4} strokeDasharray="4 3" />
        <circle cx={82} cy={92} r={17} fill="color-mix(in oklab, var(--cb-sage) 18%, var(--card))" stroke="var(--cb-sage)" strokeWidth={1.5} />
        <text x={82} y={96} textAnchor="middle" style={{ fill: "var(--cb-sage)", fontSize: 9.5, fontWeight: 700 }}>IFG</text>
        <circle cx={176} cy={98} r={19} fill="color-mix(in oklab, var(--cb-rose) 24%, var(--card))" stroke="var(--cb-rose)" strokeWidth={2} />
        <text x={176} y={102} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 9.5, fontWeight: 700 }}>pSTG?</text>
        <text x={128} y={162} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>Left Hemisphere (Anterior ← → Posterior)</text>
        <rect x={256} y={32} width={268} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
        {bars.map((b, i) => (
          <g key={b.label}>
            <text x={270} y={62 + i * 38} style={{ fill: "var(--foreground)", fontSize: 10.5, fontWeight: 600 }}>{b.label}</text>
            <rect x={270} y={68 + i * 38} width={200} height={13} rx={2} fill="color-mix(in oklab, var(--foreground) 7%, transparent)" />
            <rect x={270} y={68 + i * 38} width={(b.val / 100) * 200} height={13} rx={2} fill={b.fill} />
            <text x={478} y={79 + i * 38} style={{ fill: b.fill, fontSize: 10.5, fontWeight: 700 }}>{b.val}%</text>
          </g>
        ))}
      </svg>
    );
  }
  if (kind === "orexin") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Destabilized VLPO-monoaminergic flip-flop switch causing abrupt wake to REM intrusion">
        <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Sleep–Wake Flip-Flop Instability &amp; SOREM Hypnogram</text>
        <rect x={16} y={32} width={246} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
        <rect x={64} y={42} width={150} height={32} rx={5} fill="color-mix(in oklab, var(--cb-rose) 14%, var(--card))" stroke="var(--cb-rose)" strokeDasharray="4 3" strokeWidth={1.6} />
        <text x={139} y={62} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>Stabilizer Lost (?)</text>
        <rect x={30} y={108} width={92} height={42} rx={5} fill="color-mix(in oklab, var(--cb-teal) 14%, var(--card))" stroke="var(--cb-teal)" />
        <text x={76} y={127} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 700 }}>VLPO</text>
        <text x={76} y={142} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>Sleep (GABA)</text>
        <rect x={156} y={108} width={92} height={42} rx={5} fill="color-mix(in oklab, var(--cb-amber) 14%, var(--card))" stroke="var(--cb-amber)" />
        <text x={202} y={127} textAnchor="middle" style={{ fill: "var(--cb-amber)", fontSize: 10.5, fontWeight: 700 }}>TMN/LC/DR</text>
        <text x={202} y={142} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>Wake Nuclei</text>
        <line x1={122} y1={129} x2={156} y2={129} stroke="var(--foreground)" strokeWidth={1.8} />
        <rect x={278} y={32} width={246} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
        <text x={292} y={50} style={{ fill: "var(--foreground)", fontSize: 10.5, fontWeight: 600 }}>Polysomnogram Trace</text>
        <text x={290} y={76} style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>Wake</text>
        <text x={290} y={106} style={{ fill: "var(--cb-rose)", fontSize: 9.5, fontWeight: 700 }}>REM</text>
        <text x={290} y={138} style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>NREM</text>
        <path d="M 326,72 L 382,72 L 382,102 L 434,102 L 434,72 L 474,72 L 474,102 L 510,102" fill="none" stroke="var(--cb-rose)" strokeWidth={2.6} />
        <text x={422} y={158} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10, fontWeight: 700 }}>Abrupt Wake → REM (No NREM!)</text>
      </svg>
    );
  }
  return (
    <svg className="cb-game-svg" viewBox="0 0 540 184" role="img" aria-label="Chloride reversal potential shifting above spike threshold causing excitatory GABA spikes">
      <text x={16} y={18} style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 600 }}>Epileptic Chloride Reversal Inversion (37 °C)</text>
      <rect x={16} y={32} width={248} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
      <line x1={30} x2={250} y1={82} y2={82} stroke="var(--cb-rose)" strokeDasharray="4 3" strokeWidth={1.3} />
      <text x={246} y={76} textAnchor="end" style={{ fill: "var(--cb-rose)", fontSize: 9.8, fontWeight: 700 }}>Spike Threshold −55 mV</text>
      <rect x={54} y={114} width={64} height={42} rx={3} fill="var(--cb-teal)" opacity={0.85} />
      <text x={86} y={108} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 10.5, fontWeight: 700 }}>−73.6 mV</text>
      <text x={86} y={166} textAnchor="middle" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>Healthy 7 mM</text>
      <rect x={156} y={50} width={64} height={106} rx={3} fill="var(--cb-rose)" opacity={0.85} />
      <text x={188} y={45} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 10.5, fontWeight: 700 }}>−34.7 mV!</text>
      <text x={188} y={166} textAnchor="middle" style={{ fill: "var(--cb-rose)", fontSize: 9.5, fontWeight: 700 }}>Lesion 30 mM</text>
      <rect x={280} y={32} width={244} height={138} rx={7} fill="var(--card)" stroke="var(--border)" />
      <text x={294} y={52} style={{ fill: "var(--foreground)", fontSize: 10.5, fontWeight: 600 }}>Response to GABA Pulse</text>
      <path d="M 294,116 L 340,116 Q 368,134 404,116 L 510,116" fill="none" stroke="var(--cb-teal)" strokeWidth={2} strokeDasharray="4 3" />
      <path d="M 294,116 L 340,116 L 352,58 L 364,122 L 378,64 L 392,122 L 420,114 L 510,116" fill="none" stroke="var(--cb-rose)" strokeWidth={2.4} />
      <text x={294} y={148} style={{ fill: "var(--cb-teal)", fontSize: 9.8 }}>--- Healthy: Inhibitory IPSP</text>
      <text x={294} y={162} style={{ fill: "var(--cb-rose)", fontSize: 9.8, fontWeight: 700 }}>— Lesion: GABA Evokes Spikes!</text>
    </svg>
  );
}

export function NeuCircuitDiagnosticianGame({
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

  const submitChoice = (ch: DiagChoice) => {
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
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Neuroscience Mini-Game · Clinical Localization</span></div>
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
          summary="You localized optic chiasm compression, Brown–Séquard spinal hemisection, Parkinsonian SNc basal ganglia imbalance, Wernicke's receptive aphasia, hypothalamic orexin loss, and KCC2 epileptic chloride inversion."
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
          <div className="cb-game-stage"><CircuitSvg kind={cur.visual} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{cur.promptMd}</Markdown></div>
          <div className="cb-ex-options" role="group" aria-label="Circuit diagnosis options">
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
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Case"}</span>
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
