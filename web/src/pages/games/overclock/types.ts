// Shared types, grid geometry, and UI strings for OVERCLOCK.

export type GateKind = "NOT" | "NAND" | "AND" | "OR" | "XOR" | "LATCH";
export type Tool = "WIRE" | GateKind | "ERASE";
export type Bit = 0 | 1;
export type Hz = 1 | 4 | 16 | 32 | 64;
export type OverclockMode = "daily" | "endless";

export const GATE_KINDS: readonly GateKind[] = ["NOT", "NAND", "AND", "OR", "XOR", "LATCH"];
/** Tray order; index + 1 is the keyboard shortcut. */
export const TOOLS: readonly Tool[] = ["WIRE", "NOT", "NAND", "AND", "OR", "XOR", "LATCH", "ERASE"];
export const HZ_STEPS: readonly Hz[] = [1, 4, 16, 32, 64];
/** Clock period in gate-delay sub-ticks. A signal must hold for SETUP_WINDOW of them to be read. */
export const PERIOD: Readonly<Record<Hz, number>> = { 1: 16, 4: 8, 16: 4, 32: 3, 64: 2 };
export const SETUP_WINDOW = 2;

export const COLS = 10;
export const ROWS = 7;
/** One extra column on each side holds the input (x = -1) and output (x = COLS) pins. */
export const STRIDE = COLS + 2;

export const cellAt = (x: number, y: number): number => y * STRIDE + x + 1;
export const cellX = (cell: number): number => (cell % STRIDE) - 1;
export const cellY = (cell: number): number => Math.floor(cell / STRIDE);
export const isPad = (cell: number): boolean => {
  const x = cellX(cell);
  return cell >= 0 && cell < STRIDE * ROWS && x >= 0 && x < COLS;
};
export const areAdjacent = (a: number, b: number): boolean =>
  Math.abs(cellX(a) - cellX(b)) + Math.abs(cellY(a) - cellY(b)) === 1;
export const edgeKey = (a: number, b: number): number => (a < b ? a * 1000 + b : b * 1000 + a);

/** `path[0]` is always the driving pin or gate, so every trace is self-contained. */
export interface Trace {
  readonly path: readonly number[];
}

export interface Die {
  readonly gates: ReadonlyMap<number, GateKind>;
  readonly traces: readonly Trace[];
}

export const EMPTY_DIE: Die = { gates: new Map(), traces: [] };

export interface NetNode {
  readonly kind: "IN" | GateKind;
  /** Node indices. A two-input gate with one source has both inputs tied together. */
  readonly inputs: readonly number[];
  readonly cell: number;
  /** Trace segments this node drives; adds switching power. */
  readonly wireLen: number;
}

export interface Netlist {
  readonly nodes: readonly NetNode[];
  readonly inputCount: number;
  /** Node index per output, or -1 when nothing is connected. */
  readonly outs: readonly number[];
}

export interface Contract {
  readonly id: string;
  readonly index: number;
  readonly titleKey: StringKey;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly inputRows: readonly number[];
  readonly outputRows: readonly number[];
  /** One bitmask per output: bit `v` is the target for input vector `v`. */
  readonly truth: readonly number[];
  readonly parts: readonly GateKind[];
  readonly reference: Netlist;
}

export interface DesignMetrics {
  readonly gates: number;
  readonly hz: Hz;
  readonly power: number;
  readonly pureNand: boolean;
}

export const inputPin = (c: Contract, i: number): number => cellAt(-1, c.inputRows[i]);
export const outputPin = (c: Contract, i: number): number => cellAt(COLS, c.outputRows[i]);
export const isInputPin = (c: Contract, cell: number): boolean => cellX(cell) === -1 && c.inputRows.includes(cellY(cell));
export const isOutputPin = (c: Contract, cell: number): boolean => cellX(cell) === COLS && c.outputRows.includes(cellY(cell));
export const arity = (kind: GateKind): number => (kind === "NOT" || kind === "LATCH" ? 1 : 2);

/** English source strings; the catalog overrides them once `games.overclock.*` lands in i18n. */
export const STRINGS = {
  title: "Overclock",
  c1: "Signal Inverter",
  c2: "Safety Interlock",
  c3: "Dual-Rail XOR",
  c4: "De Morgan Filter",
  c5: "Majority Voter",
  c6: "Half Adder",
  c7: "2:1 Multiplexer",
  c8: "Pipelined Parity Core",
  dailyContract: "Daily Silicon",
  endlessContract: "Custom Silicon",
  wire: "Wire",
  latch: "Latch",
  erase: "Erase",
  undo: "Undo",
  run: "Run",
  stop: "Stop",
  dial: "Overclock dial",
  hertz: "{n} Hz",
  gates: "Gates",
  power: "Power",
  milliwatts: "{n} mW",
  score: "Score",
  maxHz: "Max stable Hz",
  previous: "Previous contract",
  next: "Next contract",
  nextContract: "Next contract",
  improve: "Improve it",
  playEndless: "Play endless",
  locked: "Not in this contract",
  hintStart: "Tap the glowing dot to place NOT, then drag gold from A to Q.",
  hintWire: "Drag gold from the glowing pin to the output.",
  hintGate: "Tap the trace to drop in a gate.",
  hintRun: "Waveforms match. Press Run.",
  open: "Output {pin} is not connected.",
  mismatch: "Output {pin} has the wrong value.",
  hazard: "Fuse blown. Timing gap: Δ{n}.",
  hazardLate: "Fuse blown. Balance the paths or add latches.",
  loop: "Signals cannot loop back.",
  full: "That gate has no free input.",
  blocked: "Another trace is in the way.",
  passed: "Silicon verified",
  pureNand: "Pure NAND",
  cleanRun: "No blown fuses",
  histogramNote: "Compared with simulated designs",
  better: "Beats {n}%",
  barLabel: "{metric}: {value}. Beats {n}% of simulated designs.",
  how1: "Drag gold traces from inputs to outputs. Tap a pad for a gate.",
  how2: "Match every target waveform, then press Run.",
  how3: "Turn up the dial. Uneven path lengths blow the fuse.",
  controls: "1–8 parts, Space run, +/− Hz, arrows and Enter to build, right-click to erase",
  dieLabel: "Circuit board, {gates} gates placed",
  cursor: "Column {x}, row {y}: {part}",
  emptyPad: "empty pad",
} as const;
export type StringKey = keyof typeof STRINGS;

type Translate = (key: string, params?: Record<string, string | number>) => string;
export type Say = (key: StringKey, params?: Record<string, string | number>) => string;

export const createSay = (t: Translate): Say => (key, params) => {
  const id = `games.overclock.${key}`;
  const out = t(id, params);
  if (out !== id) return out;
  return STRINGS[key].replace(/\{(\w+)\}/g, (whole, name: string) => (params && name in params ? String(params[name]) : whole));
};
