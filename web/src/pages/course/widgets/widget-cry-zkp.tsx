import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type ZkpMode = "schnorr" | "sz";

// Prime-order subgroup: 4 has exact order q = 11 in Z_23* (4^11 === 1 mod 23)
const [SCH_P, SCH_Q, SCH_G, SCH_X, CHEAT_S] = [23, 11, 4, 7, 5];
const SZ_PRIMES = [11, 17, 31, 67] as const;
const P_COEFFS = [2, 3, 1, 4, 2, 1] as const;
const TAP = { minHeight: 44 };

const mod = (n: number, m: number): number => ((n % m) + m) % m;

function modPow(base: number, exp: number, m: number): number {
  let [res, b, e] = [1, mod(base, m), exp];
  while (e > 0) {
    if (e & 1) res = (res * b) % m;
    b = (b * b) % m;
    e >>= 1;
  }
  return res;
}

function evalHonestPoly(t: number, deg: number, p: number): number {
  let [acc, pow] = [0, 1];
  for (let i = 0; i <= deg; i++) {
    acc = (acc + P_COEFFS[i] * pow) % p;
    pow = (pow * t) % p;
  }
  return acc;
}

function evalDiffPoly(t: number, deg: number, p: number): number {
  let prod = 1;
  for (let j = 0; j < deg; j++) prod = mod(prod * (t - ((2 * j + 2) % p)), p);
  return prod;
}

