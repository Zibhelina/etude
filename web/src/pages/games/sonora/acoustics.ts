// Music theory and acoustics for SONORA: exact just-intonation ratios, beating, roughness,
// interval and chord recognition, and the eight chambers. Pure, with no DOM or Three.js.

export interface Ratio {
  readonly n: number;
  readonly d: number;
}

export type Tuning = "just" | "equal";

export type ChordQuality =
  | "power"
  | "major"
  | "minor"
  | "diminished"
  | "augmented"
  | "sus4"
  | "sus2"
  | "dom7"
  | "maj7"
  | "min7"
  | "halfdim7"
  | "dim7";

export interface Chord {
  readonly root: number;
  readonly quality: ChordQuality;
  readonly name: string;
  readonly inversion: number;
}

export type BellRole = "anchor" | "fixed" | "tunable";
export type StepScale = "chromatic" | "diatonic";

export interface BellSpec {
  readonly role: BellRole;
  readonly midi: number;
  readonly min: number;
  readonly max: number;
  readonly x: number;
  readonly z: number;
  /** Height of the plinth above the dais. */
  readonly lift: number;
}

export type Goal =
  | { readonly kind: "ratio"; readonly parts: readonly number[] }
  | { readonly kind: "chord"; readonly root: number; readonly quality: ChordQuality };

export interface Stage {
  readonly goal: Goal;
  readonly label: string;
  readonly ratio: string;
  readonly hint: string;
  /** The voicing the reference harmony plays, one pitch per bell. */
  readonly reference: readonly number[];
}

export type ArchitectureKind = "portal" | "pillars" | "rotunda" | "abyss" | "tide" | "spiral" | "arcade" | "symphony";

export interface Chamber {
  readonly id: string;
  readonly title: string;
  readonly tonic: number;
  readonly scale: StepScale;
  readonly minorScale?: boolean;
  readonly architecture: ArchitectureKind;
  readonly bells: readonly BellSpec[];
  readonly stages: readonly Stage[];
  readonly lesson: string;
}

export interface ComposerPreset {
  readonly id: string;
  readonly title: string;
  readonly tonic: number;
  readonly pitches: readonly number[];
}

export interface PairReading {
  readonly low: number;
  readonly high: number;
  readonly ratio: Ratio;
  readonly interval: string;
  readonly beatHz: number;
  readonly consonance: number;
}

export interface HarmonyReading {
  readonly notes: string;
  readonly name: string;
  readonly ratio: string;
  readonly beatHz: number;
  readonly consonance: number;
}

export const A4_HZ = 440;

/** Partial amplitudes of the bell voice. Roughness uses the same spectrum the player hears. */
export const BELL_PARTIALS: readonly number[] = [1, 0.46, 0.26, 0.14, 0.07, 0.04];

const NOTE_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"] as const;

/** 5-limit just ratios above the tonic. The minor seventh is 16:9 so that G7 in C is 36:45:54:64. */
const JUST: readonly Ratio[] = [
  { n: 1, d: 1 },
  { n: 16, d: 15 },
  { n: 9, d: 8 },
  { n: 6, d: 5 },
  { n: 5, d: 4 },
  { n: 4, d: 3 },
  { n: 45, d: 32 },
  { n: 3, d: 2 },
  { n: 8, d: 5 },
  { n: 5, d: 3 },
  { n: 16, d: 9 },
  { n: 15, d: 8 },
];

const INTERVAL_NAMES = [
  "Unison",
  "Minor 2nd",
  "Major 2nd",
  "Minor 3rd",
  "Major 3rd",
  "Perfect 4th",
  "Tritone",
  "Perfect 5th",
  "Minor 6th",
  "Major 6th",
  "Minor 7th",
  "Major 7th",
] as const;

const COMPOUND_NAMES: Readonly<Record<number, string>> = {
  12: "Octave",
  13: "Minor 9th",
  14: "Major 9th",
  15: "Minor 10th",
  16: "Major 10th",
  17: "Perfect 11th",
  19: "Perfect 12th",
  24: "Double octave",
};

