import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Info, Scale, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, gcdAll, renderFormulaNodes } from "./game-shared";

interface ChemSpecies {
  formula: string;
  atoms: Record<string, number>;
}

interface EquationPuzzle {
  title: string;
  reactants: ChemSpecies[];
  products: ChemSpecies[];
  solution: number[];
  summary: string;
}

const EQUATION_PUZZLES: EquationPuzzle[] = [
  {
    title: "Water Synthesis",
    reactants: [
      { formula: "H2", atoms: { H: 2 } },
      { formula: "O2", atoms: { O: 2 } },
    ],
    products: [{ formula: "H2O", atoms: { H: 2, O: 1 } }],
    solution: [2, 1, 2],
    summary: "$2\\text{H}_2 + \\text{O}_2 \\to 2\\text{H}_2\\text{O}$ conserves $4\\text{ H}$ and $2\\text{ O}$ atoms.",
  },
  {
    title: "Haber Ammonia Synthesis",
    reactants: [
      { formula: "N2", atoms: { N: 2 } },
      { formula: "H2", atoms: { H: 2 } },
    ],
    products: [{ formula: "NH3", atoms: { N: 1, H: 3 } }],
    solution: [1, 3, 2],
    summary: "$\\text{N}_2 + 3\\text{H}_2 \\to 2\\text{NH}_3$ conserves $2\\text{ N}$ and $6\\text{ H}$ atoms.",
  },
  {
    title: "Methane Combustion",
    reactants: [
      { formula: "CH4", atoms: { C: 1, H: 4 } },
      { formula: "O2", atoms: { O: 2 } },
    ],
    products: [
      { formula: "CO2", atoms: { C: 1, O: 2 } },
      { formula: "H2O", atoms: { H: 2, O: 1 } },
    ],
    solution: [1, 2, 1, 2],
    summary: "$\\text{CH}_4 + 2\\text{O}_2 \\to \\text{CO}_2 + 2\\text{H}_2\\text{O}$ balances $1\\text{ C}$, $4\\text{ H}$, and $4\\text{ O}$.",
  },
  {
    title: "Iron Oxidation (Rusting)",
    reactants: [
      { formula: "Fe", atoms: { Fe: 1 } },
      { formula: "O2", atoms: { O: 2 } },
    ],
    products: [{ formula: "Fe2O3", atoms: { Fe: 2, O: 3 } }],
    solution: [4, 3, 2],
    summary: "$4\\text{Fe} + 3\\text{O}_2 \\to 2\\text{Fe}_2\\text{O}_3$ clears the odd/even oxygen mismatch ($6\\text{ O}$ and $4\\text{ Fe}$).",
  },
  {
    title: "Propane Combustion",
    reactants: [
      { formula: "C3H8", atoms: { C: 3, H: 8 } },
      { formula: "O2", atoms: { O: 2 } },
    ],
    products: [
      { formula: "CO2", atoms: { C: 1, O: 2 } },
      { formula: "H2O", atoms: { H: 2, O: 1 } },
    ],
    solution: [1, 5, 3, 4],
    summary: "$\\text{C}_3\\text{H}_8 + 5\\text{O}_2 \\to 3\\text{CO}_2 + 4\\text{H}_2\\text{O}$ balances $3\\text{ C}$, $8\\text{ H}$, and $10\\text{ O}$.",
  },
  {
    title: "Aluminum + Hydrochloric Acid",
    reactants: [
      { formula: "Al", atoms: { Al: 1 } },
      { formula: "HCl", atoms: { H: 1, Cl: 1 } },
    ],
    products: [
      { formula: "AlCl3", atoms: { Al: 1, Cl: 3 } },
      { formula: "H2", atoms: { H: 2 } },
    ],
    solution: [2, 6, 2, 3],
    summary: "$2\\text{Al} + 6\\text{HCl} \\to 2\\text{AlCl}_3 + 3\\text{H}_2$ balances $2\\text{ Al}$, $6\\text{ H}$, and $6\\text{ Cl}$.",
  },
];