export function CryZkpLabWidget({ config }: WidgetProps) {
  const [mode, setMode] = useState<ZkpMode>(config?.defaultMode === "sz" ? "sz" : "schnorr");
  const [honest, setHonest] = useState<boolean>(true);
  const [nonceR, setNonceR] = useState<number>(4);
  const [cheatGuessC, setCheatGuessC] = useState<number>(3);
  const [challengeC, setChallengeC] = useState<number>(5);
  const [trials, setTrials] = useState<{ pass: number; total: number }>({ pass: 0, total: 0 });
  const [primeP, setPrimeP] = useState<number>(31);
  const [degD, setDegD] = useState<number>(3);
  const [tau, setTau] = useState<number>(9);

  const pubY = modPow(SCH_G, SCH_X, SCH_P);

  const schnorr = useMemo(() => {
    if (honest) {
      const commitR = modPow(SCH_G, nonceR, SCH_P);
      const respS = mod(nonceR + challengeC * SCH_X, SCH_Q);
      const lhs = modPow(SCH_G, respS, SCH_P);
      const rhs = (commitR * modPow(pubY, challengeC, SCH_P)) % SCH_P;
      return { commitR, respS, lhs, rhs, accepted: lhs === rhs };
    }
    const invY = modPow(pubY, mod(SCH_Q - cheatGuessC, SCH_Q), SCH_P);
    const commitR = (modPow(SCH_G, CHEAT_S, SCH_P) * invY) % SCH_P;
    const lhs = modPow(SCH_G, CHEAT_S, SCH_P);
    const rhs = (commitR * modPow(pubY, challengeC, SCH_P)) % SCH_P;
    return { commitR, respS: CHEAT_S, lhs, rhs, accepted: lhs === rhs };
  }, [honest, nonceR, cheatGuessC, challengeC, pubY]);

  const sz = useMemo(() => {
    const safeTau = tau % primeP;
    const pts: Array<{ t: number; pVal: number; qVal: number; equal: boolean }> = [];
    let equalCount = 0;
    for (let t = 0; t < primeP; t++) {
      const pVal = evalHonestPoly(t, degD, primeP);
      const qVal = honest ? pVal : mod(pVal - evalDiffPoly(t, degD, primeP), primeP);
      const equal = pVal === qVal;
      if (equal) equalCount++;
      pts.push({ t, pVal, qVal, equal });
    }
    return { pts, cur: pts[safeTau] ?? pts[0], safeTau, equalCount, catchPct: ((primeP - degD) / primeP) * 100 };
  }, [primeP, degD, tau, honest]);

  const toggleProver = (nextHonest: boolean) => { setHonest(nextHonest); setTrials({ pass: 0, total: 0 }); };

  const sampleRandom = () => {
    if (mode === "schnorr") {
      const nextC = Math.floor(Math.random() * SCH_Q);
      setChallengeC(nextC);
      const ok = honest || nextC === cheatGuessC;
      setTrials((prev) => ({ pass: prev.pass + (ok ? 1 : 0), total: prev.total + 1 }));
    } else {
      const nextTau = Math.floor(Math.random() * primeP);
      setTau(nextTau);
      const ok = honest || evalDiffPoly(nextTau, degD, primeP) === 0;
      setTrials((prev) => ({ pass: prev.pass + (ok ? 1 : 0), total: prev.total + 1 }));
    }
  };

  const sx = (t: number) => 62 + (t / Math.max(1, primeP - 1)) * 536;
  const sy = (y: number) => 200 - (y / Math.max(1, primeP - 1)) * 148;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Zero-knowledge proof mode">
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={mode === "schnorr"} onClick={() => { setMode("schnorr"); setTrials({ pass: 0, total: 0 }); }}>
            Schnorr 3-Move ZKP
          </button>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={mode === "sz"} onClick={() => { setMode("sz"); setTrials({ pass: 0, total: 0 }); }}>
            Schwartz-Zippel Test (<CourseMath tex="\mathbb{F}_p" />)
          </button>
        </div>

        <div className="cw-row">
          <button type="button" className="cw-btn" style={TAP} aria-pressed={honest} onClick={() => toggleProver(true)}>Honest Prover</button>
          <button type="button" className="cw-btn" style={TAP} aria-pressed={!honest} onClick={() => toggleProver(false)}>Cheating Prover</button>
          <button type="button" className="cw-btn" style={TAP} onClick={sampleRandom}>
            {mode === "schnorr" ? "Random Challenge c" : "Sample Random τ"}
          </button>
        </div>
      </div>

      {mode === "schnorr" ? (
        <div className="cw-controls">
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">{honest ? <>Prover nonce <CourseMath tex="r" /></> : <>Cheater pre-guess <CourseMath tex="\hat{c}" /></>}</span>
              <span className="cw-control-val">
                {honest ? <CourseMath tex={`r = ${nonceR} \\implies R = ${schnorr.commitR}`} /> : <CourseMath tex={`\\hat{c} = ${cheatGuessC} \\implies R = ${schnorr.commitR}`} />}
              </span>
            </div>
            {honest ? (
              <input type="range" className="cw-slider" min={1} max={10} step={1} value={nonceR} aria-label="Honest prover nonce r" onChange={(e) => setNonceR(Number(e.target.value))} />
            ) : (
              <input type="range" className="cw-slider" min={0} max={10} step={1} value={cheatGuessC} aria-label="Cheating prover guessed challenge" onChange={(e) => setCheatGuessC(Number(e.target.value))} />
            )}
          </div>

          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">Verifier challenge <CourseMath tex="c \in \mathbb{Z}_{11}" /></span>
              <span className="cw-control-val"><CourseMath tex={`c = ${challengeC}`} /></span>
            </div>
            <input type="range" className="cw-slider" min={0} max={10} step={1} value={challengeC} aria-label="Verifier challenge c" onChange={(e) => setChallengeC(Number(e.target.value))} />
          </div>
        </div>
      ) : (
        <div className="cw-controls">
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">Prime field <CourseMath tex="\mathbb{F}_p" /></span>
              <span className="cw-control-val"><CourseMath tex={`p = ${primeP}`} /></span>
            </div>
            <div className="cw-row" role="group" aria-label="Prime field size selector">
              {SZ_PRIMES.map((p) => (
                <button key={p} type="button" className="cw-btn" style={TAP} aria-pressed={primeP === p} onClick={() => { setPrimeP(p); setTau((t) => t % p); setTrials({ pass: 0, total: 0 }); }}>
                  p = {p}
                </button>
              ))}
            </div>
          </div>

          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">Polynomial degree <CourseMath tex="d" /> &amp; probe <CourseMath tex="\tau" /></span>
              <span className="cw-control-val"><CourseMath tex={`d = ${degD},\\; \\tau = ${sz.safeTau}`} /></span>
            </div>
            <div className="cw-row" style={{ gap: 10 }}>
              <input type="range" className="cw-slider" style={{ flex: 1 }} min={1} max={5} step={1} value={degD} aria-label="Polynomial degree d" onChange={(e) => setDegD(Number(e.target.value))} />
              <input type="range" className="cw-slider" style={{ flex: 1.5 }} min={0} max={primeP - 1} step={1} value={sz.safeTau} aria-label="Random challenge point tau" onChange={(e) => setTau(Number(e.target.value))} />
            </div>
          </div>
        </div>
      )}

      <div className="cw-stage">
        {mode === "schnorr" ? (
          <svg viewBox="0 0 640 236" className="cw-svg" role="img" aria-label="Schnorr 3-move interactive zero-knowledge proof protocol">
            <rect x={16} y={18} width={154} height={200} rx={8} fill="var(--card)" stroke={honest ? "var(--cw-accent)" : "var(--cw-negative)"} strokeWidth={1.5} />
            <text x={93} y={40} textAnchor="middle" className="cw-svg-tag" style={{ fill: honest ? "var(--cw-accent)" : "var(--cw-negative)", fontWeight: 700 }}>PROVER ({honest ? "HONEST" : "CHEATER"})</text>
            <line x1={28} y1={50} x2={158} y2={50} stroke="var(--cw-hairline)" strokeWidth={1} />
            <text x={93} y={70} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--foreground)" }}>{honest ? `Secret x = ${SCH_X}` : "Secret x = UNKNOWN"}</text>
            <text x={93} y={88} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>{honest ? `Random nonce r = ${nonceR}` : `Guesses ĉ = ${cheatGuessC}, s = ${CHEAT_S}`}</text>
            <text x={93} y={114} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>{honest ? "R = 4^r mod 23" : "Fake R = 4^s·Y^(−ĉ)"}</text>
            <text x={93} y={132} textAnchor="middle" className="cw-svg-label" style={{ fill: "var(--foreground)", fontWeight: 700 }}>R = {schnorr.commitR}</text>
            <text x={93} y={168} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>{honest ? "s = (r + c·x) mod 11" : "Stuck with fixed s"}</text>
            <text x={93} y={186} textAnchor="middle" className="cw-svg-label" style={{ fill: "var(--foreground)", fontWeight: 700 }}>s = {schnorr.respS}</text>

            <rect x={470} y={18} width={154} height={200} rx={8} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1.5} />
            <text x={547} y={40} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 700 }}>VERIFIER (VICTOR)</text>
            <line x1={482} y1={50} x2={612} y2={50} stroke="var(--cw-hairline)" strokeWidth={1} />
            <text x={547} y={70} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>p=23, q=11, g=4, Y={pubY}</text>
            <text x={547} y={96} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 11 }}>Check: g^s ?= R · Y^c</text>
            <text x={547} y={118} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-accent)", fontWeight: 600 }}>LHS = 4^{schnorr.respS} ≡ {schnorr.lhs}</text>
            <text x={547} y={138} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-contrast)", fontWeight: 600 }}>RHS = {schnorr.commitR}·{pubY}^{challengeC} ≡ {schnorr.rhs}</text>
            <rect x={484} y={156} width={126} height={46} rx={6} fill={schnorr.accepted ? "color-mix(in oklab, var(--cw-positive) 15%, var(--card))" : "color-mix(in oklab, var(--cw-negative) 15%, var(--card))"} stroke={schnorr.accepted ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={1.5} />
            <text x={547} y={177} textAnchor="middle" className="cw-svg-tag" style={{ fill: schnorr.accepted ? "var(--cw-positive)" : "var(--cw-negative)", fontWeight: 700, fontSize: 13 }}>{schnorr.accepted ? "ACCEPT" : "REJECT"}</text>
            <text x={547} y={193} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 10 }}>{schnorr.accepted ? (honest ? "Proof valid" : "Lucky 1/11 hit!") : "Cheater caught!"}</text>

            <line x1={170} y1={66} x2={464} y2={66} stroke="var(--cw-accent)" strokeWidth={1.8} />
            <polygon points="470,66 460,61 460,71" fill="var(--cw-accent)" />
            <rect x={232} y={53} width={176} height={24} rx={4} fill="var(--card)" stroke="var(--cw-accent)" strokeWidth={1.1} />
            <text x={320} y={69} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-accent)", fontWeight: 600 }}>1. Commit: R = {schnorr.commitR} →</text>

            <line x1={470} y1={118} x2={176} y2={118} stroke="var(--cw-contrast)" strokeWidth={1.8} />
            <polygon points="170,118 180,113 180,123" fill="var(--cw-contrast)" />
            <rect x={232} y={105} width={176} height={24} rx={4} fill="var(--card)" stroke="var(--cw-contrast)" strokeWidth={1.1} />
            <text x={320} y={121} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-contrast)", fontWeight: 600 }}>← 2. Challenge: c = {challengeC}</text>

            <line x1={170} y1={170} x2={464} y2={170} stroke={schnorr.accepted ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={1.8} />
            <polygon points="470,170 460,165 460,175" fill={schnorr.accepted ? "var(--cw-positive)" : "var(--cw-negative)"} />
            <rect x={232} y={157} width={176} height={24} rx={4} fill="var(--card)" stroke={schnorr.accepted ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={1.1} />
            <text x={320} y={173} textAnchor="middle" className="cw-svg-tick" style={{ fill: schnorr.accepted ? "var(--cw-positive)" : "var(--cw-negative)", fontWeight: 600 }}>3. Response: s = {schnorr.respS} →</text>
          </svg>
        ) : (
          <svg viewBox="0 0 640 242" className="cw-svg" role="img" aria-label="Schwartz-Zippel polynomial identity test scatter over prime field F_p">
            <rect x={52} y={44} width={556} height={164} fill="none" stroke="var(--cw-hairline)" strokeWidth={1} />
            {[0, Math.floor((primeP - 1) / 2), primeP - 1].map((t) => (
              <g key={`xt-${t}`}>
                <line x1={sx(t)} x2={sx(t)} y1={44} y2={208} stroke="var(--cw-grid)" strokeWidth={1} />
                <text x={sx(t)} y={222} textAnchor="middle" className="cw-svg-tick">{t}</text>
              </g>
            ))}
            {[0, Math.floor((primeP - 1) / 2), primeP - 1].map((y) => (
              <g key={`yt-${y}`}>
                <line x1={52} x2={608} y1={sy(y)} y2={sy(y)} stroke="var(--cw-grid)" strokeWidth={1} />
                <text x={44} y={sy(y) + 4} textAnchor="end" className="cw-svg-tick">{y}</text>
              </g>
            ))}
            <text x={52} y={24} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>P(t) vs Q(t) over 𝔽_{primeP} (degree d = {degD})</text>
            <text x={608} y={24} textAnchor="end" className="cw-svg-tag" style={{ fill: sz.cur.equal ? "var(--cw-positive)" : "var(--cw-negative)", fontWeight: 700 }}>
              At τ = {sz.safeTau}: P={sz.cur.pVal} {sz.cur.equal ? "=" : "≠"} Q={sz.cur.qVal} → {sz.cur.equal ? "ACCEPT" : "CAUGHT!"}
            </text>

            <line x1={sx(sz.safeTau)} x2={sx(sz.safeTau)} y1={44} y2={208} stroke={sz.cur.equal ? "var(--cw-positive)" : "var(--cw-negative)"} strokeWidth={2} strokeDasharray="4 3" />

            {sz.pts.map((pt) => {
              const [px, pyP, pyQ] = [sx(pt.t), sy(pt.pVal), sy(pt.qVal)];
              const isProbe = pt.t === sz.safeTau;
              const r = primeP > 40 ? 2.5 : 3.5;
              const sq = isProbe ? r + 1.5 : r;
              return (
                <g key={pt.t}>
                  {!pt.equal && <line x1={px} y1={pyP} x2={px} y2={pyQ} stroke="var(--cw-negative)" strokeWidth={isProbe ? 2.4 : 1} strokeOpacity={isProbe ? 0.9 : 0.28} />}
                  <circle cx={px} cy={pyP} r={isProbe ? r + 2 : r} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={0.8} />
                  {!pt.equal ? (
                    <rect x={px - sq} y={pyQ - sq} width={sq * 2} height={sq * 2} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={0.8} />
                  ) : !honest ? (
                    <circle cx={px} cy={pyP} r={r + 3.5} fill="none" stroke="var(--cw-contrast)" strokeWidth={1.6} />
                  ) : null}
                </g>
              );
            })}

            <text x={330} y={236} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
              {honest ? `Identical polynomials match at all ${primeP}/${primeP} field points — Honest Prover passes 100%.` : `Cheater matches at only ${sz.equalCount}/${primeP} ringed roots — 1 random τ catches lies (${sz.catchPct.toFixed(1)}%).`}
            </text>
          </svg>
        )}
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">{mode === "schnorr" ? "Verification equation" : "Schwartz-Zippel catch bound"}</span>
          <span className="cw-metric-v cw-accent">
            {mode === "schnorr" ? <CourseMath tex="g^s \equiv R \cdot Y^c \pmod{23}" /> : <CourseMath tex={`\\Pr[\\text{catch}] \\ge 1 - \\frac{${degD}}{${primeP}} = ${sz.catchPct.toFixed(1)}\\%`} />}
          </span>
          <span className="cw-metric-k">{mode === "schnorr" ? `Soundness error: 1/q = 1/${SCH_Q} (9.1%)` : `Max roots of D(t) = P − Q is d = ${degD}`}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Current check</span>
          <span className={`cw-metric-v ${(mode === "schnorr" ? schnorr.accepted : sz.cur.equal) ? "cw-positive" : "cw-negative"}`}>
            {mode === "schnorr"
              ? schnorr.accepted ? `ACCEPT (${schnorr.lhs} = ${schnorr.rhs})` : `REJECT (${schnorr.lhs} ≠ ${schnorr.rhs})`
              : sz.cur.equal ? `ACCEPT (P(${sz.safeTau}) = Q(${sz.safeTau}))` : `CAUGHT (P=${sz.cur.pVal} ≠ Q=${sz.cur.qVal})`}
          </span>
          <span className="cw-metric-k">{trials.total > 0 ? `Random trials: ${trials.pass}/${trials.total} accepted` : "Click Random button to test soundness"}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Production zk-SNARK scale</span>
          <span className="cw-metric-v">{mode === "schnorr" ? <CourseMath tex="q \approx 2^{256}" /> : <CourseMath tex="p \approx 2^{254}" />}</span>
          <span className="cw-metric-k">{mode === "schnorr" ? "Fiat-Shamir makes it a signature (Ed25519)" : "1 random τ catches lies with prob ≥ 1 − 2⁻²³⁴"}</span>
        </div>
      </div>
    </div>
  );
}
