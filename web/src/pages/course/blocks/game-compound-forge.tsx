import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, CheckCircle2, Gamepad2, Info, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, gcd, renderFormulaNodes, renderIonSymbol } from "./game-shared";

interface IonDef {
  id: string;
  base: string;
  name: string;
  charge: number;
  polyatomic: boolean;
}

const CATIONS: IonDef[] = [
  { id: "Na+", base: "Na", name: "Sodium", charge: 1, polyatomic: false },
  { id: "Mg2+", base: "Mg", name: "Magnesium", charge: 2, polyatomic: false },
  { id: "Ca2+", base: "Ca", name: "Calcium", charge: 2, polyatomic: false },
  { id: "Al3+", base: "Al", name: "Aluminum", charge: 3, polyatomic: false },
  { id: "Fe3+", base: "Fe", name: "Iron(III)", charge: 3, polyatomic: false },
  { id: "NH4+", base: "NH4", name: "Ammonium", charge: 1, polyatomic: true },
];

const ANIONS: IonDef[] = [
  { id: "Cl-", base: "Cl", name: "Chloride", charge: -1, polyatomic: false },
  { id: "O2-", base: "O", name: "Oxide", charge: -2, polyatomic: false },
  { id: "NO3-", base: "NO3", name: "Nitrate", charge: -1, polyatomic: true },
  { id: "SO42-", base: "SO4", name: "Sulfate", charge: -2, polyatomic: true },
  { id: "PO43-", base: "PO4", name: "Phosphate", charge: -3, polyatomic: true },
];

interface CompoundRound {
  name: string;
  cationId: string;
  anionId: string;
  cationCount: number;
  anionCount: number;
  proof: string;
}

const COMPOUND_ROUNDS: CompoundRound[] = [
  {
    name: "Sodium chloride",
    cationId: "Na+",
    anionId: "Cl-",
    cationCount: 1,
    anionCount: 1,
    proof: "$1(+1) + 1(-1) = 0$, giving neutral $\\text{NaCl}$.",
  },
  {
    name: "Magnesium chloride",
    cationId: "Mg2+",
    anionId: "Cl-",
    cationCount: 1,
    anionCount: 2,
    proof: "One $\\text{Mg}^{2+}$ requires two $\\text{Cl}^-$ ions: $1(+2) + 2(-1) = 0 \\implies \\text{MgCl}_2$.",
  },
  {
    name: "Aluminum oxide",
    cationId: "Al3+",
    anionId: "O2-",
    cationCount: 2,
    anionCount: 3,
    proof: "The least common multiple of $3$ and $2$ is $6$: $2(+3) + 3(-2) = 0 \\implies \\text{Al}_2\\text{O}_3$.",
  },
  {
    name: "Calcium phosphate",
    cationId: "Ca2+",
    anionId: "PO43-",
    cationCount: 3,
    anionCount: 2,
    proof: "Three $\\text{Ca}^{2+}$ ($+6$) balance two polyatomic $\\text{PO}_4^{3-}$ ($-6$), needing parentheses: $\\text{Ca}_3(\\text{PO}_4)_2$.",
  },
  {
    name: "Iron(III) oxide",
    cationId: "Fe3+",
    anionId: "O2-",
    cationCount: 2,
    anionCount: 3,
    proof: "Roman numeral (III) specifies $\\text{Fe}^{3+}$, so $2(+3) + 3(-2) = 0 \\implies \\text{Fe}_2\\text{O}_3$.",
  },
  {
    name: "Ammonium sulfate",
    cationId: "NH4+",
    anionId: "SO42-",
    cationCount: 2,
    anionCount: 1,
    proof: "Two $\\text{NH}_4^+$ ions balance one $\\text{SO}_4^{2-}$ ion: $2(+1) + 1(-2) = 0 \\implies (\\text{NH}_4)_2\\text{SO}_4$.",
  },
];

function renderCompoundFormula(cation: IonDef, catCount: number, anion: IonDef, anCount: number): ReactNode {
  const renderPart = (ion: IonDef, count: number) => {
    const body = renderFormulaNodes(ion.base);
    if (count === 1) return body;
    if (ion.polyatomic) {
      return (
        <>
          ({body})<sub>{count}</sub>
        </>
      );
    }
    return (
      <>
        {body}
        <sub>{count}</sub>
      </>
    );
  };
  return (
    <>
      {renderPart(cation, catCount)}
      {renderPart(anion, anCount)}
    </>
  );
}

