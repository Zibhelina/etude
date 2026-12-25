import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Terminal, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type AttackVisual = "xor-reuse" | "ecdsa-k" | "birthday" | "mitm-dh" | "cbc-oracle" | "pq-grover";
interface AttackChoice { id: string; label: string; correct: boolean }
interface SliderCfg { min: number; max: number; step: number; init: number; exact: number; unit: string; label: string }

interface AttackRound {
  mode: "choice" | "slider";
  visual: AttackVisual;
  title: string;
  promptMd: string;
  slider?: SliderCfg;
  choices?: readonly AttackChoice[];
  explanation: string;
}

const TAP = { minHeight: 44 };

const ATTACK_ROUNDS: readonly AttackRound[] = [
  {
    mode: "choice", visual: "xor-reuse", title: "Exploit #1 · Reused-Nonce XOR Crib Drag",
    promptMd: "Two single-byte secrets $P_1, P_2$ were encrypted under AES-CTR with the **exact same nonce**, producing $C_1 = \\text{0x9E}$ and $C_2 = \\text{0x98}$. You know the crib $P_1 = \\text{0x41}$ (ASCII `'A'`). Recover $P_2 = C_1 \\oplus C_2 \\oplus P_1$.",
    choices: [
      { id: "a", label: "0x47 (ASCII 'G')", correct: true },
      { id: "b", label: "0x46 (ASCII 'F')", correct: false },
      { id: "c", label: "0x43 (ASCII 'C')", correct: false },
      { id: "d", label: "0xDF (the raw keystream byte)", correct: false },
    ],
    explanation: "XORing the ciphertexts cancels the reused keystream: $C_1 \\oplus C_2 = \\text{0x9E} \\oplus \\text{0x98} = \\text{0x06}$. Then $P_2 = P_1 \\oplus \\text{0x06} = \\text{0x41} \\oplus \\text{0x06} = \\text{0x47}$ (`'G'`).",
  },
  {
    mode: "slider", visual: "ecdsa-k", title: "Exploit #2 · ECDSA Repeated Nonce Key Extraction",
    slider: { min: 1, max: 10, step: 1, init: 7, exact: 4, unit: "", label: "Candidate private key d (mod 11)" },
    promptMd: "A buggy hardware wallet signed $z_1 = 5$ and $z_2 = 2$ over order $q = 11$ with the **same nonce $k$**, outputting $(r=2, s_1=8)$ and $(r=2, s_2=7)$. Solve $k \\equiv (z_1-z_2)(s_1-s_2)^{-1}$ and dial the exact **private key $d \\pmod{11}$**.",
    explanation: "First recover $k \\equiv (5 - 2)(8 - 7)^{-1} = 3 \\pmod{11}$. Plugging into $r \\cdot d \\equiv s_1 k - z_1 \\pmod{11}$ gives $2d \\equiv 8\\cdot 3 - 5 = 19 \\equiv 8 \\pmod{11} \\implies d = 4$!",
  },
  {
    mode: "choice", visual: "birthday", title: "Exploit #3 · Birthday Collision Threshold",
    promptMd: "By the birthday paradox, finding *any* colliding pair $H(x) = H(x')$ on an $n$-bit hash costs roughly $2^{n/2}$ evaluations. What is the **minimum digest length $n$** required to guarantee at least **128 bits** of classical collision resistance?",
    choices: [
      { id: "a", label: "128 bits (2⁶⁴ collision work)", correct: false },
      { id: "b", label: "192 bits (2⁹⁶ collision work)", correct: false },
      { id: "c", label: "256 bits (2¹²⁸ collision work)", correct: true },
      { id: "d", label: "512 bits (minimum required for 128-bit collisions)", correct: false },
    ],
    explanation: "Setting $2^{n/2} \\ge 2^{128}$ requires $n \\ge 256$ bits. That is why 128-bit MD5 ($2^{64}$ bound) and 160-bit SHA-1 ($2^{80}$ bound) are broken in practice, while **SHA-256** delivers full 128-bit collision security.",
  },
  {
    mode: "choice", visual: "mitm-dh", title: "Exploit #4 · Active Diffie-Hellman MITM Mismatch",
    promptMd: "In raw Diffie-Hellman ($p=23, g=5$), Alice ($a=6$) sent $A=8$ and Bob ($b=15$) sent $B=19$, yet both received peer share $17$ and derived **different keys** ($K_A = 12$ vs $K_B = 15$, never honest $K = 2$). What happened and how do you defeat it?",
    choices: [
      { id: "a", label: "Passive Eve solved discrete log on A=8, shifting Alice's exponent to 12", correct: false },
      { id: "b", label: "Active Mallory substituted M=17 to both sides, splitting the channel into K_AM=12 and K_BM=15; authenticate shares via signatures/SAS", correct: true },
      { id: "c", label: "Generator g=5 only covers half of Z₂₃*, causing mismatched residues", correct: false },
      { id: "d", label: "Switching from mod 23 to 2048-bit DH stops MITM without signatures", correct: false },
    ],
    explanation: "Mallory picked $m = 7$, sent $M = 5^7 \\equiv 17 \\pmod{23}$ to both peers, and holds both $K_{AM} = 8^7 \\equiv 12$ and $K_{BM} = 19^7 \\equiv 15$. Larger primes never stop MITM — only **authenticating** public shares (TLS certs, Signal safety numbers) does.",
  },
  {
    mode: "choice", visual: "cbc-oracle", title: "Exploit #5 · CBC PKCS#7 Padding Oracle Byte Recovery",
    promptMd: "You hold CBC blocks $(C_1, C_2)$ with final previous-block byte $c_{16} = \\text{0x5A}$. Sweeping tampered $c'_{16}$ returns `200 OK` (valid `0x01` padding) at $c'_{16} = \\text{0x18}$. Recover the secret plaintext byte $p_{16} = c'_{16} \\oplus c_{16} \\oplus \\text{0x01}$.",
    choices: [
      { id: "a", label: "0x43 (ASCII 'C')", correct: true },
      { id: "b", label: "0x42 (ASCII 'B')", correct: false },
      { id: "c", label: "0x19 (intermediate decryption byte i₁₆)", correct: false },
      { id: "d", label: "0x5B (c₁₆ ⊕ 0x01)", correct: false },
    ],
    explanation: "Valid `0x01` padding reveals intermediate byte $i_{16} = c'_{16} \\oplus \\text{0x01} = \\text{0x18} \\oplus \\text{0x01} = \\text{0x19}$. XORing with original $c_{16} = \\text{0x5A}$ yields $p_{16} = \\text{0x19} \\oplus \\text{0x5A} = \\text{0x43}$ (`'C'`) without knowing the AES key!",
  },
  {
    mode: "slider", visual: "pq-grover", title: "Exploit #6 · Shor vs. Grover Post-Quantum Security",
    slider: { min: 0, max: 256, step: 16, init: 64, exact: 128, unit: " bits", label: "Post-quantum AES-256 bit security" },
    promptMd: "A fault-tolerant quantum computer breaks **RSA-2048** and **X25519** in polynomial time via **Shor's algorithm**. Under **Grover's algorithm** (quadratic search speedup), set the dial to the **effective post-quantum bit security** remaining for **AES-256**.",
    explanation: "Shor's period-finding destroys factoring and discrete-log public-key crypto (requiring lattice KEMs like ML-KEM), whereas Grover's unstructured search only takes square-root steps: $\\sqrt{2^{256}} = 2^{128}$, leaving **AES-256** securely at **128-bit** post-quantum strength!",
  },
];

