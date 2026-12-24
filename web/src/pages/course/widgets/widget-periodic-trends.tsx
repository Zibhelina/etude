import { useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

type TrendMetric = "electronegativity" | "radius" | "ionization";

interface PeriodicElement {
  z: number;
  sym: string;
  name: string;
  period: number;
  group: number;
  en: number | null; // Pauling scale
  radius: number; // pm (Clementi-Raimondi calculated atomic radius)
  ie: number; // kJ/mol (1st ionization energy, NIST)
  shells: string;
}

const ELEMENTS_36: PeriodicElement[] = [
  { z: 1, sym: "H", name: "Hydrogen", period: 1, group: 1, en: 2.2, radius: 53, ie: 1312, shells: "1" },
  { z: 2, sym: "He", name: "Helium", period: 1, group: 18, en: null, radius: 31, ie: 2372, shells: "2" },
  { z: 3, sym: "Li", name: "Lithium", period: 2, group: 1, en: 0.98, radius: 167, ie: 520, shells: "2, 1" },
  { z: 4, sym: "Be", name: "Beryllium", period: 2, group: 2, en: 1.57, radius: 112, ie: 900, shells: "2, 2" },
  { z: 5, sym: "B", name: "Boron", period: 2, group: 13, en: 2.04, radius: 87, ie: 801, shells: "2, 3" },
  { z: 6, sym: "C", name: "Carbon", period: 2, group: 14, en: 2.55, radius: 67, ie: 1086, shells: "2, 4" },
  { z: 7, sym: "N", name: "Nitrogen", period: 2, group: 15, en: 3.04, radius: 56, ie: 1402, shells: "2, 5" },
  { z: 8, sym: "O", name: "Oxygen", period: 2, group: 16, en: 3.44, radius: 48, ie: 1314, shells: "2, 6" },
  { z: 9, sym: "F", name: "Fluorine", period: 2, group: 17, en: 3.98, radius: 42, ie: 1681, shells: "2, 7" },
  { z: 10, sym: "Ne", name: "Neon", period: 2, group: 18, en: null, radius: 38, ie: 2081, shells: "2, 8" },
  { z: 11, sym: "Na", name: "Sodium", period: 3, group: 1, en: 0.93, radius: 190, ie: 496, shells: "2, 8, 1" },
  { z: 12, sym: "Mg", name: "Magnesium", period: 3, group: 2, en: 1.31, radius: 145, ie: 738, shells: "2, 8, 2" },
  { z: 13, sym: "Al", name: "Aluminum", period: 3, group: 13, en: 1.61, radius: 118, ie: 578, shells: "2, 8, 3" },
  { z: 14, sym: "Si", name: "Silicon", period: 3, group: 14, en: 1.9, radius: 111, ie: 787, shells: "2, 8, 4" },
  { z: 15, sym: "P", name: "Phosphorus", period: 3, group: 15, en: 2.19, radius: 98, ie: 1012, shells: "2, 8, 5" },
  { z: 16, sym: "S", name: "Sulfur", period: 3, group: 16, en: 2.58, radius: 88, ie: 1000, shells: "2, 8, 6" },
  { z: 17, sym: "Cl", name: "Chlorine", period: 3, group: 17, en: 3.16, radius: 79, ie: 1251, shells: "2, 8, 7" },
  { z: 18, sym: "Ar", name: "Argon", period: 3, group: 18, en: null, radius: 71, ie: 1521, shells: "2, 8, 8" },
  { z: 19, sym: "K", name: "Potassium", period: 4, group: 1, en: 0.82, radius: 243, ie: 419, shells: "2, 8, 8, 1" },
  { z: 20, sym: "Ca", name: "Calcium", period: 4, group: 2, en: 1.0, radius: 194, ie: 590, shells: "2, 8, 8, 2" },
  { z: 21, sym: "Sc", name: "Scandium", period: 4, group: 3, en: 1.36, radius: 184, ie: 633, shells: "2, 8, 9, 2" },
  { z: 22, sym: "Ti", name: "Titanium", period: 4, group: 4, en: 1.54, radius: 176, ie: 659, shells: "2, 8, 10, 2" },
  { z: 23, sym: "V", name: "Vanadium", period: 4, group: 5, en: 1.63, radius: 171, ie: 651, shells: "2, 8, 11, 2" },
  { z: 24, sym: "Cr", name: "Chromium", period: 4, group: 6, en: 1.66, radius: 166, ie: 653, shells: "2, 8, 13, 1" },
  { z: 25, sym: "Mn", name: "Manganese", period: 4, group: 7, en: 1.55, radius: 161, ie: 717, shells: "2, 8, 13, 2" },
  { z: 26, sym: "Fe", name: "Iron", period: 4, group: 8, en: 1.83, radius: 156, ie: 762, shells: "2, 8, 14, 2" },
  { z: 27, sym: "Co", name: "Cobalt", period: 4, group: 9, en: 1.88, radius: 152, ie: 760, shells: "2, 8, 15, 2" },
  { z: 28, sym: "Ni", name: "Nickel", period: 4, group: 10, en: 1.91, radius: 149, ie: 737, shells: "2, 8, 16, 2" },
  { z: 29, sym: "Cu", name: "Copper", period: 4, group: 11, en: 1.9, radius: 145, ie: 745, shells: "2, 8, 18, 1" },
  { z: 30, sym: "Zn", name: "Zinc", period: 4, group: 12, en: 1.65, radius: 142, ie: 906, shells: "2, 8, 18, 2" },
  { z: 31, sym: "Ga", name: "Gallium", period: 4, group: 13, en: 1.81, radius: 136, ie: 579, shells: "2, 8, 18, 3" },
  { z: 32, sym: "Ge", name: "Germanium", period: 4, group: 14, en: 2.01, radius: 125, ie: 762, shells: "2, 8, 18, 4" },
  { z: 33, sym: "As", name: "Arsenic", period: 4, group: 15, en: 2.18, radius: 114, ie: 947, shells: "2, 8, 18, 5" },
  { z: 34, sym: "Se", name: "Selenium", period: 4, group: 16, en: 2.55, radius: 103, ie: 941, shells: "2, 8, 18, 6" },
  { z: 35, sym: "Br", name: "Bromine", period: 4, group: 17, en: 2.96, radius: 94, ie: 1140, shells: "2, 8, 18, 7" },
  { z: 36, sym: "Kr", name: "Krypton", period: 4, group: 18, en: 3.0, radius: 88, ie: 1351, shells: "2, 8, 18, 8" },
];

const METRIC_META: Record<
  TrendMetric,
  {
    label: string;
    unit: string;
    min: number;
    max: number;
    trendSummary: string;
    getVal: (el: PeriodicElement) => number | null;
    fmt: (v: number) => string;
  }
> = {
  electronegativity: {
    label: "Electronegativity (Pauling)",
    unit: "Pauling",
    min: 0.82,
    max: 3.98,
    trendSummary: "Increases left → right (higher effective nuclear charge) · decreases top → bottom (more shells).",
    getVal: (el) => el.en,
    fmt: (v) => v.toFixed(2),
  },
  radius: {
    label: "Atomic Radius (pm)",
    unit: "pm",
    min: 31,
    max: 243,
    trendSummary: "Shrinks left → right (stronger nuclear pull) · grows top → bottom (new shells).",
    getVal: (el) => el.radius,
    fmt: (v) => `${v}`,
  },
  ionization: {
    label: "1st Ionization Energy (kJ/mol)",
    unit: "kJ/mol",
    min: 419,
    max: 2372,
    trendSummary: "Increases left → right (tighter valence hold) · decreases top → bottom (more shielding).",
    getVal: (el) => el.ie,
    fmt: (v) => `${v}`,
  },
};

export function PeriodicTrendsWidget({ config }: WidgetProps) {
  const initMetric: TrendMetric =
    config?.defaultMetric === "radius" ||
    config?.defaultMetric === "ionization" ||
    config?.defaultMetric === "electronegativity"
      ? config.defaultMetric
      : "electronegativity";

  const [metric, setMetric] = useState<TrendMetric>(initMetric);
  const [selectedZ, setSelectedZ] = useState<number>(9); // Fluorine default

  const meta = METRIC_META[metric];
  const selected = ELEMENTS_36.find((e) => e.z === selectedZ) ?? ELEMENTS_36[8];
  const selVal = meta.getVal(selected);

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Periodic property selector">
        {(["electronegativity", "radius", "ionization"] as TrendMetric[]).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            className="cw-tab"
            aria-selected={metric === m}
            onClick={() => setMetric(m)}
          >
            {METRIC_META[m].label}
          </button>
        ))}
      </div>

      <div className="cw-ptable-legend">
        <span>{meta.trendSummary}</span>
        <span className="cw-legend-scale">
          <span>{meta.fmt(meta.min)}</span>
          <span
            className="cw-legend-bar"
            style={{
              background:
                "linear-gradient(90deg, color-mix(in oklab, var(--cw-accent) 4%, var(--background)), color-mix(in oklab, var(--cw-accent) 48%, var(--background)))",
            }}
          />
          <span>
            {meta.fmt(meta.max)} {meta.unit}
          </span>
        </span>
      </div>

      <div className="cw-ptable-scroll">
        <div className="cw-ptable-grid" role="grid" aria-label="Periodic table periods 1 to 4">
          {ELEMENTS_36.map((el) => {
            const val = meta.getVal(el);
            const norm = val === null ? null : clamp((val - meta.min) / (meta.max - meta.min), 0, 1);
            const mixPct = norm === null ? 0 : Math.round(5 + norm * 43);
            const bg =
              norm === null
                ? "var(--cw-stage-bg)"
                : `color-mix(in oklab, var(--cw-accent) ${mixPct}%, var(--background))`;
            return (
              <button
                key={el.z}
                type="button"
                className="cw-ptable-cell"
                style={{
                  gridColumn: el.group,
                  gridRow: el.period,
                  background: bg,
                }}
                aria-pressed={el.z === selected.z}
                aria-label={`${el.name}, atomic number ${el.z}, ${meta.label}: ${val === null ? "not applicable" : `${meta.fmt(val)} ${meta.unit}`}`}
                onClick={() => setSelectedZ(el.z)}
              >
                <span className="cw-ptable-z">{el.z}</span>
                <span className="cw-ptable-sym">{el.sym}</span>
                <span className="cw-ptable-val">{val === null ? "—" : meta.fmt(val)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="cw-readout" style={{ borderTop: "1px solid var(--cw-hairline)", paddingTop: 12 }}>
        <div className="cw-metric">
          <span className="cw-metric-k">Selected element</span>
          <span className="cw-metric-v">
            {selected.name} ({selected.sym}) · <CourseMath tex={`Z = ${selected.z}`} />
          </span>
          <span className="cw-metric-k">
            Period {selected.period}, Group {selected.group}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">{meta.label}</span>
          <span className="cw-metric-v cw-accent">
            {selVal === null ? "N/A (closed noble shell)" : `${meta.fmt(selVal)} ${meta.unit}`}
          </span>
          <span className="cw-metric-k">Shells: {selected.shells}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Trend insight</span>
          <span className="cw-metric-k" style={{ color: "var(--foreground)" }}>
            {metric === "electronegativity"
              ? selVal === null
                ? `${selected.name} already holds a complete valence shell, so it rarely attracts bonding electrons.`
                : selected.en !== null && selected.en >= 3.0
                  ? (
                      <>
                        High <CourseMath tex="Z_{\text{eff}}" /> and compact Period {selected.period} shells pull shared electrons strongly.
                      </>
                    )
                  : `Lower effective nuclear pull on its outer shell makes ${selected.name} give up electron density easily.`
              : metric === "radius"
                ? `Period ${selected.period} gives ${selected.name} ${selected.period} electron ${selected.period === 1 ? "shell" : "shells"}; Group ${selected.group} nuclear charge sets how tightly they contract.`
                : `Removing the first valence electron from ${selected.name} requires ${selected.ie} kJ/mol.`}
          </span>
        </div>
      </div>
    </div>
  );
}
