import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

interface BondAtom {
  sym: string;
  name: string;
  en: number;
  ionCharge: string; // typical formal charge in ionic compounds
}

const BOND_ATOMS: BondAtom[] = [
  { sym: "H", name: "Hydrogen", en: 2.2, ionCharge: "+" },
  { sym: "Li", name: "Lithium", en: 0.98, ionCharge: "+" },
  { sym: "C", name: "Carbon", en: 2.55, ionCharge: "4+" },
  { sym: "N", name: "Nitrogen", en: 3.04, ionCharge: "3-" },
  { sym: "O", name: "Oxygen", en: 3.44, ionCharge: "2-" },
  { sym: "F", name: "Fluorine", en: 3.98, ionCharge: "-" },
  { sym: "Na", name: "Sodium", en: 0.93, ionCharge: "+" },
  { sym: "Mg", name: "Magnesium", en: 1.31, ionCharge: "2+" },
  { sym: "S", name: "Sulfur", en: 2.58, ionCharge: "2-" },
  { sym: "Cl", name: "Chlorine", en: 3.16, ionCharge: "-" },
  { sym: "K", name: "Potassium", en: 0.82, ionCharge: "+" },
  { sym: "Br", name: "Bromine", en: 2.96, ionCharge: "-" },
];

const CURATED_PAIRS: Array<[string, string]> = [
  ["Na", "Cl"],
  ["H", "O"],
  ["C", "H"],
  ["O", "O"],
  ["H", "F"],
  ["Mg", "O"],
];

function buildSkewedCloudPath(xA: number, xB: number, cy: number, rA: number, rB: number): string {
  const midX = (xA + xB) / 2;
  const waist = Math.min(rA, rB) * 0.72;
  return [
    `M ${xA - rA},${cy}`,
    `C ${xA - rA},${cy - rA * 1.05} ${xA + rA * 0.45},${cy - rA * 1.02} ${midX},${cy - waist}`,
    `C ${xB - rB * 0.45},${cy - rB * 1.02} ${xB + rB},${cy - rB * 1.05} ${xB + rB},${cy}`,
    `C ${xB + rB},${cy + rB * 1.05} ${xB - rB * 0.45},${cy + rB * 1.02} ${midX},${cy + waist}`,
    `C ${xA + rA * 0.45},${cy + rA * 1.02} ${xA - rA},${cy + rA * 1.05} ${xA - rA},${cy} Z`,
  ].join(" ");
}

