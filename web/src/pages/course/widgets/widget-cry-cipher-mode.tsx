import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type CipherMode = "ecb" | "cbc" | "ctr" | "aead";
type AeadSuite = "aes-gcm" | "chacha20";

const GRID_N = 8;
const TOTAL_BLOCKS = GRID_N * GRID_N;
const DEFAULT_FLIP = 28;
const TAP = { minHeight: 44 };

// 8x8 geometric Padlock emblem (4 distinct plaintext block values 0..3)
const ICON_P1: readonly number[] = [
  0, 0, 1, 1, 1, 1, 0, 0,  0, 1, 0, 0, 0, 0, 1, 0,
  0, 1, 0, 0, 0, 0, 1, 0,  1, 2, 2, 2, 2, 2, 2, 1,
  1, 2, 2, 3, 3, 2, 2, 1,  1, 2, 2, 3, 3, 2, 2, 1,
  1, 2, 2, 2, 2, 2, 2, 1,  0, 1, 1, 1, 1, 1, 1, 0,
];

// Second 8x8 geometric Diamond crest for CTR nonce-reuse XOR comparison
const ICON_P2: readonly number[] = [
  0, 0, 0, 2, 2, 0, 0, 0,  0, 0, 2, 3, 3, 2, 0, 0,
  0, 2, 3, 0, 0, 3, 2, 0,  2, 3, 0, 1, 1, 0, 3, 2,
  2, 3, 0, 1, 1, 0, 3, 2,  0, 2, 3, 0, 0, 3, 2, 0,
  0, 0, 2, 3, 3, 2, 0, 0,  0, 0, 0, 2, 2, 0, 0, 0,
];

const MODE_TABS: ReadonlyArray<{ id: CipherMode; label: string }> = [
  { id: "ecb", label: "ECB" },
  { id: "cbc", label: "CBC" },
  { id: "ctr", label: "CTR · Nonce Reuse" },
  { id: "aead", label: "AEAD (GCM / Poly1305)" },
];

const ROUND_KEYS = [0x5a, 0xa3, 0x3c] as const;

// True 3-round bijective 8-bit toy block cipher (17 * 241 === 1 mod 256)
function encBlock(input: number): number {
  let x = input & 0xff;
  for (let r = 0; r < ROUND_KEYS.length; r++) {
    x = ((x ^ ROUND_KEYS[r]) * 17 + 43) & 0xff;
    x = ((x << 3) | (x >>> 5)) & 0xff;
  }
  return x;
}

function decBlock(input: number): number {
  let x = input & 0xff;
  for (let r = ROUND_KEYS.length - 1; r >= 0; r--) {
    x = ((x >>> 3) | (x << 5)) & 0xff;
    x = ((((x - 43) & 0xff) * 241) ^ ROUND_KEYS[r]) & 0xff;
  }
  return x;
}

// Deterministic 32-bit polynomial authenticator tag over (AD, ciphertext, nonce)
function computeAuthTag(ct: readonly number[], nonce: number, adTampered: boolean, suite: AeadSuite): string {
  const mult = suite === "aes-gcm" ? 0x01000193 : 0x9e3779b1;
  let acc = ((nonce * 2654435761) ^ (adTampered ? 0xdeadbeef : 0x243f6a88)) >>> 0;
  for (let i = 0; i < ct.length; i++) {
    acc = Math.imul((acc ^ ct[i] ^ ((i + 1) * 31)) >>> 0, mult) >>> 0;
    acc = ((acc << 7) | (acc >>> 25)) >>> 0;
  }
  const hex = acc.toString(16).toUpperCase().padStart(8, "0");
  return `${hex.slice(0, 4)}·${hex.slice(4)}`;
}

const PLAIN_FILLS: readonly string[] = [
  "var(--cw-stage-bg)",
  "color-mix(in oklab, var(--foreground) 34%, var(--card))",
  "var(--cw-accent)",
  "var(--cw-contrast)",
];

