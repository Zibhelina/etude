import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type LabTab = "euclid" | "clock";
interface EuclidRow { idx: number; r: number; q: number | null; s: number; t: number }
interface DivStep { dividend: number; divisor: number; q: number; rem: number }

const TAP = { minHeight: 44 };
const SUP = ["⁰", "¹", "²", "³", "⁴", "⁵", "⁶", "⁷", "⁸", "⁹"] as const;
const toSup = (n: number): string => String(n).replace(/[0-9]/g, (d) => SUP[Number(d)] ?? d);
const mix = (color: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, var(--card))`;
const INPUT_STYLE = {
  ...TAP,
  width: "100%",
  padding: "0 12px",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--card)",
  color: "var(--foreground)",
  fontSize: 15,
  fontVariantNumeric: "tabular-nums" as const,
};

function gcdInt(a: number, b: number): number {
  let [x, y] = [Math.abs(a), Math.abs(b)];
  while (y !== 0) { const t = y; y = x % y; x = t; }
  return x || 1;
}

function extendedEuclid(a: number, b: number): { rows: EuclidRow[]; steps: DivStep[]; g: number; s: number; t: number } {
  const rows: EuclidRow[] = [{ idx: 0, r: a, q: null, s: 1, t: 0 }, { idx: 1, r: b, q: null, s: 0, t: 1 }];
  const steps: DivStep[] = [];
  for (let i = 1; rows[i].r !== 0 && i < 24; i++) {
    const [prev, cur] = [rows[i - 1], rows[i]];
    const q = Math.floor(prev.r / cur.r);
    const rem = prev.r - q * cur.r;
    steps.push({ dividend: prev.r, divisor: cur.r, q, rem });
    rows.push({ idx: i + 1, r: rem, q, s: prev.s - q * cur.s, t: prev.t - q * cur.t });
  }
  const win = rows[rows.length - 2] ?? rows[0];
  return { rows, steps, g: win.r, s: win.s, t: win.t };
}

function factorLabel(n: number): string {
  const parts: string[] = [];
  let x = n;
  for (let p = 2; p * p <= x; p++) {
    if (x % p === 0) {
      let e = 0;
      while (x % p === 0) { x /= p; e++; }
      parts.push(e > 1 ? `${p}${toSup(e)}` : String(p));
    }
  }
  if (x > 1) parts.push(String(x));
  return parts.join(" · ");
}

const PRESETS = [
  { a: 252, b: 105, label: "(252, 105)" },
  { a: 97, b: 35, label: "(97, 35)" },
  { a: 588, b: 252, label: "(588, 252)" },
  { a: 42, b: 17, label: "(42, 17)" },
] as const;

export function DmEuclidModularLabWidget({ config }: WidgetProps) {
  const [tab, setTab] = useState<LabTab>(config?.defaultTab === "clock" ? "clock" : "euclid");
  const [aStr, setAStr] = useState("97");
  const [bStr, setBStr] = useState("35");
  const [modM, setModM] = useState(12);
  const [clockA, setClockA] = useState(5);

  const aVal = useMemo(() => { const n = Math.floor(Number(aStr)); return Number.isFinite(n) && n >= 1 ? Math.min(9999, n) : 97; }, [aStr]);
  const bVal = useMemo(() => { const n = Math.floor(Number(bStr)); return Number.isFinite(n) && n >= 1 ? Math.min(9999, n) : 35; }, [bStr]);

  const euclid = useMemo(() => {
    const res = extendedEuclid(aVal, bVal);
    return { ...res, invModB: bVal >= 2 && res.g === 1 ? ((res.s % bVal) + bVal) % bVal : null };
  }, [aVal, bVal]);

  const safeA = ((clockA - 1) % Math.max(1, modM - 1)) + 1;

  const clock = useMemo(() => {
    const units = Array.from({ length: modM - 1 }, (_, i) => i + 1).filter((k) => gcdInt(k, modM) === 1);
    const g = gcdInt(safeA, modM);
    const inv = g === 1 ? ((extendedEuclid(safeA, modM).s % modM) + modM) % modM : null;
    const orbit: number[] = [];
    if (g === 1) {
      let cur = 1;
      for (let step = 0; step <= modM; step++) {
        orbit.push(cur);
        cur = (cur * safeA) % modM;
        if (cur === 1) { orbit.push(1); break; }
      }
    } else {
      const seen = new Set<number>();
      for (let cur = 0; !seen.has(cur) && orbit.length <= modM; cur = (cur + safeA) % modM) {
        seen.add(cur);
        orbit.push(cur);
      }
      orbit.push(0);
    }
    return { units, phi: units.length, g, inv, orbit, order: g === 1 ? orbit.length - 1 : null, factor: factorLabel(modM) };
  }, [modM, safeA]);

  const displayedSteps = euclid.steps.slice(0, 6);
  const maxDividend = Math.max(aVal, bVal, 1);
  const ptAt = (k: number, r: number) => {
    const ang = -Math.PI / 2 + (k / modM) * Math.PI * 2;
    return { x: 156 + Math.cos(ang) * r, y: 130 + Math.sin(ang) * r };
  };

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Number theory lab mode">
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "euclid"} onClick={() => setTab("euclid")}>Euclid &amp; Bézout</button>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "clock"} onClick={() => setTab("clock")}>Mod Clock &amp; φ(m)</button>
        </div>
        {tab === "euclid" && (
          <div className="cw-row">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" className="cw-btn" style={TAP} onClick={() => { setAStr(String(p.a)); setBStr(String(p.b)); }}>{p.label}</button>
            ))}
          </div>
        )}
      </div>

      {tab === "euclid" ? (
        <>
          <div className="cw-controls">
            <label className="cw-control">
              <div className="cw-control-head"><span className="cw-control-label">Integer <CourseMath tex="a" /> (1–9999)</span><span className="cw-control-val"><CourseMath tex={`a = ${aVal}`} /></span></div>
              <input type="number" inputMode="numeric" min={1} max={9999} value={aStr} aria-label="Integer a" onChange={(e) => setAStr(e.target.value)} style={INPUT_STYLE} />
            </label>
            <label className="cw-control">
              <div className="cw-control-head"><span className="cw-control-label">Integer <CourseMath tex="b" /> (modulus, 1–9999)</span><span className="cw-control-val"><CourseMath tex={`b = ${bVal}`} /></span></div>
              <input type="number" inputMode="numeric" min={1} max={9999} value={bStr} aria-label="Integer b" onChange={(e) => setBStr(e.target.value)} style={INPUT_STYLE} />
            </label>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 198" className="cw-svg" role="img" aria-label="Division algorithm remainder descent strips and equations">
              <text x={20} y={20} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 700 }}>Division Algorithm Descent ({euclid.steps.length} step{euclid.steps.length === 1 ? "" : "s"})</text>
              <text x={620} y={20} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontWeight: 700 }}>gcd({aVal}, {bVal}) = {euclid.g}</text>

              {displayedSteps.map((st, i) => {
                const y = 32 + i * 26;
                const totalW = Math.max(24, (st.dividend / maxDividend) * 356);
                const quotW = ((st.q * st.divisor) / st.dividend) * totalW;
                const remW = Math.max(0, totalW - quotW);
                const fin = st.rem === 0;
                const tone = fin ? "var(--cw-positive)" : "var(--cw-accent)";
                return (
                  <g key={`ds-${i}`}>
                    <text x={20} y={y + 15} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>{i + 1}.</text>
                    {quotW > 0 && <rect x={46} y={y + 2} width={quotW} height={18} rx={3} fill={mix(tone, 22)} stroke={tone} strokeWidth={1.2} />}
                    {st.q > 1 && st.q <= 6 && Array.from({ length: st.q - 1 }, (_, k) => (
                      <line key={`cut-${k}`} x1={46 + ((k + 1) * quotW) / st.q} x2={46 + ((k + 1) * quotW) / st.q} y1={y + 2} y2={y + 20} stroke={tone} strokeWidth={1} strokeOpacity={0.6} />
                    ))}
                    {remW > 0.5 && <rect x={46 + quotW} y={y + 2} width={Math.max(4, remW)} height={18} rx={2} fill={mix("var(--cw-contrast)", 24)} stroke="var(--cw-contrast)" strokeWidth={1.2} />}
                    <text x={416} y={y + 15} className="cw-svg-tick" style={{ fill: fin ? "var(--cw-positive)" : "var(--foreground)", fontWeight: fin ? 700 : 500, fontSize: 11.5 }}>
                      {st.dividend} = {st.q}·{st.divisor} + {st.rem}
                    </text>
                  </g>
                );
              })}
              {euclid.steps.length > 6 && (
                <text x={46} y={192} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>+ {euclid.steps.length - 6} more steps in Bézout table below</text>
              )}
            </svg>
          </div>

          <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--cw-hairline)", color: "var(--muted-foreground)", textAlign: "left" }}>
                  <th style={{ padding: "5px 6px" }}>k</th><th style={{ padding: "5px 6px" }}>Remainder r</th><th style={{ padding: "5px 6px" }}>Quotient q</th><th style={{ padding: "5px 6px" }}>s</th><th style={{ padding: "5px 6px" }}>t</th><th style={{ padding: "5px 6px" }}>Bézout Check (s·a + t·b)</th>
                </tr>
              </thead>
              <tbody>
                {euclid.rows.map((row, idx) => {
                  const win = idx === euclid.rows.length - 2;
                  return (
                    <tr key={row.idx} style={{ borderBottom: "1px solid var(--cw-hairline)", background: win ? "color-mix(in oklab, var(--cw-positive) 12%, transparent)" : "transparent", fontWeight: win ? 700 : 400, color: win ? "var(--cw-positive)" : "var(--foreground)" }}>
                      <td style={{ padding: "5px 6px" }}>{row.idx}</td><td style={{ padding: "5px 6px" }}>{row.r}</td><td style={{ padding: "5px 6px", color: "var(--muted-foreground)" }}>{row.q === null ? "—" : row.q}</td>
                      <td style={{ padding: "5px 6px" }}>{row.s}</td><td style={{ padding: "5px 6px" }}>{row.t}</td><td style={{ padding: "5px 6px" }}>({row.s})({aVal}) + ({row.t})({bVal}) = {row.r}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <>
          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head"><span className="cw-control-label">Modulus <CourseMath tex="m" /></span><span className="cw-control-val"><CourseMath tex={`m = ${modM},\\; \\varphi(${modM}) = ${clock.phi}`} /></span></div>
              <input type="range" className="cw-slider" style={TAP} min={2} max={24} step={1} value={modM} aria-label="Modulus m" onChange={(e) => { const m = Number(e.target.value); setModM(m); setClockA((p) => Math.min(p, m - 1)); }} />
            </div>
            <div className="cw-control">
              <div className="cw-control-head"><span className="cw-control-label">Element <CourseMath tex="a \in \mathbb{Z}_m" /></span><span className="cw-control-val"><CourseMath tex={`a = ${safeA},\\; \\gcd(${safeA},${modM}) = ${clock.g}`} /></span></div>
              <input type="range" className="cw-slider" style={TAP} min={1} max={Math.max(1, modM - 1)} step={1} value={safeA} aria-label="Element a modulo m" onChange={(e) => setClockA(Number(e.target.value))} />
            </div>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 256" className="cw-svg" role="img" aria-label="Modular clock showing Euler totient units and multiplicative inverse orbit">
              <circle cx={156} cy={130} r={86} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1.3} />
              {clock.orbit.slice(1).map((to, idx) => {
                const [p1, p2] = [ptAt(clock.orbit[idx], 86), ptAt(to, 86)];
                return <line key={`orb-${idx}`} x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke={clock.g === 1 ? "var(--cw-accent-blue)" : "var(--cw-negative)"} strokeWidth={1.7} strokeOpacity={0.75} />;
              })}
              {clock.inv !== null && (
                <line x1={ptAt(safeA, 86).x} y1={ptAt(safeA, 86).y} x2={ptAt(clock.inv, 86).x} y2={ptAt(clock.inv, 86).y} stroke="var(--cw-positive)" strokeWidth={2} strokeDasharray="4 3" />
              )}
              {Array.from({ length: modM }, (_, k) => {
                const [dot, lbl] = [ptAt(k, 86), ptAt(k, 107)];
                const isUnit = k > 0 && gcdInt(k, modM) === 1;
                const [isA, isInv] = [k === safeA, clock.inv === k];
                const col = isA ? "var(--cw-contrast)" : isInv ? "var(--cw-positive)" : isUnit ? "var(--cw-accent)" : "var(--cw-axis)";
                return (
                  <g key={`clk-${k}`}>
                    <circle cx={dot.x} cy={dot.y} r={isA || isInv ? 5.8 : isUnit ? 4.3 : 3.2} fill={isA || isInv || isUnit ? col : "var(--card)"} stroke={col} strokeWidth={1.4} />
                    <text x={lbl.x} y={lbl.y + 3.5} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: modM > 18 ? 9.5 : 11, fontWeight: isA || isInv || isUnit ? 700 : 400, fill: isA || isInv || isUnit ? col : "var(--muted-foreground)" }}>{k}</text>
                  </g>
                );
              })}
              <text x={156} y={126} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 700 }}>ℤ/{modM}ℤ</text>
              <text x={156} y={142} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-accent)", fontWeight: 600 }}>φ({modM}) = {clock.phi}</text>

              <rect x={306} y={20} width={316} height={216} rx={8} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1.2} />
              <text x={324} y={44} className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontWeight: 700 }}>EULER TOTIENT &amp; INVERTIBILITY</text>
              <text x={324} y={66} className="cw-svg-tick" style={{ fill: "var(--foreground)" }}>Modulus m = {modM} = {clock.factor} · φ({modM}) = {clock.phi}</text>
              <text x={324} y={88} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>Units ℤₘ*: {"{" + clock.units.slice(0, 10).join(", ") + (clock.units.length > 10 ? ", …" : "") + "}"}</text>
              <line x1={324} y1={104} x2={604} y2={104} stroke="var(--cw-hairline)" strokeWidth={1} />
              <text x={324} y={128} className="cw-svg-tag" style={{ fill: clock.inv !== null ? "var(--cw-positive)" : "var(--cw-negative)", fontWeight: 700 }}>
                {clock.inv !== null ? `INVERTIBLE: ${safeA}⁻¹ ≡ ${clock.inv} (mod ${modM})` : `NOT INVERTIBLE: gcd(${safeA}, ${modM}) = ${clock.g}`}
              </text>
              <text x={324} y={150} className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 11.5 }}>
                {clock.inv !== null ? `Check: ${safeA} · ${clock.inv} = ${safeA * clock.inv} ≡ 1 (mod ${modM})` : `Zero divisor: ${safeA} · ${modM / clock.g} = ${safeA * (modM / clock.g)} ≡ 0 (mod ${modM})`}
              </text>
              <text x={324} y={174} className="cw-svg-tick" style={{ fill: "var(--cw-accent-blue)", fontWeight: 600, fontSize: 11 }}>
                {clock.inv !== null ? `Power orbit order = ${clock.order} (divides φ(${modM}) = ${clock.phi})` : `Multiples of ${safeA} only hit multiples of ${clock.g} (skipping 1)`}
              </text>
              <text x={324} y={202} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
                {clock.inv !== null ? `Euler's Theorem: ${safeA}${toSup(clock.phi)} ≡ 1 (mod ${modM})` : "Pick an accent-filled unit dot to restore invertibility"}
              </text>
            </svg>
          </div>
        </>
      )}

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">{tab === "euclid" ? "Bézout Identity" : "Euler's Totient"}</span>
          <span className="cw-metric-v cw-positive">
            <CourseMath tex={tab === "euclid" ? `(${euclid.s})\\cdot ${aVal} + (${euclid.t})\\cdot ${bVal} = ${euclid.g}` : `\\varphi(${modM}) = ${clock.phi}`} />
          </span>
          <span className="cw-metric-k">{tab === "euclid" ? `Smallest positive combination of ${aVal} & ${bVal}` : `${((clock.phi / modM) * 100).toFixed(0)}% of residues in ℤ/${modM}ℤ are units`}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">{tab === "euclid" ? `Inverse of ${aVal} mod ${bVal}` : `Inverse of ${safeA} mod ${modM}`}</span>
          <span className={`cw-metric-v ${(tab === "euclid" ? euclid.invModB : clock.inv) !== null ? "cw-accent" : "cw-negative"}`}>
            {tab === "euclid" ? (
              euclid.invModB !== null ? <CourseMath tex={`${aVal}^{-1} \\equiv ${euclid.invModB} \\pmod{${bVal}}`} /> : <CourseMath tex={`\\text{None } (\\gcd = ${euclid.g})`} />
            ) : clock.inv !== null ? (
              <CourseMath tex={`${safeA}^{-1} \\equiv ${clock.inv} \\pmod{${modM}}`} />
            ) : (
              <CourseMath tex={`\\text{None } (\\gcd = ${clock.g})`} />
            )}
          </span>
          <span className="cw-metric-k">Invertible iff gcd(a, m) = 1</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Modular Law</span>
          <span className="cw-metric-v cw-contrast"><CourseMath tex={tab === "euclid" ? "sa + tb = \\gcd(a,b)" : "a^{\\varphi(m)} \\equiv 1 \\pmod m"} /></span>
          <span className="cw-metric-k">{tab === "euclid" ? "Drives Euclid's Lemma & RSA keygen" : "Holds whenever gcd(a, m) = 1"}</span>
        </div>
      </div>
    </div>
  );
}