const CHORDS: readonly { quality: ChordQuality; steps: readonly number[]; suffix: string }[] = [
  { quality: "major", steps: [0, 4, 7], suffix: "major" },
  { quality: "minor", steps: [0, 3, 7], suffix: "minor" },
  { quality: "sus4", steps: [0, 5, 7], suffix: "sus4" },
  { quality: "sus2", steps: [0, 2, 7], suffix: "sus2" },
  { quality: "diminished", steps: [0, 3, 6], suffix: "diminished" },
  { quality: "augmented", steps: [0, 4, 8], suffix: "augmented" },
  { quality: "dom7", steps: [0, 4, 7, 10], suffix: "7" },
  { quality: "maj7", steps: [0, 4, 7, 11], suffix: "maj7" },
  { quality: "min7", steps: [0, 3, 7, 10], suffix: "m7" },
  { quality: "halfdim7", steps: [0, 3, 6, 10], suffix: "m7♭5" },
  { quality: "dim7", steps: [0, 3, 6, 9], suffix: "dim7" },
  { quality: "power", steps: [0, 7], suffix: "5" },
];

const mod12 = (n: number) => ((n % 12) + 12) % 12;

export function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) [x, y] = [y, x % y];
  return x || 1;
}

export function reduceRatio(r: Ratio): Ratio {
  const g = gcd(r.n, r.d);
  return { n: r.n / g, d: r.d / g };
}

export function noteName(midi: number): string {
  return `${NOTE_NAMES[mod12(midi)]}${Math.floor(midi / 12) - 1}`;
}

export function pitchClassName(midi: number): string {
  return NOTE_NAMES[mod12(midi)] ?? "C";
}

export function equalFrequency(midi: number): number {
  return A4_HZ * 2 ** ((midi - 69) / 12);
}

/** Exact ratio of a pitch above (or below) the tonic. */
export function justRatio(midi: number, tonic: number): Ratio {
  const semis = midi - tonic;
  const octave = Math.floor(semis / 12);
  const base = JUST[mod12(semis)] ?? { n: 1, d: 1 };
  return reduceRatio(octave >= 0 ? { n: base.n * 2 ** octave, d: base.d } : { n: base.n, d: base.d * 2 ** -octave });
}

export function frequencyOf(midi: number, tonic: number, tuning: Tuning = "just"): number {
  if (tuning === "equal") return equalFrequency(midi);
  const r = justRatio(midi, tonic);
  return (equalFrequency(tonic) * r.n) / r.d;
}

export function centsBetween(f1: number, f2: number): number {
  return 1200 * Math.log2(f2 / f1);
}

/** Exact ratio high:low between two just pitches of the same tonic. */
export function ratioBetween(a: number, b: number, tonic: number): Ratio {
  const lo = justRatio(Math.min(a, b), tonic);
  const hi = justRatio(Math.max(a, b), tonic);
  return reduceRatio({ n: hi.n * lo.d, d: hi.d * lo.n });
}

/** Whole-number proportion of a chord, lowest pitch first (4:5:6 for a major triad). */
export function chordProportion(midis: readonly number[], tonic: number): number[] {
  const ratios = [...midis].sort((a, b) => a - b).map((m) => justRatio(m, tonic));
  const lcm = ratios.reduce((acc, r) => (acc * r.d) / gcd(acc, r.d), 1);
  const whole = ratios.map((r) => (r.n * lcm) / r.d);
  const g = whole.reduce((acc, n) => gcd(acc, n), whole[0] ?? 1);
  return whole.map((n) => n / g);
}

/** Two pure tones beat at the difference of their frequencies. */
export function beatFrequency(f1: number, f2: number): number {
  return Math.abs(f1 - f2);
}

