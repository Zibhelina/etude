import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { fmtNum, type WidgetProps } from "./calc-plot";

type SentenceId = "river" | "cat";

interface SentencePreset {
  id: SentenceId;
  label: string;
  tokens: [string, string, string, string, string];
  defaultQuery: number;
  q4: Array<[number, number, number, number]>;
  k4: Array<[number, number, number, number]>;
}

const DK = 16;
const SQRT_DK = Math.sqrt(DK);

const SENTENCES: SentencePreset[] = [
  {
    id: "river",
    label: "The bank by the river",
    tokens: ["The", "bank", "by", "the", "river"],
    defaultQuery: 1,
    q4: [[0.9, 0.2, 0.7, 0.1], [0.1, 1.6, 0.9, 0.5], [0.2, 0.8, 0.9, 1.1], [0.8, 0.6, 0.7, 0.2], [0.1, 1.4, 1.1, 0.4]],
    k4: [[1.0, 0.1, 0.3, 0.2], [0.2, 0.8, 1.3, 0.4], [0.2, 0.4, 0.4, 1.2], [0.9, 0.2, 0.3, 0.2], [0.1, 1.7, 1.0, 0.3]],
  },
  {
    id: "cat",
    label: "Cat sat on soft mat",
    tokens: ["Cat", "sat", "on", "soft", "mat"],
    defaultQuery: 1,
    q4: [[1.2, 0.8, 0.1, 0.2], [1.4, 0.5, 0.2, 1.1], [0.3, 0.9, 0.3, 1.2], [0.1, 0.2, 0.6, 1.6], [0.3, 0.9, 1.5, 0.8]],
    k4: [[1.5, 0.4, 0.2, 0.2], [0.6, 1.1, 0.3, 0.7], [0.2, 0.7, 0.3, 0.6], [0.1, 0.2, 1.6, 0.5], [0.2, 0.6, 0.8, 1.6]],
  },
];

const expand16 = (v: [number, number, number, number]): number[] => [...v, ...v, ...v, ...v];
const dot = (a: number[], b: number[]): number => a.reduce((s, x, i) => s + x * b[i], 0);