const CIPHER_SHADES: readonly string[] = [
  "color-mix(in oklab, var(--foreground) 6%, var(--card))",
  "color-mix(in oklab, var(--foreground) 22%, var(--card))",
  "color-mix(in oklab, var(--foreground) 44%, var(--card))",
  "color-mix(in oklab, var(--cw-accent) 32%, var(--card))",
  "color-mix(in oklab, var(--cw-accent) 68%, var(--card))",
  "color-mix(in oklab, var(--cw-contrast) 36%, var(--card))",
  "color-mix(in oklab, var(--cw-contrast) 72%, var(--card))",
  "color-mix(in oklab, var(--cw-accent-blue) 56%, var(--card))",
];

const blockFill = (val: number, isPlain: boolean): string =>
  isPlain ? (PLAIN_FILLS[val & 3] ?? PLAIN_FILLS[0]) : CIPHER_SHADES[((val * 7) ^ (val >>> 3)) & 7];

interface GridPanelProps {
  x: number; y: number; title: string; subtitle: string;
  cells: readonly number[]; isPlain: boolean;
  tamperedIdx?: number | null; highlightIdxs?: ReadonlySet<number>;
  clickable?: boolean; rejected?: boolean; onCellClick?: (idx: number) => void;
}

function GridPanel({ x, y, title, subtitle, cells, isPlain, tamperedIdx, highlightIdxs, clickable, rejected, onCellClick }: GridPanelProps) {
  const cell = 20;
  const size = GRID_N * cell;
  return (
    <g>
      <text x={x + size / 2} y={y - 20} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>{title}</text>
      <text x={x + size / 2} y={y - 6} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>{subtitle}</text>
      <rect x={x - 1} y={y - 1} width={size + 2} height={size + 2} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1} />
      {cells.map((v, idx) => {
        const cx = x + (idx % GRID_N) * cell;
        const cy = y + Math.floor(idx / GRID_N) * cell;
        const isTampered = tamperedIdx === idx;
        const isHit = highlightIdxs?.has(idx) ?? false;
        return (
          <g key={idx} onClick={clickable && onCellClick ? () => onCellClick(idx) : undefined} style={clickable ? { cursor: "pointer" } : undefined}>
            <rect
              x={cx + 0.5} y={cy + 0.5} width={cell - 1} height={cell - 1}
              fill={blockFill(v, isPlain && !isHit)}
              stroke={isTampered || isHit ? "var(--cw-negative)" : "var(--cw-hairline)"}
              strokeWidth={isTampered || isHit ? 1.8 : 0.6}
            />
            {isTampered && (
              <text x={cx + cell / 2} y={cy + 13} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-negative)", fontWeight: 700, fontSize: 10 }}>⊕1</text>
            )}
          </g>
        );
      })}
      {rejected && (
        <g>
          <rect x={x + 6} y={y + 42} width={size - 12} height={76} rx={6} fill="var(--card)" stroke="var(--cw-negative)" strokeWidth={1.8} />
          <text x={x + size / 2} y={y + 72} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-negative)", fontWeight: 700, fontSize: 13 }}>REJECTED (⊥)</text>
          <text x={x + size / 2} y={y + 90} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--foreground)" }}>Auth Tag Mismatch</text>
          <text x={x + size / 2} y={y + 106} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>0 plaintext bytes released</text>
        </g>
      )}
    </g>
  );
}