const LOCKED_RATIOS: readonly Ratio[] = [
  { n: 1, d: 1 },
  { n: 6, d: 5 },
  { n: 5, d: 4 },
  { n: 4, d: 3 },
  { n: 3, d: 2 },
  { n: 8, d: 5 },
  { n: 5, d: 3 },
  { n: 2, d: 1 },
];

/**
 * Bell tones have overtones, so an interval also beats where its overtones nearly coincide:
 * near n:d, partial d of the upper tone meets partial n of the lower one. This is the slowest such
 * beat, and it is zero exactly when the interval is one of the pure ratios.
 */
export function overtoneBeat(f1: number, f2: number): number {
  const lo = Math.min(f1, f2);
  let hi = Math.max(f1, f2);
  while (hi > lo * 2 * 1.0001) hi /= 2;
  let best = Number.POSITIVE_INFINITY;
  for (const r of LOCKED_RATIOS) best = Math.min(best, beatFrequency(r.d * hi, r.n * lo));
  return best < 1e-6 ? 0 : best;
}

/** Plomp-Levelt sensory roughness (Sethares' fit) summed over every pair of partials. */
export function roughness(freqs: readonly number[]): number {
  const partials: { f: number; a: number }[] = [];
  for (const f of freqs) BELL_PARTIALS.forEach((a, i) => partials.push({ f: f * (i + 1), a }));
  let sum = 0;
  for (let i = 0; i < partials.length; i++) {
    for (let j = i + 1; j < partials.length; j++) {
      const p = partials[i];
      const q = partials[j];
      if (!p || !q) continue;
      const s = 0.24 / (0.0207 * Math.min(p.f, q.f) + 18.96);
      const x = s * Math.abs(p.f - q.f);
      sum += Math.min(p.a, q.a) * (Math.exp(-3.51 * x) - Math.exp(-5.75 * x));
    }
  }
  return sum;
}

/** 1 for a pure unison, falling toward 0 as roughness grows. */
export function consonance(freqs: readonly number[]): number {
  if (freqs.length < 2) return 1;
  const pairs = (freqs.length * (freqs.length - 1)) / 2;
  return Math.exp((-3.2 * roughness(freqs)) / pairs);
}

export function intervalName(a: number, b: number): string {
  const semis = Math.abs(a - b);
  return COMPOUND_NAMES[semis] ?? INTERVAL_NAMES[semis % 12] ?? "Unison";
}

/** True when the pair locks into a still standing wave: thirds, fourths, fifths, sixths and octaves. */
export function isConsonantPair(a: number, b: number): boolean {
  return ![1, 2, 6, 10, 11].includes(Math.abs(a - b) % 12);
}

export function identifyChord(midis: readonly number[]): Chord | null {
  if (midis.length < 2) return null;
  const bass = mod12(Math.min(...midis));
  const classes = [...new Set(midis.map(mod12))];
  // Trying the bass first settles symmetric chords and the sus2/sus4 ambiguity.
  const roots = [bass, ...classes.filter((c) => c !== bass)];
  for (const root of roots) {
    const steps = classes.map((c) => mod12(c - root)).sort((x, y) => x - y);
    const match = CHORDS.find((c) => c.steps.length === steps.length && c.steps.every((s, i) => s === steps[i]));
    if (!match) continue;
    const tones = match.steps.map((s) => mod12(root + s));
    const spaced = match.suffix.length > 4 || match.quality === "major" || match.quality === "minor";
    return {
      root,
      quality: match.quality,
      name: `${pitchClassName(root)}${spaced && match.quality !== "halfdim7" ? " " : ""}${match.suffix}`,
      inversion: tones.indexOf(bass),
    };
  }
  return null;
}

export function readPair(a: number, b: number, tonic: number): PairReading {
  const low = Math.min(a, b);
  const high = Math.max(a, b);
  const f1 = frequencyOf(low, tonic);
  const f2 = frequencyOf(high, tonic);
  return {
    low,
    high,
    ratio: ratioBetween(low, high, tonic),
    interval: intervalName(low, high),
    beatHz: overtoneBeat(f1, f2),
    consonance: consonance([f1, f2]),
  };
}

