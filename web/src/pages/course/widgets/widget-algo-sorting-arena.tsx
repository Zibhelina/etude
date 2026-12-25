import { useEffect, useMemo, useState } from "react";
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

type SortAlgo = "insertion" | "merge" | "quick" | "heap";
type PresetId = "random" | "nearly" | "reversed" | "fewUnique";

interface SortFrame {
  arr: number[];
  compare: [number, number] | null;
  swap: [number, number] | null;
  pivot: number | null;
  range: [number, number] | null;
  settled: number[];
  comparisons: number;
  writes: number;
  note: string;
}

const ALGOS: Array<{ id: SortAlgo; label: string; worstTex: string; bestTex: string }> = [
  { id: "insertion", label: "Insertion Sort", worstTex: "O(n^2)", bestTex: "O(n)" },
  { id: "merge", label: "Mergesort", worstTex: "O(n \\log n)", bestTex: "O(n \\log n)" },
  { id: "quick", label: "Quicksort", worstTex: "O(n^2)", bestTex: "O(n \\log n)" },
  { id: "heap", label: "Heapsort", worstTex: "O(n \\log n)", bestTex: "O(n \\log n)" },
];

const PRESETS: Record<PresetId, { label: string; values: number[] }> = {
  random: { label: "Random", values: [9, 3, 13, 6, 1, 11, 8, 14, 4, 10, 2, 12, 5, 7] },
  nearly: { label: "Nearly Sorted", values: [1, 2, 4, 3, 5, 6, 8, 7, 9, 10, 12, 11, 13, 14] },
  reversed: { label: "Reversed", values: [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1] },
  fewUnique: { label: "Few Unique", values: [11, 3, 14, 7, 3, 11, 7, 14, 3, 11, 14, 7, 3, 7] },
};

const PRESET_ORDER: PresetId[] = ["random", "nearly", "reversed", "fewUnique"];

function buildSortTrace(algo: SortAlgo, base: number[]): SortFrame[] {
  const a = [...base];
  const n = a.length;
  const frames: SortFrame[] = [];
  let comparisons = 0;
  let writes = 0;

  const push = (
    note: string,
    compare: [number, number] | null = null,
    swap: [number, number] | null = null,
    pivot: number | null = null,
    range: [number, number] | null = null,
    settled: Iterable<number> = [],
  ) => {
    frames.push({ arr: [...a], compare, swap, pivot, range, settled: [...settled], comparisons, writes, note });
  };

  push("Initial array — step through or press Play to trace comparisons and writes.");

  if (algo === "insertion") {
    const settled = [0];
    for (let i = 1; i < n; i++) {
      const key = a[i];
      let j = i - 1;
      push(`Insert a[${i}] = ${key} into sorted prefix [0..${i - 1}].`, null, null, i, [0, i], settled);
      while (j >= 0) {
        comparisons += 1;
        push(`Compare a[${j}] = ${a[j]} against key ${key}.`, [j, j + 1], null, j + 1, [0, i], settled);
        if (a[j] <= key) break;
        a[j + 1] = a[j];
        writes += 1;
        push(`Shift ${a[j]} right to index ${j + 1}.`, null, [j, j + 1], null, [0, i], settled);
        j -= 1;
      }
      if (j + 1 !== i) {
        a[j + 1] = key;
        writes += 1;
        push(`Place key ${key} at index ${j + 1}.`, null, [j + 1, j + 1], null, [0, i], settled);
      }
      settled.push(i);
    }
  } else if (algo === "merge") {
    const mergeRange = (lo: number, mid: number, hi: number) => {
      const left = a.slice(lo, mid + 1);
      const right = a.slice(mid + 1, hi + 1);
      let i = 0, j = 0, k = lo;
      while (i < left.length && j < right.length) {
        comparisons += 1;
        push(`Merge [${lo}..${hi}]: compare ${left[i]} and ${right[j]}.`, [lo + i, mid + 1 + j], null, null, [lo, hi]);
        a[k] = left[i] <= right[j] ? left[i++] : right[j++];
        writes += 1;
        push(`Write ${a[k]} into merged slot ${k}.`, null, [k, k], null, [lo, hi]);
        k += 1;
      }
      const drain = (src: number[], idx: number, side: string) => {
        for (let p = idx; p < src.length; p++, k++) {
          a[k] = src[p];
          writes += 1;
          push(`Drain ${side} half: write ${a[k]} to slot ${k}.`, null, [k, k], null, [lo, hi]);
        }
      };
      drain(left, i, "left");
      drain(right, j, "right");
    };
    const sortRange = (lo: number, hi: number) => {
      if (lo >= hi) return;
      const mid = (lo + hi) >> 1;
      sortRange(lo, mid);
      sortRange(mid + 1, hi);
      mergeRange(lo, mid, hi);
    };
    sortRange(0, n - 1);
  } else if (algo === "quick") {
    const settled = new Set<number>();
    const qsort = (lo: number, hi: number) => {
      if (lo > hi) return;
      if (lo === hi) {
        settled.add(lo);
        return;
      }
      const pivotVal = a[hi];
      let store = lo;
      push(`Partition [${lo}..${hi}] around pivot a[${hi}] = ${pivotVal}.`, null, null, hi, [lo, hi], settled);
      for (let j = lo; j < hi; j++) {
        comparisons += 1;
        push(`Compare a[${j}] = ${a[j]} with pivot ${pivotVal}.`, [j, hi], null, hi, [lo, hi], settled);
        if (a[j] < pivotVal) {
          if (store !== j) {
            [a[store], a[j]] = [a[j], a[store]];
            writes += 2;
            push(`Swap a[${store}] and a[${j}] into left partition.`, null, [store, j], hi, [lo, hi], settled);
          }
          store += 1;
        }
      }
      if (store !== hi) {
        [a[store], a[hi]] = [a[hi], a[store]];
        writes += 2;
      }
      settled.add(store);
      push(`Pivot ${pivotVal} settles at final index ${store}.`, null, [store, hi], store, [lo, hi], settled);
      qsort(lo, store - 1);
      qsort(store + 1, hi);
    };
    qsort(0, n - 1);
  } else {
    const settled = new Set<number>();
    const siftDown = (start: number, end: number) => {
      let root = start;
      while (2 * root + 1 <= end) {
        const left = 2 * root + 1;
        const right = left + 1;
        let largest = left;
        if (right <= end) {
          comparisons += 1;
          push(`Heap sift [0..${end}]: compare children a[${left}] and a[${right}].`, [left, right], null, root, [0, end], settled);
          if (a[right] > a[left]) largest = right;
        }
        comparisons += 1;
        push(`Compare parent a[${root}] = ${a[root]} with child a[${largest}] = ${a[largest]}.`, [root, largest], null, root, [0, end], settled);
        if (a[largest] <= a[root]) break;
        [a[root], a[largest]] = [a[largest], a[root]];
        writes += 2;
        push(`Swap a[${root}] and a[${largest}] to restore max-heap.`, null, [root, largest], null, [0, end], settled);
        root = largest;
      }
    };
    for (let i = Math.floor(n / 2) - 1; i >= 0; i--) siftDown(i, n - 1);
    for (let end = n - 1; end > 0; end--) {
      [a[0], a[end]] = [a[end], a[0]];
      writes += 2;
      settled.add(end);
      push(`Extract heap max ${a[end]} into settled slot ${end}.`, null, [0, end], null, [0, end - 1], settled);
      siftDown(0, end - 1);
    }
  }

  push(`Sorted in ${comparisons} comparisons and ${writes} array writes.`, null, null, null, null, Array.from({ length: n }, (_, idx) => idx));
  return frames;
}