export function CryCipherModeLabWidget({ config }: WidgetProps) {
  const initMode: CipherMode =
    config?.defaultMode === "cbc" || config?.defaultMode === "ctr" || config?.defaultMode === "aead"
      ? config.defaultMode
      : "ecb";

  const [mode, setMode] = useState<CipherMode>(initMode);
  const [ivSeed, setIvSeed] = useState<number>(0x47);
  const [reuseNonce, setReuseNonce] = useState<boolean>(true);
  const [aeadSuite, setAeadSuite] = useState<AeadSuite>("aes-gcm");
  const [tamperIdx, setTamperIdx] = useState<number | null>(null);
  const [adTampered, setAdTampered] = useState<boolean>(false);

  const selectMode = (next: CipherMode) => { setMode(next); setTamperIdx(null); setAdTampered(false); };
  const toggleBlockBit = (idx: number) => setTamperIdx((prev) => (prev === idx ? null : idx));

  const sim = useMemo(() => {
    const iv = ivSeed & 0xff;
    const nonce2 = reuseNonce ? iv : (iv + 0x5d) & 0xff;
    const emptySet = new Set<number>();

    if (mode === "ecb") {
      const ct = ICON_P1.map((b) => encBlock(b));
      return { left: ICON_P1, mid: ct, right: ct.map(decBlock), uniqueCt: new Set(ct).size, tagSent: "", tagCalc: "", authOk: true, corruptSet: emptySet };
    }
    if (mode === "cbc") {
      const ct: number[] = [];
      let prev = iv;
      for (let i = 0; i < TOTAL_BLOCKS; i++) { prev = encBlock(ICON_P1[i] ^ prev); ct.push(prev); }
      const rxCt = ct.map((b, i) => (tamperIdx === i ? (b ^ 1) & 0xff : b));
      const dec: number[] = [];
      const corruptSet = new Set<number>();
      let prevRx = iv;
      for (let i = 0; i < TOTAL_BLOCKS; i++) {
        const p = decBlock(rxCt[i]) ^ prevRx;
        dec.push(p);
        if (p !== ICON_P1[i]) corruptSet.add(i);
        prevRx = rxCt[i];
      }
      return { left: ICON_P1, mid: rxCt, right: dec, uniqueCt: new Set(ct).size, tagSent: "", tagCalc: "", authOk: true, corruptSet };
    }
    if (mode === "ctr") {
      const c1 = ICON_P1.map((b, i) => (b ^ encBlock((iv + i) & 0xff)) & 0xff);
      const c2 = ICON_P2.map((b, i) => (b ^ encBlock((nonce2 + i) & 0xff)) & 0xff);
      return { left: c1, mid: c2, right: c1.map((b, i) => (b ^ c2[i]) & 0xff), uniqueCt: new Set(c1).size, tagSent: "", tagCalc: "", authOk: true, corruptSet: emptySet };
    }
    const ct = ICON_P1.map((b, i) => (b ^ encBlock((iv + i) & 0xff)) & 0xff);
    const rxCt = ct.map((b, i) => (tamperIdx === i ? (b ^ 1) & 0xff : b));
    const tagSent = computeAuthTag(ct, iv, false, aeadSuite);
    const tagCalc = computeAuthTag(rxCt, iv, adTampered, aeadSuite);
    const authOk = tagSent === tagCalc;
    const dec = authOk ? rxCt.map((b, i) => (b ^ encBlock((iv + i) & 0xff)) & 0xff) : Array<number>(TOTAL_BLOCKS).fill(0);
    return { left: ICON_P1, mid: rxCt, right: dec, uniqueCt: new Set(ct).size, tagSent, tagCalc, authOk, corruptSet: emptySet };
  }, [mode, ivSeed, reuseNonce, aeadSuite, tamperIdx, adTampered]);

  const canTamper = mode === "cbc" || mode === "aead";
  const hasTamper = tamperIdx !== null || (mode === "aead" && adTampered);
  const ivHex = ivSeed.toString(16).toUpperCase().padStart(2, "0");
  const n2Hex = ((ivSeed + 0x5d) & 0xff).toString(16).toUpperCase().padStart(2, "0");

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Block cipher and AEAD modes">
          {MODE_TABS.map((t) => (
            <button key={t.id} type="button" role="tab" className="cw-tab" style={TAP} aria-selected={mode === t.id} onClick={() => selectMode(t.id)}>{t.label}</button>
          ))}
        </div>

        <div className="cw-row">
          {mode === "ctr" && (
            <button type="button" className="cw-btn" style={TAP} aria-pressed={reuseNonce} onClick={() => setReuseNonce((v) => !v)}>
              {reuseNonce ? "Nonce Reused (N₁ = N₂)" : "Fresh Nonce (N₁ ≠ N₂)"}
            </button>
          )}
          {mode === "aead" && (
            <button type="button" className="cw-btn" style={TAP} onClick={() => setAeadSuite((s) => (s === "aes-gcm" ? "chacha20" : "aes-gcm"))}>
              {aeadSuite === "aes-gcm" ? "AES-GCM" : "ChaCha20-Poly1305"}
            </button>
          )}
          {mode !== "ecb" && (
            <button type="button" className="cw-btn" style={TAP} onClick={() => setIvSeed((s) => (s * 37 + 19) & 0xff)}>
              New {mode === "cbc" ? "IV" : "Nonce"} (0x{ivHex})
            </button>
          )}
          {canTamper && (
            <button type="button" className="cw-btn" style={TAP} aria-pressed={tamperIdx !== null} onClick={() => setTamperIdx((prev) => (prev === null ? DEFAULT_FLIP : null))}>
              {tamperIdx !== null ? `Clear Bit Flip (#${tamperIdx})` : "Flip 1 Bit in C"}
            </button>
          )}
          {mode === "aead" && (
            <button type="button" className="cw-btn" style={TAP} aria-pressed={adTampered} onClick={() => setAdTampered((v) => !v)}>
              {adTampered ? "Restore AD Header" : "Tamper AD Header"}
            </button>
          )}
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 240" className="cw-svg" role="img" aria-label="Block cipher mode pixel grid encryption and authentication comparison">
          <GridPanel
            x={22} y={46}
            title={mode === "ctr" ? "Ciphertext C₁" : "Plaintext Grid P"}
            subtitle={mode === "ctr" ? `P₁ ⊕ KS(N₁=0x${ivHex})` : "8×8 blocks (4 values)"}
            cells={sim.left} isPlain={mode !== "ctr"}
          />

          <text x={208} y={132} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontWeight: 700, fontSize: 15 }}>{mode === "ctr" ? "⊕" : "→"}</text>
          <text x={208} y={148} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>{mode === "ctr" ? "XOR" : "E_K"}</text>

          <GridPanel
            x={236} y={46}
            title={mode === "ctr" ? "Ciphertext C₂" : "Ciphertext C"}
            subtitle={
              mode === "ctr" ? (reuseNonce ? "SAME nonce N₁!" : `Fresh N₂=0x${n2Hex}`)
                : canTamper ? "Click any block to flip 1 bit"
                  : `${sim.uniqueCt} unique blocks leak shape`
            }
            cells={sim.mid} isPlain={false} tamperedIdx={canTamper ? tamperIdx : null} clickable={canTamper} onCellClick={toggleBlockBit}
          />

          <text x={422} y={132} textAnchor="middle" className="cw-svg-tag" style={{ fill: mode === "aead" && !sim.authOk ? "var(--cw-negative)" : "var(--cw-accent)", fontWeight: 700, fontSize: 15 }}>
            {mode === "ctr" ? "=" : "→"}
          </text>
          <text x={422} y={148} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
            {mode === "ctr" ? "C₁⊕C₂" : mode === "aead" ? "Verify" : "D_K"}
          </text>

          <GridPanel
            x={450} y={46}
            title={mode === "ctr" ? "Attacker C₁ ⊕ C₂" : "Receiver Output"}
            subtitle={
              mode === "ctr" ? (reuseNonce ? "Keystream cancels → P₁ ⊕ P₂!" : "Unrelated keystreams → noise")
                : mode === "aead" ? (sim.authOk ? `Tag ${sim.tagSent} OK` : `${sim.tagSent} ≠ ${sim.tagCalc}`)
                  : sim.corruptSet.size > 0 ? "Silent corruption (no MAC!)" : "Decrypted grid"
            }
            cells={sim.right} isPlain={mode === "ctr" ? reuseNonce : sim.authOk}
            highlightIdxs={mode === "cbc" ? sim.corruptSet : undefined}
            rejected={mode === "aead" && !sim.authOk}
          />

          <text x={320} y={228} textAnchor="middle" className="cw-svg-tick" style={{ fill: hasTamper || mode === "ecb" || (mode === "ctr" && reuseNonce) ? "var(--cw-contrast)" : "var(--muted-foreground)", fontSize: 10.5 }}>
            {mode === "ecb" && "Equal plaintext blocks yield equal ciphertext blocks — padlock shape leaks through AES."}
            {mode === "cbc" && (tamperIdx === null ? "Random IV hides patterns. Click any ciphertext block to test silent tampering." : `Bit flip at C[${tamperIdx}] scrambles P[${tamperIdx}] & flips 1 bit in P[${Math.min(TOTAL_BLOCKS - 1, tamperIdx + 1)}] silently!`)}
            {mode === "ctr" && (reuseNonce ? "Two-Time Pad: C₁ ⊕ C₂ = P₁ ⊕ P₂ cancels keystream — both icons emerge!" : "Fresh nonces produce independent keystreams, so C₁ ⊕ C₂ stays uniform noise.")}
            {mode === "aead" && (sim.authOk ? `${aeadSuite === "aes-gcm" ? "GHASH" : "Poly1305"} authenticates AD + C. Click any block or AD to test forgery.` : `Forgery caught: tag ${sim.tagSent} ≠ ${sim.tagCalc}. Receiver aborts with ⊥.`)}
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Mode equation</span>
          <span className="cw-metric-v cw-accent">
            {mode === "ecb" && <CourseMath tex="C_i = E_K(P_i)" />}
            {mode === "cbc" && <CourseMath tex="C_i = E_K(P_i \oplus C_{i-1})" />}
            {mode === "ctr" && <CourseMath tex="C_i = P_i \oplus E_K(N \parallel i)" />}
            {mode === "aead" && <CourseMath tex="T = \mathrm{Auth}_K(A, C, N)" />}
          </span>
          <span className="cw-metric-k">
            {mode === "ecb" ? "Stateless · deterministic" : mode === "cbc" ? "Chained · malleable" : mode === "ctr" ? "Stream mode · parallel" : aeadSuite === "aes-gcm" ? "AES-CTR + GHASH" : "ChaCha20 + Poly1305"}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">{mode === "aead" ? "Authentication tag" : "Ciphertext diversity"}</span>
          <span className={`cw-metric-v ${mode === "ecb" || (mode === "ctr" && reuseNonce) || (mode === "aead" && !sim.authOk) ? "cw-negative" : "cw-positive"}`}>
            {mode === "aead" ? (sim.authOk ? `Valid · ${sim.tagSent}` : `Rejected · ${sim.tagCalc}`)
              : mode === "ctr" ? (reuseNonce ? "Keystream cancelled!" : `${sim.uniqueCt} / ${TOTAL_BLOCKS} distinct`)
                : `${sim.uniqueCt} / ${TOTAL_BLOCKS} distinct blocks`}
          </span>
          <span className="cw-metric-k">
            {mode === "aead" ? `Expected tag: ${sim.tagSent}` : mode === "ecb" ? "Only 4 unique values repeat" : mode === "cbc" ? `${sim.corruptSet.size} corrupted block(s) on decrypt` : reuseNonce ? "P₁ ⊕ P₂ leaked directly" : "Independent keystreams"}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Security verdict</span>
          <span className={`cw-metric-v ${mode === "aead" ? "cw-positive" : mode === "ecb" || (mode === "ctr" && reuseNonce) || tamperIdx !== null ? "cw-negative" : "cw-contrast"}`}>
            {mode === "ecb" ? "Broken (IND-CPA fail)" : mode === "cbc" ? "No Integrity (malleable)" : mode === "ctr" ? (reuseNonce ? "Broken (Two-Time Pad)" : "No Integrity (malleable)") : sim.authOk ? "IND-CPA + INT-CTXT" : "Tamper Blocked (⊥)"}
          </span>
          <span className="cw-metric-k">{mode === "aead" ? "Confidentiality + authenticity" : "Always prefer AEAD in production"}</span>
        </div>
      </div>
    </div>
  );
}