export function DlAttentionMatrixWidget({ config }: WidgetProps) {
  const initId: SentenceId = config?.defaultPreset === "cat" ? "cat" : "river";
  const initPreset = SENTENCES.find((s) => s.id === initId) ?? SENTENCES[0];

  const [sentenceId, setSentenceId] = useState<SentenceId>(initId);
  const [queryIdx, setQueryIdx] = useState<number>(initPreset.defaultQuery);
  const [causal, setCausal] = useState<boolean>(false);
  const [scaled, setScaled] = useState<boolean>(true);

  const preset = SENTENCES.find((s) => s.id === sentenceId) ?? SENTENCES[0];

  const { logits, weights } = useMemo(() => {
    const Q = preset.q4.map(expand16);
    const K = preset.k4.map(expand16);
    const div = scaled ? SQRT_DK : 1;
    const rawLogits: number[][] = [];
    const probs: number[][] = [];

    for (let i = 0; i < Q.length; i++) {
      const rowScores = K.map((kj, j) => (causal && j > i ? Number.NEGATIVE_INFINITY : dot(Q[i], kj) / div));
      rawLogits.push(rowScores);
      const maxS = Math.max(...rowScores.filter(Number.isFinite));
      const exps = rowScores.map((s) => (Number.isFinite(s) ? Math.exp(s - maxS) : 0));
      const sum = exps.reduce((a, b) => a + b, 0) || 1;
      probs.push(exps.map((e) => e / sum));
    }
    return { logits: rawLogits, weights: probs };
  }, [preset, causal, scaled]);

  const activeRow = weights[queryIdx];
  const activeLogits = logits[queryIdx];

  const { peakIdx, peakWeight, entropy } = useMemo(() => {
    let [bestJ, bestW, h] = [0, -1, 0];
    for (let j = 0; j < activeRow.length; j++) {
      const w = activeRow[j];
      if (w > bestW) {
        bestW = w;
        bestJ = j;
      }
      if (w > 1e-9) h -= w * Math.log2(w);
    }
    return { peakIdx: bestJ, peakWeight: bestW, entropy: h };
  }, [activeRow]);

  const selectSentence = (id: SentenceId) => {
    const next = SENTENCES.find((s) => s.id === id) ?? SENTENCES[0];
    setSentenceId(id);
    setQueryIdx(next.defaultQuery);
  };

  const tokenX = (j: number) => 76 + j * 122;
  const [cell, matX, matY, barX, barW] = [38, 112, 42, 368, 196];

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Sentence presets">
          {SENTENCES.map((s) => (
            <button key={s.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={s.id === preset.id} onClick={() => selectSentence(s.id)}>
              “{s.label}”
            </button>
          ))}
        </div>

        <div className="cw-row">
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={causal} onClick={() => setCausal((v) => !v)}>
            {causal ? "Causal Mask (GPT)" : "Bidirectional (BERT)"}
          </button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={scaled} onClick={() => setScaled((v) => !v)}>
            Scale <CourseMath tex="1/\sqrt{d_k}" />
          </button>
        </div>
      </div>

      <div className="cw-control">
        <div className="cw-control-head">
          <span className="cw-control-label">Select Query token <CourseMath tex="q_i" /></span>
          <span className="cw-control-val"><CourseMath tex={`i = ${queryIdx + 1}`} /> · “{preset.tokens[queryIdx]}”</span>
        </div>
        <div className="cw-row" role="group" aria-label="Query token selector">
          {preset.tokens.map((tok, i) => (
            <button key={`${tok}-${i}`} type="button" className="cw-btn" style={{ minHeight: 44, minWidth: 58 }} aria-pressed={i === queryIdx} onClick={() => setQueryIdx(i)}>
              {tok}
            </button>
          ))}
        </div>
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg viewBox="0 0 640 156" className="cw-svg" role="img" aria-label="Curved attention weight arcs between tokens">
          <text x={18} y={20} className="cw-svg-tag">Query “{preset.tokens[queryIdx]}” attention arcs</text>
          <text x={622} y={20} textAnchor="end" className="cw-svg-tag" style={{ fill: scaled ? "var(--cw-accent)" : "var(--cw-contrast)" }}>
            {causal ? "Causal decoder (j ≤ i)" : "Bidirectional encoder"} · {scaled ? `÷ √${DK} = ${SQRT_DK}` : "Unscaled (saturated)"}
          </text>

          {/* Layer 1: All attention arc paths painted before any weight pills */}
          {preset.tokens.map((_, j) => {
            const masked = causal && j > queryIdx;
            const w = activeRow[j];
            if (masked || w < 0.005) return null;
            const [x1, x2, yBase] = [tokenX(queryIdx), tokenX(j), 112];
            const [strokeW, opacity] = [1.1 + w * 5.2, 0.24 + w * 0.76];
            if (j === queryIdx) {
              return (
                <path key={`arc-${j}`} d={`M${x1 - 14},${yBase} C${x1 - 26},56 ${x1 + 26},56 ${x1 + 14},${yBase}`} fill="none" stroke="var(--cw-accent)" strokeWidth={strokeW} strokeOpacity={opacity} />
              );
            }
            const midX = (x1 + x2) / 2;
            const ctrlY = yBase - 8 - Math.abs(j - queryIdx) * 34;
            return (
              <path key={`arc-${j}`} d={`M${x1},${yBase} Q${midX},${ctrlY} ${x2},${yBase}`} fill="none" stroke="var(--cw-accent)" strokeWidth={strokeW} strokeOpacity={opacity} strokeLinecap="round" />
            );
          })}

          {/* Layer 2: Matte pill weight badges cleanly clear of arcs */}
          {preset.tokens.map((_, j) => {
            const masked = causal && j > queryIdx;
            const w = activeRow[j];
            if (masked || (j === queryIdx ? w < 0.05 : w < 0.06)) return null;
            const [x1, x2, yBase] = [tokenX(queryIdx), tokenX(j), 112];
            const dist = Math.abs(j - queryIdx);
            const lx = j === queryIdx ? x1 : (x1 + x2) / 2;
            const ctrlY = yBase - 8 - dist * 34;
            const ly = j === queryIdx ? 68 : 0.5 * (yBase + ctrlY) + (dist === 1 ? 2 : 0);
            return (
              <g key={`lbl-${j}`}>
                <rect x={lx - 16} y={ly - 7.5} width={32} height={15} rx={3} fill="var(--cw-stage-bg)" stroke="var(--cw-hairline)" strokeWidth={0.8} />
                <text x={lx} y={ly + 4} textAnchor="middle" className="cw-svg-tick" style={{ fill: j === peakIdx ? "var(--cw-accent)" : "var(--foreground)", fontWeight: j === peakIdx ? 700 : 500 }}>
                  {w.toFixed(2)}
                </text>
              </g>
            );
          })}

          {preset.tokens.map((tok, j) => {
            const cx = tokenX(j);
            const isQ = j === queryIdx;
            const masked = causal && j > queryIdx;
            return (
              <g key={`tok-${j}`} onClick={() => setQueryIdx(j)} style={{ cursor: "pointer" }}>
                <rect x={cx - 42} y={114} width={84} height={30} rx={6} fill={isQ ? "var(--cw-accent-soft)" : "var(--card)"} stroke={isQ ? "var(--cw-accent)" : "var(--border)"} strokeWidth={isQ ? 1.8 : 1} strokeDasharray={masked ? "3 3" : undefined} opacity={masked ? 0.5 : 1} />
                <text x={cx} y={133} textAnchor="middle" className="cw-svg-label" fill={masked ? "var(--muted-foreground)" : "var(--foreground)"}>
                  {tok}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox="0 0 640 252" className="cw-svg" role="img" aria-label="Square 5 by 5 attention weight heatmap">
          <text x={matX + cell * 2.5} y={18} textAnchor="middle" className="cw-svg-tag">Keys K (columns)</text>
          <text x={barX} y={18} className="cw-svg-tag">Active row softmax α({preset.tokens[queryIdx]}, ·)</text>

          {preset.tokens.map((tok, j) => (
            <text key={`col-${j}`} x={matX + j * cell + cell / 2} y={35} textAnchor="middle" className="cw-svg-tick">
              {tok}
            </text>
          ))}

          {preset.tokens.map((tok, i) => {
            const y = matY + i * cell;
            const isQ = i === queryIdx;
            return (
              <g key={`row-${i}`} onClick={() => setQueryIdx(i)} style={{ cursor: "pointer" }}>
                <text x={matX - 10} y={y + cell / 2 + 4} textAnchor="end" className="cw-svg-tag" style={{ fill: isQ ? "var(--cw-accent)" : "var(--muted-foreground)", fontWeight: isQ ? 700 : 500 }}>
                  {tok}
                </text>
                {weights[i].map((w, j) => {
                  const x = matX + j * cell;
                  const masked = causal && j > i;
                  const strong = !masked && w > 0.52;
                  return (
                    <g key={`c-${i}-${j}`}>
                      <rect x={x} y={y} width={cell} height={cell} fill={masked ? "var(--cw-stage-bg)" : "var(--cw-accent)"} fillOpacity={masked ? 1 : 0.06 + w * 0.84} stroke="var(--cw-hairline)" strokeWidth={1} />
                      <text x={x + cell / 2} y={y + cell / 2 + 4} textAnchor="middle" className="cw-svg-tick" style={{ fill: masked ? "var(--muted-foreground)" : strong ? "var(--card)" : "var(--foreground)", fontWeight: strong ? 700 : 400 }} opacity={masked ? 0.5 : 1}>
                        {masked ? "−∞" : w.toFixed(2)}
                      </text>
                    </g>
                  );
                })}
                {isQ && <rect x={matX} y={y} width={cell * 5} height={cell} fill="none" stroke="var(--cw-accent)" strokeWidth={2} />}
              </g>
            );
          })}

          {preset.tokens.map((tok, j) => {
            const y = matY + j * cell;
            const w = activeRow[j];
            const score = activeLogits[j];
            const masked = !Number.isFinite(score);
            return (
              <g key={`bar-${j}`}>
                <text x={barX} y={y + 13} className="cw-svg-tick" fill="var(--foreground)">{tok}</text>
                <text x={barX + barW} y={y + 13} textAnchor="end" className="cw-svg-tick">
                  {masked ? "masked (−∞)" : `z=${fmtNum(score, 1)} · α=${w.toFixed(2)}`}
                </text>
                <rect x={barX} y={y + 19} width={barW} height={10} fill="var(--cw-grid)" />
                {!masked && (
                  <rect x={barX} y={y + 19} width={Math.max(1, barW * w)} height={10} fill={j === peakIdx ? "var(--cw-accent)" : "var(--cw-accent-blue)"} opacity={j === peakIdx ? 0.95 : 0.6} />
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Strongest attention link</span>
          <span className="cw-metric-v cw-accent">“{preset.tokens[queryIdx]}” → “{preset.tokens[peakIdx]}” ({peakWeight.toFixed(2)})</span>
          <span className="cw-metric-k"><CourseMath tex="\mathrm{softmax}(QK^\top / \sqrt{d_k} + M)" /> · <CourseMath tex={`d_k=${DK}`} /></span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Distribution entropy</span>
          <span className={`cw-metric-v ${!scaled && entropy < 0.5 ? "cw-negative" : "cw-positive"}`}>
            <CourseMath tex={`H(\\alpha_i) = ${fmtNum(entropy, 2)}\\;\\text{bits}`} />
          </span>
          <span className="cw-metric-k">
            {!scaled && peakWeight > 0.9 ? "Softmax saturated near one-hot (tiny gradients)" : "Healthy spread preserves gradient flow"}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Masking mode</span>
          <span className="cw-metric-v">{causal ? "Causal Decoder (GPT)" : "Bidirectional (BERT)"}</span>
          <span className="cw-metric-k">
            {causal ? `Token ${queryIdx + 1} sees positions 1…${queryIdx + 1} only` : "Every query attends to all 5 keys"}
          </span>
        </div>
      </div>
    </div>
  );
}
