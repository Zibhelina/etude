import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import type { WidgetProps } from "./calc-plot";

type LabTab = "dh" | "ecc";
interface EcPoint { x: number; y: number }
interface EcStep { k: number; prev: EcPoint | null; pt: EcPoint; reflected: EcPoint | null; lambda: number | null; isDouble: boolean }

const [DH_P, DH_G, EC_P, EC_A, EC_B, EC_N] = [23, 5, 17, 2, 2, 19];
const EC_G: EcPoint = { x: 5, y: 1 };
const TAP = { minHeight: 44 };
const SUP_MAP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
const toSup = (n: number): string => String(n).replace(/[0-9]/g, (d) => SUP_MAP[d] ?? d);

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

function ecAddStep(p: EcPoint, q: EcPoint): { pt: EcPoint; reflected: EcPoint; lambda: number; isDouble: boolean } | null {
  if (p.x === q.x && mod(p.y + q.y, EC_P) === 0) return null;
  const isDouble = p.x === q.x && p.y === q.y;
  const num = isDouble ? mod(3 * p.x * p.x + EC_A, EC_P) : mod(q.y - p.y, EC_P);
  const den = isDouble ? mod(2 * p.y, EC_P) : mod(q.x - p.x, EC_P);
  const lambda = mod(num * modPow(den, EC_P - 2, EC_P), EC_P);
  const x3 = mod(lambda * lambda - p.x - q.x, EC_P);
  const y3 = mod(lambda * (p.x - x3) - p.y, EC_P);
  return { pt: { x: x3, y: y3 }, reflected: { x: x3, y: mod(-y3, EC_P) }, lambda, isDouble };
}

function computeAllCurvePoints(): EcPoint[] {
  const pts: EcPoint[] = [];
  for (let x = 0; x < EC_P; x++) {
    const rhs = mod(x * x * x + EC_A * x + EC_B, EC_P);
    for (let y = 0; y < EC_P; y++) {
      if ((y * y) % EC_P === rhs) pts.push({ x, y });
    }
  }
  return pts;
}

function buildScalarChain(): EcStep[] {
  const chain: EcStep[] = [{ k: 1, prev: null, pt: EC_G, reflected: null, lambda: null, isDouble: false }];
  let cur = EC_G;
  for (let k = 2; k <= 18; k++) {
    const step = ecAddStep(cur, EC_G);
    if (!step) break;
    chain.push({ k, prev: cur, pt: step.pt, reflected: step.reflected, lambda: step.lambda, isDouble: step.isDouble });
    cur = step.pt;
  }
  return chain;
}

const ALL_EC_POINTS = computeAllCurvePoints();
const SCALAR_CHAIN = buildScalarChain();