export function BondPolarityWidget({ config }: WidgetProps) {
  const defaultPair = Array.isArray(config?.defaultPair) ? config.defaultPair : null;
  const initA =
    typeof defaultPair?.[0] === "string" && BOND_ATOMS.some((a) => a.sym === defaultPair[0])
      ? defaultPair[0]
      : "H";
  const initB =
    typeof defaultPair?.[1] === "string" && BOND_ATOMS.some((a) => a.sym === defaultPair[1])
      ? defaultPair[1]
      : "O";

  const [symA, setSymA] = useState(initA);
  const [symB, setSymB] = useState(initB);

  const atomA = BOND_ATOMS.find((a) => a.sym === symA) ?? BOND_ATOMS[0];
  const atomB = BOND_ATOMS.find((a) => a.sym === symB) ?? BOND_ATOMS[4];

  const diff = Math.abs(atomA.en - atomB.en);
  const bIsHigher = atomB.en > atomA.en;
  const aIsHigher = atomA.en > atomB.en;
  const bondKind: "nonpolar" | "polar" | "ionic" =
    diff > 1.7 ? "ionic" : diff >= 0.4 ? "polar" : "nonpolar";

  const xA = 205;
  const xB = 435;
  const cy = 112;

  // Cloud skew smoothly maps diff in [0, 1.7]
  const skew = clamp(diff / 1.7, 0, 1);
  const dir = bIsHigher ? 1 : aIsHigher ? -1 : 0;
  const rA = 46 - dir * skew * 14;
  const rB = 46 + dir * skew * 14;
  const cloudPath = useMemo(() => buildSkewedCloudPath(xA, xB, cy, rA, rB), [rA, rB]);
  const sharedPairX = (xA + xB) / 2 + dir * skew * 54;

  // Ionic formal charges (sign matches electronegativity winner)
  const cationAtom = bIsHigher ? atomA : atomB;
  const anionAtom = bIsHigher ? atomB : atomA;
  const cationSign = cationAtom.ionCharge.endsWith("+") ? cationAtom.ionCharge : "+";
  const anionSign = anionAtom.ionCharge.endsWith("-") ? anionAtom.ionCharge : "-";

  const gaugePct = clamp((diff / 3.3) * 100, 0, 100);
  const polarTickPct = (0.4 / 3.3) * 100;
  const ionicTickPct = (1.7 / 3.3) * 100;

  return (
    <div className="cw-body">
      <div className="cw-row" role="group" aria-label="Curated bond pairs">
        {CURATED_PAIRS.map(([a, b]) => (
          <button
            key={`${a}-${b}`}
            type="button"
            className="cw-btn"
            aria-pressed={symA === a && symB === b}
            onClick={() => {
              setSymA(a);
              setSymB(b);
            }}
          >
            <CourseMath tex={`\\mathrm{${a}\\text{-}${b}}`} />
          </button>
        ))}
      </div>

      <div className="cw-bond-pickers">
        <div>
          <div className="cw-control-head">
            <span className="cw-control-label">Atom A</span>
            <span className="cw-control-val">
              {atomA.name} (EN {atomA.en.toFixed(2)})
            </span>
          </div>
          <div className="cw-atom-picker-grid" role="group" aria-label="Select Atom A">
            {BOND_ATOMS.map((a) => (
              <button
                key={`a-${a.sym}`}
                type="button"
                className="cw-atom-pick-btn"
                aria-pressed={symA === a.sym}
                onClick={() => setSymA(a.sym)}
              >
                {a.sym}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="cw-control-head">
            <span className="cw-control-label">Atom B</span>
            <span className="cw-control-val">
              {atomB.name} (EN {atomB.en.toFixed(2)})
            </span>
          </div>
          <div className="cw-atom-picker-grid" role="group" aria-label="Select Atom B">
            {BOND_ATOMS.map((a) => (
              <button
                key={`b-${a.sym}`}
                type="button"
                className="cw-atom-pick-btn"
                aria-pressed={symB === a.sym}
                onClick={() => setSymB(a.sym)}
              >
                {a.sym}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 212" className="cw-svg" role="img" aria-label={`Bond electron cloud between ${atomA.name} and ${atomB.name}`}>
          {/* Top dipole arrow (Polar Covalent) or Electron transfer arc (Ionic) */}
          {bondKind === "polar" && dir !== 0 && (
            <g>
              {dir > 0 ? (
                <>
                  <line x1={235} y1={34} x2={398} y2={34} stroke="var(--cw-contrast)" strokeWidth={2} />
                  <line x1={250} y1={27} x2={250} y2={41} stroke="var(--cw-contrast)" strokeWidth={2} />
                  <polygon points="405,34 394,28.5 394,39.5" fill="var(--cw-contrast)" />
                </>
              ) : (
                <>
                  <line x1={242} y1={34} x2={405} y2={34} stroke="var(--cw-contrast)" strokeWidth={2} />
                  <line x1={390} y1={27} x2={390} y2={41} stroke="var(--cw-contrast)" strokeWidth={2} />
                  <polygon points="235,34 246,28.5 246,39.5" fill="var(--cw-contrast)" />
                </>
              )}
              <text x={320} y={20} textAnchor="middle" className="cw-svg-tag" fill="var(--cw-contrast)">
                Bond dipole (electron cloud pulled toward {bIsHigher ? atomB.sym : atomA.sym})
              </text>
            </g>
          )}

          {bondKind === "ionic" && (
            <g>
              <path
                d={bIsHigher ? "M 220,70 Q 320,16 410,60" : "M 420,70 Q 320,16 230,60"}
                fill="none"
                stroke="var(--cw-contrast)"
                strokeWidth={1.8}
                strokeDasharray="4 3"
              />
              {bIsHigher ? (
                <polygon points="416,64 405,63 411,54" fill="var(--cw-contrast)" />
              ) : (
                <polygon points="224,64 235,63 229,54" fill="var(--cw-contrast)" />
              )}
              <text x={320} y={22} textAnchor="middle" className="cw-svg-tag" fill="var(--cw-contrast)">
                Complete electron transfer → electrostatic attraction
              </text>
            </g>
          )}

          {bondKind === "nonpolar" && (
            <text x={320} y={28} textAnchor="middle" className="cw-svg-tag">
              Symmetric electron sharing (negligible dipole)
            </text>
          )}

          {/* Electron cloud(s) */}
          {bondKind === "ionic" ? (
            <g>
              {/* Separate cation & anion clouds */}
              <circle
                cx={xA}
                cy={cy}
                r={bIsHigher ? 34 : 58}
                fill={bIsHigher ? "var(--cw-contrast-soft)" : "var(--cw-accent-fill)"}
                stroke={bIsHigher ? "var(--cw-contrast)" : "var(--cw-accent)"}
                strokeWidth={1.6}
              />
              <circle
                cx={xB}
                cy={cy}
                r={bIsHigher ? 58 : 34}
                fill={bIsHigher ? "var(--cw-accent-fill)" : "var(--cw-contrast-soft)"}
                stroke={bIsHigher ? "var(--cw-accent)" : "var(--cw-contrast)"}
                strokeWidth={1.6}
              />
              {/* Transferred electron pair on anion shell */}
              <circle cx={bIsHigher ? xB - 42 : xA + 42} cy={cy - 8} r={4} fill="var(--cw-accent)" />
              <circle cx={bIsHigher ? xB - 42 : xA + 42} cy={cy + 8} r={4} fill="var(--cw-accent)" />
            </g>
          ) : (
            <g>
              <path
                d={cloudPath}
                fill="var(--cw-accent-fill)"
                stroke="var(--cw-accent)"
                strokeWidth={1.6}
              />
              {/* Bond axis */}
              <line
                x1={xA + 22}
                y1={cy}
                x2={xB - 22}
                y2={cy}
                stroke="var(--cw-axis)"
                strokeWidth={1.2}
                strokeDasharray="3 3"
              />
              {/* Shared bonding electron pair */}
              <circle cx={sharedPairX} cy={cy - 8} r={4.2} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.2} />
              <circle cx={sharedPairX} cy={cy + 8} r={4.2} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.2} />
            </g>
          )}

          {/* Atom nuclei */}
          <circle cx={xA} cy={cy} r={21} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.8} />
          <text x={xA} y={cy + 5.5} textAnchor="middle" className="cw-svg-label" style={{ fontSize: 16, fontWeight: 600 }}>
            {atomA.sym}
          </text>

          <circle cx={xB} cy={cy} r={21} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.8} />
          <text x={xB} y={cy + 5.5} textAnchor="middle" className="cw-svg-label" style={{ fontSize: 16, fontWeight: 600 }}>
            {atomB.sym}
          </text>

          {/* Bottom partial / formal charge labels (well below clouds, zero overlap) */}
          <text
            x={xA}
            y={192}
            textAnchor="middle"
            className="cw-svg-label"
            fill={bondKind === "nonpolar" ? "var(--muted-foreground)" : bIsHigher ? "var(--cw-contrast)" : "var(--cw-accent)"}
          >
            {bondKind === "nonpolar"
              ? `EN = ${atomA.en.toFixed(2)}`
              : bondKind === "polar"
                ? `${bIsHigher ? "δ+" : "δ−"}  (EN ${atomA.en.toFixed(2)})`
                : `${bIsHigher ? cationSign : anionSign} ion  (EN ${atomA.en.toFixed(2)})`}
          </text>
          <text
            x={xB}
            y={192}
            textAnchor="middle"
            className="cw-svg-label"
            fill={bondKind === "nonpolar" ? "var(--muted-foreground)" : bIsHigher ? "var(--cw-accent)" : "var(--cw-contrast)"}
          >
            {bondKind === "nonpolar"
              ? `EN = ${atomB.en.toFixed(2)}`
              : bondKind === "polar"
                ? `${bIsHigher ? "δ−" : "δ+"}  (EN ${atomB.en.toFixed(2)})`
                : `${bIsHigher ? anionSign : cationSign} ion  (EN ${atomB.en.toFixed(2)})`}
          </text>
        </svg>
      </div>

      {/* Square ΔEN gauge (0.0 -> 3.3) */}
      <div className="cw-control">
        <div className="cw-control-head">
          <span className="cw-control-label">
            Electronegativity difference gauge (<CourseMath tex="0.0 \to 3.3" />)
          </span>
          <span className="cw-control-val">
            <CourseMath tex={`\\Delta\\mathrm{EN} = ${diff.toFixed(2)}`} />
          </span>
        </div>

        <div style={{ position: "relative", paddingTop: 10, paddingBottom: 20 }}>
          <div
            style={{
              height: 8,
              width: "100%",
              borderRadius: 0,
              display: "flex",
              overflow: "hidden",
              border: "1px solid var(--cw-hairline)",
            }}
          >
            <div style={{ width: `${polarTickPct}%`, background: "color-mix(in oklab, var(--foreground) 12%, transparent)" }} />
            <div style={{ width: `${ionicTickPct - polarTickPct}%`, background: "var(--cw-accent-fill)" }} />
            <div style={{ flex: 1, background: "var(--cw-contrast-soft)" }} />
          </div>

          {/* Threshold markers at 0.4 and 1.7 */}
          <div
            style={{
              position: "absolute",
              left: `${polarTickPct}%`,
              top: 7,
              height: 14,
              width: 1,
              background: "var(--foreground)",
              opacity: 0.45,
            }}
          />
          <div
            style={{
              position: "absolute",
              left: `${ionicTickPct}%`,
              top: 7,
              height: 14,
              width: 1,
              background: "var(--foreground)",
              opacity: 0.45,
            }}
          />

          {/* Live needle */}
          <div
            style={{
              position: "absolute",
              left: `${gaugePct}%`,
              top: 4,
              transform: "translateX(-50%)",
              width: 4,
              height: 20,
              background: "var(--foreground)",
            }}
          />

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 11,
              color: "var(--muted-foreground)",
              marginTop: 6,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            <span>0.0 Nonpolar</span>
            <span>0.4 Polar Covalent</span>
            <span>1.7 Ionic</span>
            <span>3.3</span>
          </div>
        </div>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Calculation</span>
          <span className="cw-metric-v">
            <CourseMath tex={`\\Delta\\mathrm{EN} = |${atomA.en.toFixed(2)} - ${atomB.en.toFixed(2)}| = ${diff.toFixed(2)}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Classification</span>
          <span className={`cw-metric-v ${bondKind === "ionic" ? "cw-contrast" : bondKind === "polar" ? "cw-accent" : "cw-positive"}`}>
            {bondKind === "ionic" ? "Ionic Bond" : bondKind === "polar" ? "Polar Covalent Bond" : "Nonpolar Covalent Bond"}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Charge distribution</span>
          <span className="cw-metric-v">
            {bondKind === "nonpolar" ? (
              "Symmetric (0)"
            ) : bondKind === "polar" ? (
              <CourseMath
                tex={
                  bIsHigher
                    ? `\\mathrm{${atomA.sym}}^{\\delta+} \\!\\to\\! \\mathrm{${atomB.sym}}^{\\delta-}`
                    : `\\mathrm{${atomB.sym}}^{\\delta+} \\!\\to\\! \\mathrm{${atomA.sym}}^{\\delta-}`
                }
              />
            ) : (
              <CourseMath tex={`\\mathrm{${cationAtom.sym}}^{${cationSign}}\\mathrm{${anionAtom.sym}}^{${anionSign}}`} />
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