export function AlgoSortingArenaWidget({ config }: WidgetProps) {
  const initAlgo: SortAlgo =
    config?.defaultAlgo === "insertion" || config?.defaultAlgo === "merge" || config?.defaultAlgo === "quick" || config?.defaultAlgo === "heap"
      ? config.defaultAlgo
      : "quick";
  const initPreset: PresetId =
    config?.defaultPreset === "random" || config?.defaultPreset === "nearly" || config?.defaultPreset === "reversed" || config?.defaultPreset === "fewUnique"
      ? config.defaultPreset
      : "random";

  const [algo, setAlgo] = useState<SortAlgo>(initAlgo);
  const [preset, setPreset] = useState<PresetId>(initPreset);
  const [step, setStep] = useState(3);
  const [playing, setPlaying] = useState(false);

  const frames = useMemo(() => buildSortTrace(algo, PRESETS[preset].values), [algo, preset]);
  const maxStep = frames.length - 1;
  const safeStep = clamp(step, 0, maxStep);
  const frame = frames[safeStep];
  const algoMeta = ALGOS.find((item) => item.id === algo) ?? ALGOS[0];

  useEffect(() => {
    if (!playing) return;
    if (safeStep >= maxStep) { setPlaying(false); return; }
    const timer = window.setInterval(() => {
      setStep((prev) => {
        if (prev + 1 >= maxStep) { setPlaying(false); return maxStep; }
        return prev + 1;
      });
    }, 200);
    return () => window.clearInterval(timer);
  }, [playing, safeStep, maxStep]);

  const settledSet = useMemo(() => new Set(frame.settled), [frame.settled]);
  const svgW = 640, svgH = 236, padL = 24, baseY = 194, maxBarH = 144;
  const slotW = (svgW - padL * 2) / frame.arr.length;
  const barW = Math.max(14, slotW - 8);

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Sorting algorithm">
        {ALGOS.map((item) => (
          <button key={item.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={item.id === algo} onClick={() => { setPlaying(false); setAlgo(item.id); setStep(3); }}>
            {item.label}
          </button>
        ))}
      </div>

      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Input distribution preset">
          {PRESET_ORDER.map((id) => (
            <button key={id} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={id === preset} onClick={() => { setPlaying(false); setPreset(id); setStep(0); }}>
              {PRESETS[id].label}
            </button>
          ))}
        </div>

        <div className="cw-row" role="group" aria-label="Playback controls">
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Step back" disabled={safeStep <= 0} onClick={() => { setPlaying(false); setStep((s) => Math.max(0, s - 1)); }}>
            <SkipBack size={14} aria-hidden />
          </button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={playing} onClick={() => { if (safeStep >= maxStep) setStep(0); setPlaying((p) => !p); }}>
            {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            <span>{playing ? "Pause" : safeStep >= maxStep ? "Replay" : "Play"}</span>
          </button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Step forward" disabled={safeStep >= maxStep} onClick={() => { setPlaying(false); setStep((s) => Math.min(maxStep, s + 1)); }}>
            <SkipForward size={14} aria-hidden />
          </button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset trace" onClick={() => { setPlaying(false); setStep(0); }}>
            <RotateCcw size={14} aria-hidden />
          </button>
        </div>
      </div>

      <div className="cw-control">
        <div className="cw-control-head">
          <span className="cw-control-label">Execution step</span>
          <span className="cw-control-val">{safeStep} / {maxStep}</span>
        </div>
        <input type="range" className="cw-slider" min={0} max={maxStep} step={1} value={safeStep} aria-label="Sorting execution step" onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} />
      </div>

      <div className="cw-stage">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="cw-svg" role="img" aria-label={`${algoMeta.label} bars at step ${safeStep}`}>
          {frame.range && (
            <g>
              <rect x={padL + frame.range[0] * slotW + 2} y={baseY + 22} width={(frame.range[1] - frame.range[0] + 1) * slotW - 4} height={3} rx={0} fill="var(--cw-accent)" opacity={0.75} />
              <text x={padL + ((frame.range[0] + frame.range[1] + 1) / 2) * slotW} y={baseY + 35} textAnchor="middle" className="cw-svg-tag">
                active [{frame.range[0]}..{frame.range[1]}]
              </text>
            </g>
          )}
          <line x1={padL} x2={svgW - padL} y1={baseY} y2={baseY} stroke="var(--cw-axis)" strokeWidth={1.2} />
          {frame.pivot !== null && frame.range && (
            <line x1={padL + frame.range[0] * slotW} x2={padL + (frame.range[1] + 1) * slotW} y1={baseY - (frame.arr[frame.pivot] / 14) * maxBarH} y2={baseY - (frame.arr[frame.pivot] / 14) * maxBarH} stroke="var(--cw-contrast)" strokeWidth={1} strokeDasharray="4 3" opacity={0.75} />
          )}
          {frame.arr.map((val, idx) => {
            const x = padL + idx * slotW + (slotW - barW) / 2;
            const h = Math.max(8, (val / 14) * maxBarH);
            const y = baseY - h;
            const isSwap = frame.swap !== null && (frame.swap[0] === idx || frame.swap[1] === idx);
            const isCmp = frame.compare !== null && (frame.compare[0] === idx || frame.compare[1] === idx);
            const isPivot = frame.pivot === idx;
            const isSettled = settledSet.has(idx);
            let fill = "color-mix(in oklab, var(--foreground) 14%, transparent)";
            let stroke = "var(--cw-axis)";
            let strokeW = 1;
            if (isSettled) { fill = "var(--cw-accent-soft)"; stroke = "var(--cw-accent)"; }
            if (isCmp) { fill = "var(--cw-accent-fill)"; stroke = "var(--cw-accent)"; strokeW = 1.8; }
            if (isSwap || isPivot) { fill = "var(--cw-contrast-soft)"; stroke = "var(--cw-contrast)"; strokeW = 1.8; }
            const cx = x + barW / 2;
            const pillW = val >= 10 ? 22 : 16;
            return (
              <g key={idx}>
                <rect x={x} y={y} width={barW} height={h} rx={0} ry={0} fill={fill} stroke={stroke} strokeWidth={strokeW} />
                <rect x={cx - pillW / 2} y={y - 16} width={pillW} height={13} rx={3} fill="var(--cw-stage-bg)" />
                <text x={cx} y={y - 5.5} textAnchor="middle" className="cw-svg-tick">{val}</text>
                {isPivot && (
                  <text x={cx} y={y - 20} textAnchor="middle" className="cw-svg-tag" fill="var(--cw-contrast)">P</text>
                )}
                <text x={cx} y={baseY + 14} textAnchor="middle" className="cw-svg-tick">{idx}</text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Comparisons</span>
          <span className="cw-metric-v cw-accent">{frame.comparisons}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Swaps / writes</span>
          <span className="cw-metric-v cw-contrast">{frame.writes}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Best / worst time</span>
          <span className="cw-metric-v"><CourseMath tex={`${algoMeta.bestTex}\\;/\\;${algoMeta.worstTex}`} /></span>
        </div>
      </div>
      <p className="cw-note">{frame.note}</p>
    </div>
  );
}
