import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

interface SimpleElement {
  z: number;
  sym: string;
  name: string;
  defaultN: number;
}

const ELEMENTS_18: SimpleElement[] = [
  { z: 1, sym: "H", name: "Hydrogen", defaultN: 0 },
  { z: 2, sym: "He", name: "Helium", defaultN: 2 },
  { z: 3, sym: "Li", name: "Lithium", defaultN: 4 },
  { z: 4, sym: "Be", name: "Beryllium", defaultN: 5 },
  { z: 5, sym: "B", name: "Boron", defaultN: 6 },
  { z: 6, sym: "C", name: "Carbon", defaultN: 6 },
  { z: 7, sym: "N", name: "Nitrogen", defaultN: 7 },
  { z: 8, sym: "O", name: "Oxygen", defaultN: 8 },
  { z: 9, sym: "F", name: "Fluorine", defaultN: 10 },
  { z: 10, sym: "Ne", name: "Neon", defaultN: 10 },
  { z: 11, sym: "Na", name: "Sodium", defaultN: 12 },
  { z: 12, sym: "Mg", name: "Magnesium", defaultN: 12 },
  { z: 13, sym: "Al", name: "Aluminum", defaultN: 14 },
  { z: 14, sym: "Si", name: "Silicon", defaultN: 14 },
  { z: 15, sym: "P", name: "Phosphorus", defaultN: 16 },
  { z: 16, sym: "S", name: "Sulfur", defaultN: 16 },
  { z: 17, sym: "Cl", name: "Chlorine", defaultN: 18 },
  { z: 18, sym: "Ar", name: "Argon", defaultN: 22 },
];

const ATOM_PRESETS: Array<{ id: string; tex: string; p: number; n: number; e: number }> = [
  { id: "c12", tex: "\\mathrm{Carbon\\text{-}12}", p: 6, n: 6, e: 6 },
  { id: "o16", tex: "\\mathrm{Oxygen\\text{-}16}", p: 8, n: 8, e: 8 },
  { id: "na+", tex: "\\mathrm{Na^+}\\;\\text{Ion}", p: 11, n: 12, e: 10 },
  { id: "cl-", tex: "\\mathrm{Cl^-}\\;\\text{Ion}", p: 17, n: 18, e: 18 },
  { id: "ne", tex: "\\mathrm{Neon}", p: 10, n: 10, e: 10 },
];

const SHELL_CAPACITIES = [2, 8, 8];
const SHELL_RADII = [56, 92, 128];

function fillShells(electrons: number): number[] {
  const shells: number[] = [];
  let rem = electrons;
  for (const cap of SHELL_CAPACITIES) {
    if (rem <= 0) break;
    const take = Math.min(rem, cap);
    shells.push(take);
    rem -= take;
  }
  return shells;
}

function formatChargePlain(charge: number): string {
  if (charge === 0) return "0";
  const abs = Math.abs(charge);
  const sign = charge > 0 ? "+" : "−";
  return abs === 1 ? sign : `${abs}${sign}`;
}

function formatChargeTex(charge: number): string {
  if (charge === 0) return "";
  const abs = Math.abs(charge);
  const sign = charge > 0 ? "+" : "-";
  return abs === 1 ? sign : `${abs}${sign}`;
}

function octetStabilityNote(z: number, electrons: number, shells: number[]): { stable: boolean; text: string } {
  if (electrons === 0) {
    return { stable: false, text: "Bare nucleus with no electrons — highly reactive cation." };
  }
  const outer = shells[shells.length - 1] ?? 0;
  const shellIdx = shells.length;
  if (shellIdx === 1 && outer === 2) {
    return {
      stable: true,
      text: z === 2 ? "Full 1st shell (duet) — noble-gas stability." : "Full 1st shell (He-like duet configuration).",
    };
  }
  if (shellIdx >= 2 && outer === 8) {
    return {
      stable: true,
      text: "Complete valence octet (8 electrons) — noble-gas electronic stability.",
    };
  }
  if (shellIdx === 1 && outer === 1) {
    return {
      stable: false,
      text: "1 valence electron in shell 1 — needs 1 more electron to complete a duet.",
    };
  }
  if (outer <= 3) {
    return {
      stable: false,
      text: `${outer} valence ${outer === 1 ? "electron" : "electrons"} — tends to lose ${outer} to expose an inner octet.`,
    };
  }
  if (outer === 4) {
    return {
      stable: false,
      text: "4 valence electrons — half-filled octet; forms up to 4 covalent bonds.",
    };
  }
  const needed = 8 - outer;
  return {
    stable: false,
    text: `${outer} valence electrons — needs ${needed} more to complete its octet.`,
  };
}