function AttackStageSvg({ round, guess, submitted }: { round: AttackRound; guess: number; submitted: { correct: boolean } | null }) {
  if (round.visual === "xor-reuse") {
    const rows = [
      { lbl: "C₁ (0x9E)", bits: "10011110", col: "var(--foreground)" },
      { lbl: "C₂ (0x98)", bits: "10011000", col: "var(--foreground)" },
      { lbl: "C₁⊕C₂ (0x06)", bits: "00000110", col: "var(--cb-amber)" },
      { lbl: "P₁ ('A' 0x41)", bits: "01000001", col: "var(--cb-teal)" },
      { lbl: submitted ? "P₂ ('G' 0x47)" : "P₂ = ?", bits: submitted ? "01000111" : "????????", col: submitted ? "var(--cb-sage)" : "var(--muted-foreground)" },
    ];
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 166" role="img" aria-label="Bitwise XOR crib drag table for reused CTR nonce">
        {rows.map((r, ri) => (
          <g key={r.lbl}>
            <text x={122} y={31 + ri * 30} textAnchor="end" fontSize="11.5" fontFamily="var(--font-mono)" fontWeight={600} style={{ fill: r.col }}>{r.lbl}</text>
            {r.bits.split("").map((bit, bi) => {
              const diff = bi === 5 || bi === 6;
              return (
                <g key={bi}>
                  <rect x={138 + bi * 46} y={14 + ri * 30} width={38} height={24} rx={4} fill={diff ? "color-mix(in oklab, var(--cb-amber) 14%, var(--card))" : "var(--card)"} stroke={diff ? "var(--cb-amber)" : "var(--border)"} strokeWidth={diff ? 1.3 : 1} />
                  <text x={157 + bi * 46} y={30 + ri * 30} textAnchor="middle" fontSize="12" fontFamily="var(--font-mono)" fontWeight={diff ? 700 : 500} style={{ fill: r.col }}>{bit}</text>
                </g>
              );
            })}
          </g>
        ))}
      </svg>
    );
  }

  if (round.visual === "ecdsa-k") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 166" role="img" aria-label="ECDSA repeated nonce signature pair and private key dial">
        {[{ x: 16, n: 1, z: 5, s: 8 }, { x: 298, n: 2, z: 2, s: 7 }].map((c) => (
          <g key={c.n}>
            <rect x={c.x} y={14} width={226} height={58} rx={6} fill="var(--card)" stroke="var(--border)" strokeWidth={1.2} />
            <text x={c.x + 12} y={35} fontSize="11.5" fontWeight={700} style={{ fill: "var(--cb-teal)" }}>Signature #{c.n} (q = 11)</text>
            <text x={c.x + 12} y={55} fontSize="12" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>z{c.n === 1 ? "₁" : "₂"} = {c.z} · r = 2 · s{c.n === 1 ? "₁" : "₂"} = {c.s}</text>
          </g>
        ))}
        <line x1={242} y1={43} x2={298} y2={43} stroke="var(--cb-rose)" strokeWidth={1.8} />
        <rect x={247} y={32} width={46} height={22} rx={4} fill="var(--card)" stroke="var(--cb-rose)" strokeWidth={1.2} />
        <text x={270} y={47} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>r=2!</text>

        <text x={16} y={96} fontSize="11" fontWeight={600} style={{ fill: "var(--muted-foreground)" }}>
          {submitted ? "Recovered: k = (5−2)/(8−7) = 3, then 2d ≡ 8·3−5 ≡ 8 (mod 11) ⇒ d = 4" : "Dial candidate private key d ∈ {1…10} mod 11:"}
        </text>
        {Array.from({ length: 10 }, (_, i) => {
          const val = i + 1;
          const isGuess = val === guess;
          const isExact = Boolean(submitted) && val === 4;
          const stroke = isExact ? "var(--cb-sage)" : isGuess ? (submitted ? "var(--cb-rose)" : "var(--cb-teal)") : "var(--border)";
          const fill = isExact || isGuess ? `color-mix(in oklab, ${stroke} 15%, var(--card))` : "var(--card)";
          return (
            <g key={val}>
              <rect x={16 + i * 51} y={108} width={44} height={42} rx={6} fill={fill} stroke={stroke} strokeWidth={isGuess || isExact ? 1.8 : 1} />
              <text x={38 + i * 51} y={134} textAnchor="middle" fontSize="13.5" fontFamily="var(--font-mono)" fontWeight={isGuess || isExact ? 700 : 500} style={{ fill: isGuess || isExact ? stroke : "var(--foreground)" }}>{val}</text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (round.visual === "birthday") {
    const bars = [
      { name: "MD5 (128-bit)", work: 64, tag: "2⁶⁴ (broken)", col: "var(--cb-rose)" },
      { name: "SHA-1 (160-bit)", work: 80, tag: "2⁸⁰ (broken)", col: "var(--cb-amber)" },
      { name: submitted ? "SHA-256 (256-bit)" : "Target (? bits)", work: 128, tag: submitted ? "2¹²⁸ (safe)" : "≥ 2¹²⁸ target", col: "var(--cb-teal)" },
    ];
    const bx = (bits: number) => 144 + (bits / 160) * 256;
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 164" role="img" aria-label="Birthday bound collision work comparison across hash digest lengths">
        <line x1={bx(128)} x2={bx(128)} y1={22} y2={146} stroke="var(--cb-sage)" strokeWidth={1.5} strokeDasharray="4 3" />
        <text x={bx(128)} y={15} textAnchor="middle" fontSize="10.5" fontWeight={700} style={{ fill: "var(--cb-sage)" }}>128-bit safety line</text>
        {bars.map((b, i) => {
          const [y, w] = [32 + i * 38, bx(b.work) - 144];
          return (
            <g key={b.name}>
              <text x={134} y={y + 16} textAnchor="end" fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>{b.name}</text>
              <rect x={144} y={y} width={256} height={24} rx={4} fill="var(--card)" stroke="var(--border)" strokeWidth={1} />
              <rect x={144} y={y} width={w} height={24} rx={4} fill={`color-mix(in oklab, ${b.col} 26%, var(--card))`} stroke={b.col} strokeWidth={1.4} />
              <text x={410} y={y + 16} fontSize="11" fontFamily="var(--font-mono)" fontWeight={600} style={{ fill: b.col }}>{b.tag}</text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (round.visual === "mitm-dh") {
    const peers = [
      { x: 14, name: "ALICE (a=6)", sent: "Sent A = 8", key: "K_A = 12", col: "var(--cb-teal)" },
      { x: 406, name: "BOB (b=15)", sent: "Sent B = 19", key: "K_B = 15", col: "var(--cb-amber)" },
    ];
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 164" role="img" aria-label="Active Man-in-the-Middle Diffie-Hellman interception diagram">
        <line x1={134} y1={52} x2={208} y2={52} stroke="var(--cb-teal)" strokeWidth={1.8} />
        <line x1={208} y1={96} x2={134} y2={96} stroke="var(--cb-rose)" strokeWidth={1.8} />
        <line x1={332} y1={52} x2={406} y2={52} stroke="var(--cb-rose)" strokeWidth={1.8} />
        <line x1={406} y1={96} x2={332} y2={96} stroke="var(--cb-amber)" strokeWidth={1.8} />
        <text x={171} y={45} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--cb-teal)" }}>A=8 →</text>
        <text x={171} y={111} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>← M=17</text>
        <text x={369} y={45} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>M=17 →</text>
        <text x={369} y={111} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--cb-amber)" }}>← B=19</text>

        {peers.map((p) => (
          <g key={p.name}>
            <rect x={p.x} y={24} width={120} height={116} rx={8} fill="var(--card)" stroke={p.col} strokeWidth={1.4} />
            <text x={p.x + 60} y={46} textAnchor="middle" fontSize="12" fontWeight={700} style={{ fill: p.col }}>{p.name}</text>
            <text x={p.x + 60} y={70} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>{p.sent}</text>
            <text x={p.x + 60} y={90} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>Got 17</text>
            <text x={p.x + 60} y={122} textAnchor="middle" fontSize="12" fontFamily="var(--font-mono)" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>{p.key}</text>
          </g>
        ))}

        <rect x={208} y={18} width={124} height={128} rx={8} fill="color-mix(in oklab, var(--cb-rose) 12%, var(--card))" stroke="var(--cb-rose)" strokeWidth={1.6} />
        <text x={270} y={40} textAnchor="middle" fontSize="11.5" fontWeight={700} style={{ fill: "var(--cb-rose)" }}>INTERCEPTOR</text>
        <text x={270} y={62} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>m = 7, M = 17</text>
        <text x={270} y={90} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>K_AM = 12</text>
        <text x={270} y={110} textAnchor="middle" fontSize="11" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>K_BM = 15</text>
        <text x={270} y={132} textAnchor="middle" fontSize="10" style={{ fill: "var(--cb-rose)" }}>Decrypts &amp; relays</text>
      </svg>
    );
  }

  if (round.visual === "cbc-oracle") {
    return (
      <svg className="cb-game-svg" viewBox="0 0 540 164" role="img" aria-label="CBC PKCS7 padding oracle decryption byte recovery flow">
        <line x1={120} y1={46} x2={176} y2={46} stroke="var(--cb-teal)" strokeWidth={1.6} />
        <line x1={148} y1={46} x2={148} y2={116} stroke="var(--cb-amber)" strokeWidth={1.6} strokeDasharray="4 3" />
        <line x1={148} y1={116} x2={176} y2={116} stroke="var(--cb-amber)" strokeWidth={1.6} />
        <line x1={284} y1={46} x2={342} y2={46} stroke="var(--cb-teal)" strokeWidth={1.6} />
        <line x1={284} y1={116} x2={342} y2={116} stroke="var(--cb-amber)" strokeWidth={1.6} />
        <circle cx={148} cy={46} r={3.5} fill="var(--card)" stroke="var(--foreground)" strokeWidth={1.4} />

        <rect x={16} y={24} width={104} height={44} rx={6} fill="var(--card)" stroke="var(--border)" strokeWidth={1.2} />
        <text x={68} y={44} textAnchor="middle" fontSize="11.5" fontWeight={700} style={{ fill: "var(--foreground)" }}>C₂ → D_K</text>
        <text x={68} y={60} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--muted-foreground)" }}>fixed byte i₁₆</text>

        <rect x={176} y={24} width={108} height={44} rx={6} fill="var(--card)" stroke="var(--cb-teal)" strokeWidth={1.4} />
        <text x={230} y={43} textAnchor="middle" fontSize="11" fontWeight={700} style={{ fill: "var(--cb-teal)" }}>Tamper c'₁₆=0x18</text>
        <text x={230} y={59} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>i₁₆ ⊕ 0x18 = 0x01</text>

        <rect x={342} y={24} width={182} height={44} rx={6} fill="color-mix(in oklab, var(--cb-sage) 13%, var(--card))" stroke="var(--cb-sage)" strokeWidth={1.4} />
        <text x={433} y={43} textAnchor="middle" fontSize="11.5" fontWeight={700} style={{ fill: "var(--cb-sage)" }}>Oracle: 200 OK (pad 0x01)</text>
        <text x={433} y={59} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>⇒ i₁₆ = 0x18 ⊕ 0x01 = 0x19</text>

        <rect x={176} y={94} width={108} height={44} rx={6} fill="var(--card)" stroke="var(--cb-amber)" strokeWidth={1.4} />
        <text x={230} y={113} textAnchor="middle" fontSize="11" fontWeight={700} style={{ fill: "var(--cb-amber)" }}>Real c₁₆ = 0x5A</text>
        <text x={230} y={129} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>p₁₆ = i₁₆ ⊕ c₁₆</text>

        <rect x={342} y={94} width={182} height={44} rx={6} fill={submitted ? "color-mix(in oklab, var(--cb-teal) 14%, var(--card))" : "var(--card)"} stroke={submitted ? "var(--cb-teal)" : "var(--border)"} strokeWidth={1.4} />
        <text x={433} y={113} textAnchor="middle" fontSize="11.5" fontWeight={700} style={{ fill: submitted ? "var(--cb-teal)" : "var(--muted-foreground)" }}>
          {submitted ? "Recovered p₁₆ = 0x43 ('C')" : "Solve p₁₆ = 0x19 ⊕ 0x5A"}
        </text>
        <text x={433} y={129} textAnchor="middle" fontSize="10.5" fontFamily="var(--font-mono)" style={{ fill: "var(--foreground)" }}>
          {submitted ? "00011001 ⊕ 01011010 = 01000011" : "≤ 256 queries per byte"}
        </text>
      </svg>
    );
  }

  const barW = (bits: number) => (bits / 256) * 224;
  const rows = [
    { name: "RSA-2048", classic: 112, pq: 0, note: "Shor → 0 bits (broken)", col: "var(--cb-rose)" },
    { name: "X25519 ECC", classic: 128, pq: 0, note: "Shor → 0 bits (broken)", col: "var(--cb-rose)" },
    { name: "AES-256", classic: 256, pq: submitted ? 128 : guess, note: submitted ? "Grover → 128 bits (safe)" : `Your dial: ${guess} bits`, col: submitted ? "var(--cb-sage)" : "var(--cb-teal)" },
  ];
  return (
    <svg className="cb-game-svg" viewBox="0 0 540 164" role="img" aria-label="Classical versus post-quantum bit security for RSA, X25519, and AES-256">
      <text x={122} y={16} fontSize="10.5" style={{ fill: "var(--muted-foreground)" }}>Dashed: classical bits · Solid: post-quantum bits</text>
      {rows.map((r, i) => {
        const y = 28 + i * 42;
        return (
          <g key={r.name}>
            <text x={112} y={y + 18} textAnchor="end" fontSize="11.5" fontWeight={600} style={{ fill: "var(--foreground)" }}>{r.name}</text>
            <rect x={122} y={y} width={barW(r.classic)} height={26} rx={4} fill="var(--card)" stroke="var(--border)" strokeWidth={1} strokeDasharray="3 2" />
            {r.pq > 0 && <rect x={122} y={y} width={barW(r.pq)} height={26} rx={4} fill={`color-mix(in oklab, ${r.col} 28%, var(--card))`} stroke={r.col} strokeWidth={1.6} />}
            <text x={358} y={y + 17} fontSize="10.5" fontFamily="var(--font-mono)" fontWeight={600} style={{ fill: r.col }}>{r.note}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function CryAttackLabGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [guess, setGuess] = useState(ATTACK_ROUNDS[0].slider?.init ?? 0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const round = ATTACK_ROUNDS[roundIdx];
  const maxScore = ATTACK_ROUNDS.length;
  const sl = round.slider;

  useEffect(() => {
    setGuess(round.slider?.init ?? 0);
    setPickedId(null);
    setSubmitted(null);
  }, [roundIdx, round]);

  const recordAnswer = (ok: boolean) => { setSubmitted({ correct: ok }); setScore((s) => (ok ? s + 1 : s)); setStreak((st) => (ok ? st + 1 : 0)); };
  const submitSlider = () => { if (sl && !submitted) recordAnswer(guess === sl.exact); };
  const submitChoice = (ch: AttackChoice) => { if (!submitted) { setPickedId(ch.id); recordAnswer(ch.correct); } };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) { setDone(true); onComplete(gameId, score, maxScore); }
    else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => {
    setRoundIdx(0); setScore(0); setStreak(0);
    setGuess(ATTACK_ROUNDS[0].slider?.init ?? 0);
    setPickedId(null); setSubmitted(null); setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Terminal size={13} aria-hidden /><span>Cryptography Mini-Game · Attack Lab</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Exploit {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest} onRestart={handleRestart}
          summary="You broke two-time pad CTR, extracted an ECDSA private key from repeated k, sized birthday-safe hashes, caught DH MITM, exploited a CBC padding oracle, and bounded Grover's quantum speedup."
        />
      ) : (
        <>
          <div className="cb-game-stage"><AttackStageSvg round={round} guess={guess} submitted={submitted} /></div>
          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          {sl ? (
            <div className="cb-game-controls">
              <div className="cb-game-slider-row">
                <button type="button" className="cb-step-btn" style={TAP} disabled={Boolean(submitted) || guess <= sl.min} aria-label="Decrease value" onClick={() => setGuess((v) => Math.max(sl.min, v - sl.step))}>−</button>
                <input type="range" className="cb-game-slider" style={TAP} min={sl.min} max={sl.max} step={sl.step} value={guess} disabled={Boolean(submitted)} aria-label={sl.label} onChange={(e) => setGuess(Number(e.target.value))} />
                <button type="button" className="cb-step-btn" style={TAP} disabled={Boolean(submitted) || guess >= sl.max} aria-label="Increase value" onClick={() => setGuess((v) => Math.min(sl.max, v + sl.step))}>+</button>
                <span className="cb-game-readout">{guess}{sl.unit}</span>
              </div>
              {!submitted && (
                <div><button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={submitSlider}>Submit Exploit Value</button></div>
              )}
            </div>
          ) : (
            <div className="cb-ex-options" role="group" aria-label="Cryptanalysis answer choices">
              {(round.choices ?? []).map((ch, idx) => {
                const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
                return (
                  <button key={ch.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => submitChoice(ch)}>
                    <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                    <span className="cb-ex-option-body">{ch.label}</span>
                    {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                    {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                  </button>
                );
              })}
            </div>
          )}

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{round.explanation}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Exploit"}</span>
                  <ArrowRight size={14} aria-hidden />
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