export function CompoundForgeGame({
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
  const [cationId, setCationId] = useState(CATIONS[0].id);
  const [anionId, setAnionId] = useState(ANIONS[0].id);
  const [catCount, setCatCount] = useState(1);
  const [anCount, setAnCount] = useState(1);
  const [feedback, setFeedback] = useState<null | { tone: "correct" | "wrong" | "info"; text: string }>(null);
  const [solvedRound, setSolvedRound] = useState(false);
  const [done, setDone] = useState(false);

  const round = COMPOUND_ROUNDS[roundIdx];
  const maxScore = COMPOUND_ROUNDS.length;
  const cation = CATIONS.find((c) => c.id === cationId) ?? CATIONS[0];
  const anion = ANIONS.find((a) => a.id === anionId) ?? ANIONS[0];

  const posCharge = catCount * cation.charge;
  const negCharge = anCount * anion.charge;
  const netCharge = posCharge + negCharge;

  useEffect(() => {
    setCatCount(1);
    setAnCount(1);
    setFeedback(null);
    setSolvedRound(false);
  }, [roundIdx]);

  const handleSubmit = () => {
    if (solvedRound) return;

    const targetCat = CATIONS.find((c) => c.id === round.cationId)!;
    const targetAn = ANIONS.find((a) => a.id === round.anionId)!;

    if (cation.id !== targetCat.id) {
      setFeedback({
        tone: "wrong",
        text: `Check your cation! **${round.name}** uses the **${targetCat.name}** cation.`,
      });
      return;
    }
    if (anion.id !== targetAn.id) {
      setFeedback({
        tone: "wrong",
        text: `Check your anion! **${round.name}** pairs with the **${targetAn.name}** anion.`,
      });
      return;
    }
    if (netCharge !== 0) {
      setFeedback({
        tone: "wrong",
        text: `Not neutral yet: $${catCount}(+${cation.charge}) + ${anCount}(${anion.charge}) = ${netCharge > 0 ? `+${netCharge}` : netCharge} \\neq 0$. Adjust ion counts until Net Charge hits $0$.`,
      });
      return;
    }
    if (gcd(catCount, anCount) > 1) {
      setFeedback({
        tone: "info",
        text: "Your charge is neutral, but ionic formulas always use the **lowest whole-number empirical ratio**. Reduce both counts!",
      });
      return;
    }

    setSolvedRound(true);
    setScore((s) => s + 1);
    setFeedback({ tone: "correct", text: `Forged! ${round.proof}` });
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
    setCationId(CATIONS[0].id);
    setAnionId(ANIONS[0].id);
    setCatCount(1);
    setAnCount(1);
    setFeedback(null);
    setSolvedRound(false);
    setDone(false);
  };

  const clampedCharge = Math.max(-6, Math.min(6, netCharge));
  const barWidthPct = (Math.abs(clampedCharge) / 6) * 50;
  const barLeftPct = clampedCharge >= 0 ? 50 : 50 - barWidthPct;

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Gamepad2 size={13} aria-hidden />
            <span>Chemistry Mini-Game · Compound Forge</span>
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
              Compound {roundIdx + 1} / {maxScore}
            </span>
          )}
          <span className="cb-pill cb-tabular">
            Forged {score} / {maxScore}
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
          summary="You assembled neutral ionic formulas across monatomic, transition-metal, and polyatomic ions."
          onRestart={handleRestart}
        />
      ) : (
        <>
          {/* Target compound & live formula banner */}
          <div className="cb-forge-target">
            <div>
              <div style={{ fontSize: 11.5, color: "var(--muted-foreground)", marginBottom: 2 }}>
                Target ionic compound
              </div>
              <div className="cb-forge-target-name">{round.name}</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 11.5, color: "var(--muted-foreground)", marginBottom: 2 }}>
                Live formula
              </div>
              <div className="cb-forge-formula-live" aria-live="polite">
                {renderCompoundFormula(cation, catCount, anion, anCount)}
              </div>
            </div>
          </div>

          {/* Cation & Anion selectors + count steppers */}
          <div className="cb-ion-sections">
            <div>
              <div className="cb-ion-col-title">1. Pick Cation (+) &amp; count</div>
              <div className="cb-ion-grid" role="group" aria-label="Cation choices">
                {CATIONS.map((ion) => (
                  <button
                    key={ion.id}
                    type="button"
                    className="cb-ion-tile"
                    data-selected={cation.id === ion.id ? "true" : "false"}
                    disabled={solvedRound}
                    onClick={() => {
                      setCationId(ion.id);
                      setFeedback(null);
                    }}
                  >
                    <span className="cb-ion-sym">{renderIonSymbol(ion.base, ion.charge)}</span>
                    <span className="cb-ion-name">{ion.name}</span>
                  </button>
                ))}
              </div>
              <div className="cb-stepper-row" style={{ marginTop: 8, justifyContent: "space-between" }}>
                <span style={{ fontSize: 12.5, color: "var(--muted-foreground)" }}>
                  Cation count ({renderIonSymbol(cation.base, cation.charge)})
                </span>
                <div className="cb-stepper-row">
                  <button
                    type="button"
                    className="cb-step-btn"
                    disabled={solvedRound || catCount <= 1}
                    aria-label="Decrease cation count"
                    onClick={() => {
                      setCatCount((c) => Math.max(1, c - 1));
                      setFeedback(null);
                    }}
                  >
                    −
                  </button>
                  <span className="cb-eq-coeff-val">{catCount}</span>
                  <button
                    type="button"
                    className="cb-step-btn"
                    disabled={solvedRound || catCount >= 4}
                    aria-label="Increase cation count"
                    onClick={() => {
                      setCatCount((c) => Math.min(4, c + 1));
                      setFeedback(null);
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <div>
              <div className="cb-ion-col-title">2. Pick Anion (−) &amp; count</div>
              <div className="cb-ion-grid" role="group" aria-label="Anion choices">
                {ANIONS.map((ion) => (
                  <button
                    key={ion.id}
                    type="button"
                    className="cb-ion-tile"
                    data-selected={anion.id === ion.id ? "true" : "false"}
                    disabled={solvedRound}
                    onClick={() => {
                      setAnionId(ion.id);
                      setFeedback(null);
                    }}
                  >
                    <span className="cb-ion-sym">{renderIonSymbol(ion.base, ion.charge)}</span>
                    <span className="cb-ion-name">{ion.name}</span>
                  </button>
                ))}
              </div>
              <div className="cb-stepper-row" style={{ marginTop: 8, justifyContent: "space-between" }}>
                <span style={{ fontSize: 12.5, color: "var(--muted-foreground)" }}>
                  Anion count ({renderIonSymbol(anion.base, anion.charge)})
                </span>
                <div className="cb-stepper-row">
                  <button
                    type="button"
                    className="cb-step-btn"
                    disabled={solvedRound || anCount <= 1}
                    aria-label="Decrease anion count"
                    onClick={() => {
                      setAnCount((c) => Math.max(1, c - 1));
                      setFeedback(null);
                    }}
                  >
                    −
                  </button>
                  <span className="cb-eq-coeff-val">{anCount}</span>
                  <button
                    type="button"
                    className="cb-step-btn"
                    disabled={solvedRound || anCount >= 4}
                    aria-label="Increase anion count"
                    onClick={() => {
                      setAnCount((c) => Math.min(4, c + 1));
                      setFeedback(null);
                    }}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Live Net Charge Meter */}
          <div className="cb-charge-meter">
            <div className="cb-charge-head">
              <span>
                Charge sum: +{posCharge} + ({negCharge})
              </span>
              <span
                style={{
                  color: netCharge === 0 ? "var(--cb-sage)" : "var(--cb-rose)",
                }}
              >
                Net Charge: {netCharge > 0 ? `+${netCharge}` : netCharge} {netCharge === 0 ? "(Neutral)" : ""}
              </span>
            </div>
            <div className="cb-charge-track" aria-hidden>
              <div className="cb-charge-center" />
              {netCharge !== 0 && (
                <div
                  className="cb-charge-bar"
                  style={{
                    left: `${barLeftPct}%`,
                    width: `${barWidthPct}%`,
                    background: netCharge > 0 ? "var(--cb-amber)" : "var(--cb-rose)",
                  }}
                />
              )}
              {netCharge === 0 && (
                <div
                  className="cb-charge-bar"
                  style={{
                    left: "47%",
                    width: "6%",
                    background: "var(--cb-sage)",
                  }}
                />
              )}
            </div>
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
              <button type="button" className="cb-btn cb-btn-primary" onClick={handleSubmit}>
                Forge Compound
              </button>
            ) : (
              <button type="button" className="cb-btn cb-btn-primary" onClick={handleNext}>
                <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Compound"}</span>
                <ArrowRight size={14} aria-hidden />
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