export function AtomBuilderWidget({ config }: WidgetProps) {
  const initP = typeof config?.defaultProtons === "number" ? clamp(Math.round(config.defaultProtons), 1, 18) : 6;
  const initN = typeof config?.defaultNeutrons === "number" ? clamp(Math.round(config.defaultNeutrons), 0, 22) : 6;
  const initE = typeof config?.defaultElectrons === "number" ? clamp(Math.round(config.defaultElectrons), 0, 18) : 6;

  const [protons, setProtons] = useState(initP);
  const [neutrons, setNeutrons] = useState(initN);
  const [electrons, setElectrons] = useState(initE);

  const el = ELEMENTS_18[protons - 1] ?? ELEMENTS_18[5];
  const massNumber = protons + neutrons;
  const charge = protons - electrons;
  const shells = useMemo(() => fillShells(electrons), [electrons]);
  const valenceCount = shells.length > 0 ? shells[shells.length - 1] : 0;
  const stability = useMemo(() => octetStabilityNote(protons, electrons, shells), [protons, electrons, shells]);

  const ionLabel =
    charge === 0
      ? "Neutral Atom"
      : charge > 0
        ? `Cation (${formatChargePlain(charge)})`
        : `Anion (${formatChargePlain(charge)})`;

  // Deterministic interleaved phyllotaxis nucleus positions
  const nucleons = useMemo(() => {
    const total = protons + neutrons;
    const items: Array<{ kind: "p" | "n"; x: number; y: number }> = [];
    const golden = 2.399963229728653;
    const maxR = Math.min(24, 4.4 * Math.sqrt(total));
    let pLeft = protons;
    let nLeft = neutrons;

    for (let i = 0; i < total; i++) {
      let kind: "p" | "n";
      if (pLeft > 0 && nLeft > 0) {
        kind = i % 2 === 0 ? "p" : "n";
      } else {
        kind = pLeft > 0 ? "p" : "n";
      }
      if (kind === "p") pLeft--;
      else nLeft--;

      const r = total <= 1 ? 0 : maxR * Math.sqrt((i + 0.5) / total);
      const theta = i * golden;
      items.push({
        kind,
        x: 150 + r * Math.cos(theta),
        y: 150 + r * Math.sin(theta),
      });
    }
    return items;
  }, [protons, neutrons]);

  const chargeSup = formatChargeTex(charge);
  const isotopeTex = chargeSup
    ? `^{${massNumber}}_{${protons}}\\mathrm{${el.sym}}^{${chargeSup}}`
    : `^{${massNumber}}_{${protons}}\\mathrm{${el.sym}}`;

  return (
    <div className="cw-body">
      <div className="cw-row" role="group" aria-label="Atom presets">
        {ATOM_PRESETS.map((pr) => {
          const active = protons === pr.p && neutrons === pr.n && electrons === pr.e;
          return (
            <button
              key={pr.id}
              type="button"
              className="cw-btn"
              aria-pressed={active}
              onClick={() => {
                setProtons(pr.p);
                setNeutrons(pr.n);
                setElectrons(pr.e);
              }}
            >
              <CourseMath tex={pr.tex} />
            </button>
          );
        })}
      </div>

      <div className="cw-atom-layout">
        <div className="cw-stage" style={{ borderRadius: 10 }}>
          <svg viewBox="0 0 300 300" className="cw-svg" role="img" aria-label={`Bohr model of ${el.name}`}>
            {/* Concentric shells */}
            {SHELL_RADII.map((r, idx) => {
              const count = shells[idx] ?? 0;
              const isValenceShell = idx === shells.length - 1 && count > 0;
              return (
                <g key={`shell-${idx}`}>
                  <circle
                    cx={150}
                    cy={150}
                    r={r}
                    fill="none"
                    stroke={isValenceShell ? "var(--cw-accent)" : "var(--cw-axis)"}
                    strokeWidth={isValenceShell ? 1.35 : 1}
                    strokeDasharray={count === 0 ? "3 4" : undefined}
                    opacity={count === 0 ? 0.25 : isValenceShell ? 0.72 : 0.4}
                  />
                  {Array.from({ length: count }, (_, ei) => {
                    const angle = -Math.PI / 2 + (2 * Math.PI * ei) / count;
                    const ex = 150 + r * Math.cos(angle);
                    const ey = 150 + r * Math.sin(angle);
                    return (
                      <g key={`e-${idx}-${ei}`}>
                        {isValenceShell && (
                          <circle
                            cx={ex}
                            cy={ey}
                            r={9.5}
                            fill="var(--cw-accent-soft)"
                            stroke="var(--cw-accent)"
                            strokeWidth={1}
                            opacity={0.7}
                          />
                        )}
                        <circle
                          cx={ex}
                          cy={ey}
                          r={isValenceShell ? 5 : 4}
                          fill={isValenceShell ? "var(--cw-accent)" : "var(--foreground)"}
                          stroke="var(--card)"
                          strokeWidth={1.3}
                        />
                      </g>
                    );
                  })}
                </g>
              );
            })}

            {/* Nucleus cluster */}
            {nucleons.map((nuc, i) => (
              <circle
                key={`nuc-${i}`}
                cx={nuc.x}
                cy={nuc.y}
                r={4.7}
                fill={nuc.kind === "p" ? "var(--cw-contrast)" : "var(--muted-foreground)"}
                stroke="var(--card)"
                strokeWidth={0.9}
              />
            ))}

            {/* Quiet legend along bottom edge (outside shells: r=128 -> bottom 278) */}
            <text x={150} y={293} textAnchor="middle" className="cw-svg-tag">
              n = 1 (2) · n = 2 (8) · n = 3 (8)
            </text>
          </svg>
        </div>

        <div className="cw-atom-side">
          <div className="cw-element-strip">
            <div className="cw-element-tile" aria-label={`${el.name}, atomic number ${protons}, mass number ${massNumber}`}>
              <div className="cw-element-tile-top">
                <span>{massNumber}</span>
                <span className={charge === 0 ? "" : charge > 0 ? "cw-contrast" : "cw-accent"}>
                  {charge === 0 ? "" : formatChargePlain(charge)}
                </span>
              </div>
              <div className="cw-element-symbol">{el.sym}</div>
              <div className="cw-element-tile-bot">
                <span>{protons}</span>
                <span>{el.name.slice(0, 7)}</span>
              </div>
            </div>

            <div className="cw-metric" style={{ flex: 1 }}>
              <span className="cw-metric-v" style={{ fontSize: 16 }}>
                {el.name}-{massNumber}{" "}
                <span style={{ fontWeight: 400, marginLeft: 4 }}>
                  <CourseMath tex={isotopeTex} />
                </span>
              </span>
              <span className={`cw-metric-k ${charge === 0 ? "cw-positive" : charge > 0 ? "cw-contrast" : "cw-accent"}`}>
                {ionLabel}
              </span>
              <span className="cw-metric-k">
                Shells: <strong style={{ color: "var(--foreground)" }}>{shells.length > 0 ? shells.join(", ") : "0"}</strong> · Valence:{" "}
                <strong className="cw-accent">{valenceCount}</strong>
              </span>
            </div>
          </div>

          <div className="cw-stepper-list">
            <div className="cw-stepper">
              <span className="cw-stepper-label">
                <span className="cw-swatch" style={{ background: "var(--cw-contrast)" }} />
                Protons (<CourseMath tex="p^+" />)
              </span>
              <div className="cw-stepper-controls">
                <button
                  type="button"
                  className="cw-btn cw-btn-compact"
                  disabled={protons <= 1}
                  aria-label="Decrease protons"
                  onClick={() => setProtons((v) => clamp(v - 1, 1, 18))}
                >
                  −
                </button>
                <span className="cw-stepper-count">{protons}</span>
                <button
                  type="button"
                  className="cw-btn cw-btn-compact"
                  disabled={protons >= 18}
                  aria-label="Increase protons"
                  onClick={() => setProtons((v) => clamp(v + 1, 1, 18))}
                >
                  +
                </button>
              </div>
            </div>

            <div className="cw-stepper">
              <span className="cw-stepper-label">
                <span className="cw-swatch" style={{ background: "var(--muted-foreground)" }} />
                Neutrons (<CourseMath tex="n^0" />)
              </span>
              <div className="cw-stepper-controls">
                <button
                  type="button"
                  className="cw-btn cw-btn-compact"
                  disabled={neutrons <= 0}
                  aria-label="Decrease neutrons"
                  onClick={() => setNeutrons((v) => clamp(v - 1, 0, 22))}
                >
                  −
                </button>
                <span className="cw-stepper-count">{neutrons}</span>
                <button
                  type="button"
                  className="cw-btn cw-btn-compact"
                  disabled={neutrons >= 22}
                  aria-label="Increase neutrons"
                  onClick={() => setNeutrons((v) => clamp(v + 1, 0, 22))}
                >
                  +
                </button>
              </div>
            </div>

            <div className="cw-stepper">
              <span className="cw-stepper-label">
                <span className="cw-swatch" style={{ background: "var(--cw-accent)" }} />
                Electrons (<CourseMath tex="e^-" />)
              </span>
              <div className="cw-stepper-controls">
                <button
                  type="button"
                  className="cw-btn cw-btn-compact"
                  disabled={electrons <= 0}
                  aria-label="Decrease electrons"
                  onClick={() => setElectrons((v) => clamp(v - 1, 0, 18))}
                >
                  −
                </button>
                <span className="cw-stepper-count">{electrons}</span>
                <button
                  type="button"
                  className="cw-btn cw-btn-compact"
                  disabled={electrons >= 18}
                  aria-label="Increase electrons"
                  onClick={() => setElectrons((v) => clamp(v + 1, 0, 18))}
                >
                  +
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <p className={`cw-note ${stability.stable ? "cw-positive" : ""}`}>
        {stability.text}
      </p>
    </div>
  );
}