export function CryDhEccLabWidget({ config }: WidgetProps) {
  const [tab, setTab] = useState<LabTab>(config?.defaultTab === "ecc" ? "ecc" : "dh");
  const [aliceA, setAliceA] = useState<number>(6);
  const [bobB, setBobB] = useState<number>(15);
  const [scalarK, setScalarK] = useState<number>(4);

  const dh = useMemo(() => {
    const pubA = modPow(DH_G, aliceA, DH_P);
    const pubB = modPow(DH_G, bobB, DH_P);
    const sharedA = modPow(pubB, aliceA, DH_P);
    const sharedB = modPow(pubA, bobB, DH_P);
    return { pubA, pubB, sharedA, sharedB, eveProd: (pubA * pubB) % DH_P };
  }, [aliceA, bobB]);

  const ecc = useMemo(() => {
    const active = SCALAR_CHAIN[scalarK - 1] ?? SCALAR_CHAIN[0];
    const aIdx = ((aliceA - 1) % 18) + 1;
    const bIdx = ((bobB - 1) % 18) + 1;
    const abIdx = mod(aIdx * bIdx, EC_N) || 1;
    return {
      active,
      pathSteps: SCALAR_CHAIN.slice(0, scalarK),
      aIdx,
      bIdx,
      pubA: SCALAR_CHAIN[aIdx - 1].pt,
      pubB: SCALAR_CHAIN[bIdx - 1].pt,
      shared: SCALAR_CHAIN[abIdx - 1].pt,
    };
  }, [scalarK, aliceA, bobB]);

  const gx = (x: number) => 48 + (x / 16) * 240;
  const gy = (y: number) => 222 - (y / 16) * 192;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Key exchange mode">
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "dh"} onClick={() => setTab("dh")}>
            Diffie-Hellman (<CourseMath tex="\mathbb{Z}_{23}^*" />)
          </button>
          <button type="button" role="tab" className="cw-tab" style={TAP} aria-selected={tab === "ecc"} onClick={() => setTab("ecc")}>
            ECC <CourseMath tex="E(\mathbb{F}_{17})" />
          </button>
        </div>

        {tab === "ecc" && (
          <div className="cw-row">
            <button type="button" className="cw-btn" style={TAP} disabled={scalarK <= 1} onClick={() => setScalarK((k) => Math.max(1, k - 1))}>−1 Hop</button>
            <button type="button" className="cw-btn" style={TAP} disabled={scalarK >= 18} onClick={() => setScalarK((k) => Math.min(18, k + 1))}>+1 Hop</button>
            <button type="button" className="cw-btn" style={TAP} onClick={() => setScalarK(1)}>Reset G</button>
          </div>
        )}
      </div>

      {tab === "dh" ? (
        <div className="cw-controls">
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">Alice private secret <CourseMath tex="a" /></span>
              <span className="cw-control-val"><CourseMath tex={`a = ${aliceA}`} /> → <CourseMath tex={`A = ${dh.pubA}`} /></span>
            </div>
            <input type="range" className="cw-slider" min={1} max={21} step={1} value={aliceA} aria-label="Alice private exponent a" onChange={(e) => setAliceA(Number(e.target.value))} />
          </div>
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">Bob private secret <CourseMath tex="b" /></span>
              <span className="cw-control-val"><CourseMath tex={`b = ${bobB}`} /> → <CourseMath tex={`B = ${dh.pubB}`} /></span>
            </div>
            <input type="range" className="cw-slider" min={1} max={21} step={1} value={bobB} aria-label="Bob private exponent b" onChange={(e) => setBobB(Number(e.target.value))} />
          </div>
        </div>
      ) : (
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Scalar multiplier <CourseMath tex="[k]G" /> on <CourseMath tex="y^2 \equiv x^3 + 2x + 2 \pmod{17}" /></span>
            <span className="cw-control-val"><CourseMath tex={`[${scalarK}]G = (${ecc.active.pt.x},\\, ${ecc.active.pt.y})`} /></span>
          </div>
          <input type="range" className="cw-slider" min={1} max={18} step={1} value={scalarK} aria-label="Elliptic curve scalar multiplier k" onChange={(e) => setScalarK(Number(e.target.value))} />
        </div>
      )}

      <div className="cw-stage">
        {tab === "dh" ? (
          <svg viewBox="0 0 640 248" className="cw-svg" role="img" aria-label="Modular Diffie-Hellman key exchange diagram mod 23">
            <line x1={182} y1={46} x2={454} y2={46} stroke="var(--cw-accent)" strokeWidth={2} />
            <polygon points="458,46 448,41 448,51" fill="var(--cw-accent)" />
            <rect x={252} y={33} width={136} height={24} rx={4} fill="var(--card)" stroke="var(--cw-accent)" strokeWidth={1.2} />
            <text x={320} y={49} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-accent)", fontWeight: 700 }}>A = 5{toSup(aliceA)} ≡ {dh.pubA} →</text>

            <line x1={458} y1={218} x2={186} y2={218} stroke="var(--cw-contrast)" strokeWidth={2} />
            <polygon points="182,218 192,213 192,223" fill="var(--cw-contrast)" />
            <rect x={252} y={205} width={136} height={24} rx={4} fill="var(--card)" stroke="var(--cw-contrast)" strokeWidth={1.2} />
            <text x={320} y={221} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-contrast)", fontWeight: 700 }}>← B = 5{toSup(bobB)} ≡ {dh.pubB}</text>

            <circle cx={320} cy={132} r={58} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1.2} strokeDasharray="3 3" />
            {Array.from({ length: 22 }, (_, i) => {
              const r = i + 1;
              const ang = -Math.PI / 2 + (i / 22) * Math.PI * 2;
              const isK = r === dh.sharedA;
              const isA = r === dh.pubA;
              const isB = r === dh.pubB;
              const fill = isK ? "var(--cw-positive)" : isA ? "var(--cw-accent)" : isB ? "var(--cw-contrast)" : "var(--cw-grid)";
              return <circle key={r} cx={320 + Math.cos(ang) * 58} cy={132 + Math.sin(ang) * 58} r={isK ? 5.2 : isA || isB ? 4.4 : 2.2} fill={fill} stroke="var(--card)" strokeWidth={isK || isA || isB ? 1.2 : 0} />;
            })}
            <text x={320} y={114} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-negative)", fontWeight: 700, fontSize: 9.5 }}>EVE SEES</text>
            <text x={320} y={129} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 11 }}>p=23, g=5</text>
            <text x={320} y={144} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 11 }}>A={dh.pubA}, B={dh.pubB}</text>
            <text x={320} y={159} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10 }}>a=?, b=?, K=?</text>

            <rect x={16} y={24} width={166} height={204} rx={8} fill="var(--card)" stroke="var(--cw-accent)" strokeWidth={1.5} />
            <text x={99} y={46} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontWeight: 700 }}>ALICE (Private)</text>
            <line x1={28} y1={56} x2={170} y2={56} stroke="var(--cw-hairline)" strokeWidth={1} />
            <text x={99} y={78} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>Secret exponent</text>
            <text x={99} y={98} textAnchor="middle" className="cw-svg-label" style={{ fill: "var(--foreground)", fontWeight: 700 }}>a = {aliceA}</text>
            <text x={99} y={124} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>Sends public share</text>
            <text x={99} y={142} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-accent)", fontWeight: 600 }}>A = 5{toSup(aliceA)} mod 23 = {dh.pubA}</text>
            <rect x={28} y={162} width={142} height={52} rx={6} fill="color-mix(in oklab, var(--cw-positive) 14%, var(--card))" stroke="var(--cw-positive)" strokeWidth={1.2} />
            <text x={99} y={181} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Bᵃ = {dh.pubB}{toSup(aliceA)} mod 23</text>
            <text x={99} y={202} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontWeight: 700, fontSize: 14 }}>Shared K = {dh.sharedA}</text>

            <rect x={458} y={24} width={166} height={204} rx={8} fill="var(--card)" stroke="var(--cw-contrast)" strokeWidth={1.5} />
            <text x={541} y={46} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontWeight: 700 }}>BOB (Private)</text>
            <line x1={470} y1={56} x2={612} y2={56} stroke="var(--cw-hairline)" strokeWidth={1} />
            <text x={541} y={78} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>Secret exponent</text>
            <text x={541} y={98} textAnchor="middle" className="cw-svg-label" style={{ fill: "var(--foreground)", fontWeight: 700 }}>b = {bobB}</text>
            <text x={541} y={124} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>Sends public share</text>
            <text x={541} y={142} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-contrast)", fontWeight: 600 }}>B = 5{toSup(bobB)} mod 23 = {dh.pubB}</text>
            <rect x={470} y={162} width={142} height={52} rx={6} fill="color-mix(in oklab, var(--cw-positive) 14%, var(--card))" stroke="var(--cw-positive)" strokeWidth={1.2} />
            <text x={541} y={181} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Aᵇ = {dh.pubA}{toSup(bobB)} mod 23</text>
            <text x={541} y={202} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontWeight: 700, fontSize: 14 }}>Shared K = {dh.sharedB}</text>
          </svg>
        ) : (
          <svg viewBox="0 0 640 256" className="cw-svg" role="img" aria-label="Elliptic curve over F_17 plotting all 18 points and scalar multiplication hops">
            {[0, 4, 8, 12, 16].map((t) => (
              <g key={`t-${t}`}>
                <line x1={gx(t)} x2={gx(t)} y1={gy(16)} y2={gy(0)} stroke="var(--cw-grid)" strokeWidth={1} />
                <line x1={gx(0)} x2={gx(16)} y1={gy(t)} y2={gy(t)} stroke="var(--cw-grid)" strokeWidth={1} />
                <text x={gx(t)} y={240} textAnchor="middle" className="cw-svg-tick">{t}</text>
                <text x={38} y={gy(t) + 4} textAnchor="end" className="cw-svg-tick">{t}</text>
              </g>
            ))}
            <rect x={gx(0)} y={gy(16)} width={240} height={192} fill="none" stroke="var(--cw-hairline)" strokeWidth={1} />
            <line x1={gx(0)} x2={gx(16)} y1={gy(8.5)} y2={gy(8.5)} stroke="var(--cw-axis)" strokeWidth={1} strokeDasharray="4 3" />
            <text x={gx(16) + 4} y={gy(8.5) + 3} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 9.5 }}>y=8.5</text>
            <text x={168} y={18} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>E(𝔽₁₇): 18 Affine Points + 𝒪 (order 19)</text>

            {ecc.pathSteps.slice(1).map((st) => st.prev && (
              <line key={`hop-${st.k}`} x1={gx(st.prev.x)} y1={gy(st.prev.y)} x2={gx(st.pt.x)} y2={gy(st.pt.y)} stroke={st.k === scalarK ? "var(--cw-accent)" : "var(--cw-axis)"} strokeWidth={st.k === scalarK ? 1.8 : 1} strokeOpacity={st.k === scalarK ? 0.85 : 0.32} />
            ))}

            {ecc.active.prev && ecc.active.reflected && (
              <g>
                <line x1={gx(ecc.active.prev.x)} y1={gy(ecc.active.prev.y)} x2={gx(ecc.active.reflected.x)} y2={gy(ecc.active.reflected.y)} stroke="var(--cw-contrast)" strokeWidth={1.6} strokeDasharray="4 3" />
                <line x1={gx(ecc.active.reflected.x)} y1={gy(ecc.active.reflected.y)} x2={gx(ecc.active.pt.x)} y2={gy(ecc.active.pt.y)} stroke="var(--cw-accent)" strokeWidth={1.8} />
                <circle cx={gx(ecc.active.reflected.x)} cy={gy(ecc.active.reflected.y)} r={4.5} fill="var(--card)" stroke="var(--cw-contrast)" strokeWidth={1.8} />
              </g>
            )}

            {ALL_EC_POINTS.map((p) => {
              const isG = p.x === EC_G.x && p.y === EC_G.y;
              const isCur = p.x === ecc.active.pt.x && p.y === ecc.active.pt.y;
              const isPrev = ecc.active.prev?.x === p.x && ecc.active.prev?.y === p.y;
              const fill = isCur ? "var(--cw-accent)" : isG ? "var(--cw-contrast)" : isPrev ? "var(--cw-accent-blue)" : "var(--card)";
              const stroke = isCur ? "var(--cw-accent)" : isG ? "var(--cw-contrast)" : "var(--foreground)";
              return <circle key={`p-${p.x}-${p.y}`} cx={gx(p.x)} cy={gy(p.y)} r={isCur ? 6 : isG || isPrev ? 5 : 3.4} fill={fill} stroke={stroke} strokeWidth={isCur || isG ? 1.8 : 1.1} />;
            })}

            <rect x={338} y={24} width={286} height={204} rx={8} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1.2} />
            <text x={354} y={46} className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontWeight: 700 }}>SCALAR MULTIPLICATION HOP</text>
            <text x={354} y={66} className="cw-svg-tick" style={{ fill: "var(--foreground)" }}>Generator G = (5, 1)  ·  Step k = {scalarK} / 18</text>
            <text x={354} y={85} className="cw-svg-tick" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>
              {ecc.active.prev ? (ecc.active.isDouble ? "Tangent double: [2]G = (5,1) + (5,1)" : `Chord: [${scalarK - 1}]G (${ecc.active.prev.x},${ecc.active.prev.y}) + G (5,1)`) : "Base point: [1]G = (5, 1)"}
            </text>
            <text x={354} y={104} className="cw-svg-tick" style={{ fill: "var(--cw-contrast)", fontWeight: 600, fontSize: 11 }}>
              {ecc.active.lambda !== null ? `Slope λ ≡ ${ecc.active.lambda} (mod 17) → R = (${ecc.active.reflected?.x}, ${ecc.active.reflected?.y})` : "Increase k to trace chord & reflection"}
            </text>
            <text x={354} y={124} className="cw-svg-label" style={{ fill: "var(--cw-accent)", fontWeight: 700, fontSize: 12.5 }}>
              Reflect: [{scalarK}]G = ({ecc.active.pt.x}, {ecc.active.pt.y})
            </text>

            <line x1={354} y1={138} x2={608} y2={138} stroke="var(--cw-hairline)" strokeWidth={1} />
            <text x={354} y={156} className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontWeight: 700 }}>ECDH SHARED SECRET (a={ecc.aIdx}, b={ecc.bIdx})</text>
            <text x={354} y={174} className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 11 }}>Alice A = [{ecc.aIdx}]G = ({ecc.pubA.x}, {ecc.pubA.y})</text>
            <text x={354} y={191} className="cw-svg-tick" style={{ fill: "var(--foreground)", fontSize: 11 }}>Bob B = [{ecc.bIdx}]G = ({ecc.pubB.x}, {ecc.pubB.y})</text>
            <text x={354} y={211} className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontWeight: 700 }}>Shared S = [{ecc.aIdx}]B = [{ecc.bIdx}]A = ({ecc.shared.x}, {ecc.shared.y})</text>
          </svg>
        )}
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">{tab === "dh" ? "Shared secret" : "Active curve point"}</span>
          <span className="cw-metric-v cw-positive">
            {tab === "dh" ? <CourseMath tex={`K = 5^{${aliceA * bobB}} \\equiv ${dh.sharedA} \\pmod{23}`} /> : <CourseMath tex={`[${scalarK}]G = (${ecc.active.pt.x},\\, ${ecc.active.pt.y})`} />}
          </span>
          <span className="cw-metric-k">{tab === "dh" ? <>Alice <CourseMath tex={`B^a = ${dh.sharedA}`} /> matches Bob <CourseMath tex={`A^b = ${dh.sharedB}`} /></> : "Verified: y² ≡ x³ + 2x + 2 (mod 17)"}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">{tab === "dh" ? "Eve's public view" : "Group law reflection"}</span>
          <span className="cw-metric-v cw-contrast">
            {tab === "dh" ? <CourseMath tex={`A = ${dh.pubA},\\; B = ${dh.pubB}`} /> : ecc.active.reflected ? <CourseMath tex={`\\lambda = ${ecc.active.lambda},\\; R = (${ecc.active.reflected.x},\\, ${ecc.active.reflected.y})`} /> : <CourseMath tex="G = (5,\, 1)" />}
          </span>
          <span className="cw-metric-k">{tab === "dh" ? <>A·B mod 23 = {dh.eveProd} (gives <CourseMath tex="g^{a+b}" />, not <CourseMath tex="g^{ab}" />)</> : "Reflected across y = 17/2 = 8.5"}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Hardness assumption</span>
          <span className="cw-metric-v cw-accent">{tab === "dh" ? "CDH / DLP in ℤₚ*" : "ECDLP in E(𝔽ₚ)"}</span>
          <span className="cw-metric-k">{tab === "dh" ? "2048-bit MODP ≈ 112-bit security" : "256-bit ECC ≈ 3072-bit RSA security"}</span>
        </div>
      </div>
    </div>
  );
}