export function EquationBalancerGame({
  gameId,
  title,
  subtitle,
  savedBest,
  onComplete,
}: {
  gameId: string;
  title: string;
  subtitle: string;
  savedBest: number;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [coeffs, setCoeffs] = useState<number[]>(() =>
    new Array(EQUATION_PUZZLES[0].reactants.length + EQUATION_PUZZLES[0].products.length).fill(1),
  );
  const [feedback, setFeedback] = useState<null | { tone: "correct" | "wrong" | "info"; text: string }>(null);
  const [solvedRound, setSolvedRound] = useState(false);
  const [done, setDone] = useState(false);

  const puzzle = EQUATION_PUZZLES[roundIdx];
  const maxScore = EQUATION_PUZZLES.length;
  const rLen = puzzle.reactants.length;

  useEffect(() => {
    setCoeffs(new Array(puzzle.reactants.length + puzzle.products.length).fill(1));
    setFeedback(null);
    setSolvedRound(false);
  }, [roundIdx, puzzle]);

  const elementTotals = useMemo(() => {
    const elements: string[] = [];
    const seen = new Set<string>();
    for (const sp of [...puzzle.reactants, ...puzzle.products]) {
      for (const el of Object.keys(sp.atoms)) {
        if (!seen.has(el)) {
          seen.add(el);
          elements.push(el);
        }
      }
    }
    return elements.map((el) => {
      let left = 0;
      let right = 0;
      puzzle.reactants.forEach((sp, i) => {
        left += (sp.atoms[el] ?? 0) * (coeffs[i] ?? 1);
      });
      puzzle.products.forEach((sp, i) => {
        right += (sp.atoms[el] ?? 0) * (coeffs[rLen + i] ?? 1);
      });
      return { el, left, right, equal: left === right };
    });
  }, [puzzle, coeffs, rLen]);

  const maxAtomCount = Math.max(1, ...elementTotals.flatMap((t) => [t.left, t.right]));
  const allBalanced = elementTotals.every((t) => t.equal);

  const updateCoeff = (idx: number, delta: number) => {
    if (solvedRound) return;
    setCoeffs((prev) => prev.map((v, i) => (i === idx ? Math.max(1, Math.min(12, v + delta)) : v)));
    setFeedback(null);
  };

  const handleCheck = () => {
    if (solvedRound) return;
    if (!allBalanced) {
      const bad = elementTotals.filter((t) => !t.equal).map((t) => `${t.el} (${t.left} vs ${t.right})`);
      setFeedback({
        tone: "wrong",
        text: `Not balanced yet — check ${bad.join(", ")}. Adjust the coefficients until every bar turns green.`,
      });
      return;
    }

    const factor = gcdAll(coeffs);
    if (factor > 1) {
      setFeedback({
        tone: "info",
        text: `Every atom is conserved, but your coefficients share a common factor of **${factor}**. Divide each coefficient by ${factor} for the lowest whole-number ratio!`,
      });
      return;
    }

    setSolvedRound(true);
    setScore((s) => s + 1);
    setFeedback({ tone: "correct", text: `Balanced! ${puzzle.summary}` });
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else {
      setRoundIdx((i) => i + 1);
    }
  };

  const handleRestart = () => {
    setRoundIdx(0);
    setScore(0);
    setCoeffs(new Array(EQUATION_PUZZLES[0].reactants.length + EQUATION_PUZZLES[0].products.length).fill(1));
    setFeedback(null);
    setSolvedRound(false);
    setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Scale size={13} aria-hidden />
            <span>Chemistry Mini-Game · Reaction Balancer Lab</span>
          </div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && (
            <div className="cb-subtitle">
              <Markdown className="cb-md cb-md-inline">{subtitle}</Markdown>
            </div>
          )}
        </div>
        <div className="cb-game-stats">
          {!done && (
            <span className="cb-pill cb-tabular">
              Equation {roundIdx + 1} / {maxScore}
            </span>
          )}
          <span className="cb-pill cb-tabular">
            Solved {score} / {maxScore}
          </span>
          {savedBest > 0 && (
            <span className="cb-pill cb-tabular">
              Best {Math.max(savedBest, done ? score : 0)}/{maxScore}
            </span>
          )}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score}
          maxScore={maxScore}
          bestScore={savedBest}
          summary="You balanced all 6 reactions in lowest whole-number stoichiometric ratios."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-kicker" style={{ marginBottom: 8 }}>
            <span>{puzzle.title}</span>
          </div>

          {/* Interactive equation with coefficient steppers */}
          <div className="cb-eq-reaction" role="group" aria-label={`Balance ${puzzle.title}`}>
            {puzzle.reactants.map((sp, i) => (
              <Fragment key={`r-${sp.formula}-${i}`}>
                {i > 0 && <span className="cb-eq-op">+</span>}
                <div className="cb-eq-species">
                  <div className="cb-eq-formula">
                    {coeffs[i] > 1 && <span style={{ color: "var(--cb-teal)", marginRight: 2 }}>{coeffs[i]}</span>}
                    {renderFormulaNodes(sp.formula)}
                  </div>
                  <div className="cb-stepper-row">
                    <button
                      type="button"
                      className="cb-step-btn"
                      disabled={solvedRound || (coeffs[i] ?? 1) <= 1}
                      aria-label={`Decrease coefficient for ${sp.formula}`}
                      onClick={() => updateCoeff(i, -1)}
                    >
                      −
                    </button>
                    <span className="cb-eq-coeff-val">{coeffs[i] ?? 1}</span>
                    <button
                      type="button"
                      className="cb-step-btn"
                      disabled={solvedRound || (coeffs[i] ?? 1) >= 12}
                      aria-label={`Increase coefficient for ${sp.formula}`}
                      onClick={() => updateCoeff(i, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              </Fragment>
            ))}

            <span className="cb-eq-op cb-eq-arrow" aria-label="yields">
              →
            </span>

            {puzzle.products.map((sp, i) => {
              const idx = rLen + i;
              return (
                <Fragment key={`p-${sp.formula}-${i}`}>
                  {i > 0 && <span className="cb-eq-op">+</span>}
                  <div className="cb-eq-species">
                    <div className="cb-eq-formula">
                      {coeffs[idx] > 1 && (
                        <span style={{ color: "var(--cb-teal)", marginRight: 2 }}>{coeffs[idx]}</span>
                      )}
                      {renderFormulaNodes(sp.formula)}
                    </div>
                    <div className="cb-stepper-row">
                      <button
                        type="button"
                        className="cb-step-btn"
                        disabled={solvedRound || (coeffs[idx] ?? 1) <= 1}
                        aria-label={`Decrease coefficient for ${sp.formula}`}
                        onClick={() => updateCoeff(idx, -1)}
                      >
                        −
                      </button>
                      <span className="cb-eq-coeff-val">{coeffs[idx] ?? 1}</span>
                      <button
                        type="button"
                        className="cb-step-btn"
                        disabled={solvedRound || (coeffs[idx] ?? 1) >= 12}
                        aria-label={`Increase coefficient for ${sp.formula}`}
                        onClick={() => updateCoeff(idx, 1)}
                      >
                        +
                      </button>
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </div>

          {/* Live Reactants vs Products atom balance bars */}
          <div className="cb-atom-bars" aria-label="Live atom conservation bars">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 11.5,
                color: "var(--muted-foreground)",
              }}
            >
              <span>Reactants (left) vs Products (right)</span>
              <span>{allBalanced ? "All elements equal" : "Adjust coefficients"}</span>
            </div>
            {elementTotals.map((row) => (
              <div key={row.el} className="cb-atom-row" data-balanced={row.equal ? "true" : "false"}>
                <span className="cb-atom-sym">{row.el}</span>
                <div className="cb-atom-track-pair">
                  <div className="cb-atom-side cb-atom-side-left">
                    <span>{row.left}</span>
                    <div className="cb-atom-bar-bg">
                      <div
                        className="cb-atom-bar-fill"
                        style={{ width: `${(row.left / maxAtomCount) * 100}%` }}
                      />
                    </div>
                  </div>
                  <div className="cb-atom-side">
                    <div className="cb-atom-bar-bg">
                      <div
                        className="cb-atom-bar-fill"
                        style={{ width: `${(row.right / maxAtomCount) * 100}%` }}
                      />
                    </div>
                    <span>{row.right}</span>
                  </div>
                </div>
                <span className="cb-atom-status">{row.equal ? "Equal" : "Unequal"}</span>
              </div>
            ))}
          </div>

          {feedback && (
            <div className="cb-feedback" data-tone={feedback.tone} role="status">
              {feedback.tone === "correct" ? (
                <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden />
              ) : feedback.tone === "info" ? (
                <Info size={17} className="cb-feedback-icon" aria-hidden />
              ) : (
                <XCircle size={17} className="cb-feedback-icon" aria-hidden />
              )}
              <div className="cb-feedback-body">
                <Markdown className="cb-md cb-md-inline">{feedback.text}</Markdown>
              </div>
            </div>
          )}

          <div className="cb-deck-actions">
            {!solvedRound ? (
              <button type="button" className="cb-btn cb-btn-primary" onClick={handleCheck}>
                Check Balance
              </button>
            ) : (
              <button type="button" className="cb-btn cb-btn-primary" onClick={handleNext}>
                <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Equation"}</span>
                <ArrowRight size={14} aria-hidden />
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