export function readHarmony(midis: readonly number[], tonic: number): HarmonyReading | null {
  const sorted = [...midis].sort((a, b) => a - b);
  const first = sorted[0];
  if (first === undefined) return null;
  const freqs = sorted.map((m) => frequencyOf(m, tonic));
  const notes = sorted.map(noteName).join(" + ");
  if (sorted.length === 1) {
    return { notes, name: `${(freqs[0] ?? 0).toFixed(1)} Hz`, ratio: "1:1", beatHz: 0, consonance: 1 };
  }
  let beatHz = 0;
  for (let i = 0; i < freqs.length; i++) {
    for (let j = i + 1; j < freqs.length; j++) beatHz = Math.max(beatHz, overtoneBeat(freqs[i] ?? 0, freqs[j] ?? 0));
  }
  const second = sorted[1];
  if (sorted.length === 2 && second !== undefined) {
    const r = ratioBetween(first, second, tonic);
    return { notes, name: intervalName(first, second), ratio: `${r.n}:${r.d}`, beatHz, consonance: consonance(freqs) };
  }
  const parts = chordProportion(sorted, tonic);
  const chord = identifyChord(sorted);
  const harmonics = parts.every((p, i) => p === i + 1);
  return {
    notes,
    name: harmonics ? "Harmonic series" : (chord?.name ?? "Unresolved"),
    ratio: parts.join(":"),
    beatHz,
    consonance: consonance(freqs),
  };
}

const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_STEPS = [0, 2, 3, 5, 7, 8, 10];

function inScale(midi: number, chamber: Pick<Chamber, "tonic" | "scale" | "minorScale">): boolean {
  if (chamber.scale === "chromatic") return true;
  return (chamber.minorScale ? MINOR_STEPS : MAJOR_STEPS).includes(mod12(midi - chamber.tonic));
}

/** Every pitch a bell can be tuned to, low to high. */
export function bellSteps(chamber: Pick<Chamber, "tonic" | "scale" | "minorScale">, bell: Pick<BellSpec, "min" | "max">): number[] {
  const out: number[] = [];
  for (let m = bell.min; m <= bell.max; m++) if (inScale(m, chamber)) out.push(m);
  return out;
}

/** Move one step through the bell's pitches. Returns the same pitch at either end or for untunable bells. */
export function stepPitch(chamber: Pick<Chamber, "tonic" | "scale" | "minorScale">, bell: Pick<BellSpec, "min" | "max" | "role">, midi: number, dir: 1 | -1): number {
  if (bell.role !== "tunable") return midi;
  const steps = bellSteps(chamber, bell);
  const next = dir > 0 ? steps.find((m) => m > midi) : steps.findLast((m) => m < midi);
  return next ?? midi;
}

/** Any voicing counts: swapping which bell sings which chord tone is still the same harmony. */
export function goalMet(goal: Goal, midis: readonly number[], tonic: number): boolean {
  if (goal.kind === "ratio") {
    const parts = chordProportion(midis, tonic);
    return parts.length === goal.parts.length && parts.every((p, i) => p === goal.parts[i]);
  }
  const chord = identifyChord(midis);
  return chord !== null && chord.root === mod12(goal.root) && chord.quality === goal.quality;
}

const C3 = 48;
const D3 = 50;
const E3 = 52;
const F3 = 53;
const G3 = 55;
const A3 = 57;
const B3 = 59;
const C4 = 60;
const D4 = 62;
const E4 = 64;
const F4 = 65;
const FS4 = 66;
const G4 = 67;
const A4 = 69;
const C5 = 72;
const D5 = 74;
const E5 = 76;

const anchor = (midi: number, x: number, z: number, lift = 0): BellSpec => ({ role: "anchor", midi, min: midi, max: midi, x, z, lift });
const fixed = (midi: number, x: number, z: number, lift = 0): BellSpec => ({ role: "fixed", midi, min: midi, max: midi, x, z, lift });
const tunable = (midi: number, min: number, max: number, x: number, z: number, lift = 0): BellSpec => ({ role: "tunable", midi, min, max, x, z, lift });

export const CHAMBERS: readonly Chamber[] = [
  {
    id: "first-echo",
    title: "The First Echo",
    tonic: C4,
    scale: "diatonic",
    architecture: "portal",
    bells: [anchor(C4, -3.2, 0), tunable(G4, E4, E5, 3.2, 0)],
    stages: [
      { goal: { kind: "ratio", parts: [1, 2] }, label: "Octave", ratio: "2:1", hint: "Raise the second bell until it sounds like the same note, higher.", reference: [C4, C5] },
    ],
    lesson: "Double a pitch's frequency and it returns as itself, one octave up.",
  },
  {
    id: "pillar-of-fifths",
    title: "Pillar of Fifths",
    tonic: C4,
    scale: "diatonic",
    architecture: "pillars",
    bells: [anchor(C4, -3.4, 0.6), tunable(D4, D4, C5, 3.4, -0.6)],
    stages: [
      { goal: { kind: "ratio", parts: [2, 3] }, label: "Perfect 5th", ratio: "3:2", hint: "Find the pitch where the wave between the bells stands still.", reference: [C4, G4] },
    ],
    lesson: "Three waves fit exactly into two. The fifth is the steadiest interval after the octave.",
  },
  {
    id: "sunlit-third",
    title: "Sunlit Third",
    tonic: C4,
    scale: "diatonic",
    architecture: "rotunda",
    bells: [anchor(C4, -4.1, 0.9), tunable(D4, D4, A4, 0, -2.2, 0.35), tunable(A4, E4, C5, 4.1, 0.9)],
    stages: [
      { goal: { kind: "chord", root: C4, quality: "major" }, label: "Major triad", ratio: "4:5:6", hint: "Stack a bright third and a fifth above the anchor.", reference: [C4, E4, G4] },
    ],
    lesson: "Frequencies in the proportion 4:5:6 fuse into one bright major chord.",
  },
  {
    id: "abyssal-shadow",
    title: "Abyssal Shadow",
    tonic: A3,
    scale: "chromatic",
    architecture: "abyss",
    bells: [anchor(A3, -4, -0.6), tunable(61, B3, E4, 0.2, 1.7), tunable(F4, D4, G4, 4, -0.9, 0.3)],
    stages: [
      { goal: { kind: "chord", root: A3, quality: "minor" }, label: "Minor triad", ratio: "10:12:15", hint: "Settle the fifth, then lower the third into shadow.", reference: [A3, C4, E4] },
    ],
    lesson: "Only the middle note moved, by one half-step, and bright became wistful.",
  },
  {
    id: "suspended-tide",
    title: "Suspended Tide",
    tonic: C4,
    scale: "chromatic",
    architecture: "tide",
    bells: [anchor(C4, -4, 0.2), tunable(FS4, D4, FS4, 0, -1.8, 0.55), fixed(G4, 4, 0.6)],
    stages: [
      { goal: { kind: "chord", root: C4, quality: "sus4" }, label: "Suspended 4th", ratio: "6:8:9", hint: "Bring the middle bell to a fourth above C and feel it lean.", reference: [C4, F4, G4] },
      { goal: { kind: "chord", root: C4, quality: "major" }, label: "Major triad", ratio: "4:5:6", hint: "Now let the suspended bell fall one half-step.", reference: [C4, E4, G4] },
    ],
    lesson: "The suspended fourth leans on the fifth. Falling a half-step lets it rest.",
  },
  {
    id: "overtone-arch",
    title: "Harmonic Overtone Arch",
    tonic: C3,
    scale: "diatonic",
    architecture: "spiral",
    bells: [anchor(C3, -4.6, 1.8), tunable(A3, G3, E4, -2.3, -1.7, 0.7), tunable(E4, D4, A4, 1.7, -2, 1.4), tunable(A4, G4, E5, 4.5, 1, 2.1)],
    stages: [
      { goal: { kind: "ratio", parts: [1, 2, 3, 4] }, label: "First four harmonics", ratio: "1:2:3:4", hint: "Climb the spiral: twice, three times, then four times the anchor.", reference: [C3, C4, G4, C5] },
    ],
    lesson: "Every ringing string hides this ladder. Its overtones sound at 2, 3 and 4 times the lowest pitch.",
  },
  {
    id: "cadence-of-the-deep",
    title: "Cadence of the Deep",
    tonic: C4,
    scale: "chromatic",
    architecture: "arcade",
    bells: [tunable(E3, C3, F3, -4.7, 1), anchor(G3, -1.7, -1.6, 0.35), tunable(A3, A3, D4, 1.7, -1.6, 0.35), tunable(FS4, D4, G4, 4.7, 1)],
    stages: [
      { goal: { kind: "chord", root: G3, quality: "dom7" }, label: "Dominant 7th on G", ratio: "G · B · D · F", hint: "Gather the tension: G, B, D and F.", reference: [D3, G3, B3, F4] },
      { goal: { kind: "chord", root: C4, quality: "major" }, label: "C major", ratio: "C · E · G · C", hint: "Let each voice step to its nearest resting place.", reference: [C3, G3, C4, E4] },
    ],
    lesson: "B rises to C and F falls to E. That pull is the engine of the cadence.",
  },
  {
    id: "symphony-of-the-reef",
    title: "Symphony of the Reef",
    tonic: C4,
    scale: "diatonic",
    architecture: "symphony",
    bells: [anchor(C3, -4.8, 1.2), tunable(E3, D3, B3, -1.8, -2, 0.5), tunable(G3, G3, D4, 1.8, -2, 0.5), tunable(F4, D4, A4, 4.8, 1.2)],
    stages: [
      { goal: { kind: "chord", root: F3, quality: "maj7" }, label: "F major 7th", ratio: "F · A · C · E", hint: "Open wide: F, A, C and E.", reference: [C3, F3, A3, E4] },
      { goal: { kind: "chord", root: A3, quality: "min7" }, label: "A minor 7th", ratio: "A · C · E · G", hint: "Only one voice needs to climb.", reference: [C3, G3, A3, E4] },
      { goal: { kind: "chord", root: C4, quality: "maj7" }, label: "C major 7th", ratio: "8:12:15:20", hint: "Lift the last voice. Two triads shine through each other.", reference: [C3, G3, B3, E4] },
    ],
    lesson: "C major and E minor sound at once, sharing two notes. One step at a time carried you here.",
  },
];

export const COMPOSER_PRESETS: readonly ComposerPreset[] = [
  { id: "pentatonic", title: "Coral pentatonic", tonic: C4, pitches: [C4, D4, E4, G4, A4, C5, D5, E5] },
  { id: "diatonic", title: "Sunlit diatonic", tonic: C4, pitches: [C4, D4, E4, F4, G4, A4, 71, C5] },
  { id: "abyssal", title: "Abyssal minor", tonic: A3, pitches: [A3, C4, D4, E4, G4, A4, C5, D5] },
];

/** The composer garden: eight free bells in a ring, tunable by step within an octave window. */
export function composerChamber(preset: ComposerPreset): Chamber {
  return {
    id: `composer-${preset.id}`,
    title: "Free Reef Composer",
    tonic: preset.tonic,
    scale: "chromatic",
    architecture: "symphony",
    bells: preset.pitches.map((midi, i) => {
      const angle = Math.PI * (1.06 - (i / (preset.pitches.length - 1)) * 1.12);
      return tunable(midi, midi - 5, midi + 5, Math.cos(angle) * 6.1, 1.6 - Math.sin(angle) * 4.5, 0.12 * i);
    }),
    stages: [],
    lesson: "",
  };
}
