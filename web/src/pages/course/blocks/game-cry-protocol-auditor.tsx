import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, ShieldAlert, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface AuditChoice {
  id: string;
  label: string;
  correct: boolean;
}

interface AuditCase {
  id: string;
  title: string;
  file: string;
  surface: string;
  vulnLine: number; // 1-indexed
  code: readonly string[];
  fixLine: string;
  promptMd: string;
  choices: readonly AuditChoice[];
  explanation: string;
}

const TAP = { minHeight: 44 };

const AUDIT_CASES: readonly AuditCase[] = [
  {
    id: "ecb-leak",
    title: "Audit #1 · Encrypted Medical Scan Tiles",
    file: "vault_media.py",
    surface: "Symmetric Block Cipher",
    vulnLine: 3,
    code: [
      "def encrypt_scan(key: bytes, pixels: bytes) -> bytes:",
      "    padded = pkcs7_pad(pixels, 16)",
      "    cipher = AES.new(key, AES.MODE_ECB)",
      "    return cipher.encrypt(padded)",
    ],
    fixLine: "Use AES-GCM or ChaCha20-Poly1305 with a fresh random 96-bit nonce.",
    promptMd: "This backend encrypts uncompressed $256 \\times 256$ grayscale scans using **AES-256**. What is the fatal cryptographic flaw?",
    choices: [
      { id: "a", label: "ECB encrypts identical 16-byte blocks identically, leaking visual silhouettes and structure", correct: true },
      { id: "b", label: "PKCS#7 padding reduces AES-256 entropy to 128 bits", correct: false },
      { id: "c", label: "AES block size of 16 bytes cannot encrypt images larger than 64 KB", correct: false },
      { id: "d", label: "ECB requires a 32-byte IV that is missing from the return value", correct: false },
    ],
    explanation: "**ECB mode is deterministic and stateless** ($C_i = E_K(P_i)$): every identical 16-byte background or tissue tile maps to the exact same ciphertext block, leaking the image outline without ever breaking AES. It also provides zero integrity protection.",
  },
  {
    id: "nonce-reuse",
    title: "Audit #2 · Firmware Release Signer",
    file: "release_signer.py",
    surface: "Digital Signatures (ECDSA)",
    vulnLine: 2,
    code: [
      "def sign_builds(priv_d: int, h1: int, h2: int):",
      "    k = int.from_bytes(sha256(b'release-v1' + device_id).digest(), 'big') % q",
      "    sig1 = ecdsa_sign_with_k(priv_d, h1, k)",
      "    sig2 = ecdsa_sign_with_k(priv_d, h2, k)",
      "    return sig1, sig2",
    ],
    fixLine: "Generate unique per-message k via RFC 6979 HMAC-DRBG(priv_d, msg) or use Ed25519.",
    promptMd: "The release pipeline signs two firmware hashes `h1` and `h2` inside one batch. Why does this immediately expose the **signing private key**?",
    choices: [
      { id: "a", label: "SHA-256 digests cannot be reduced modulo subgroup order q", correct: false },
      { id: "b", label: "Reusing nonce k yields identical r, letting anyone solve k and extract private key d in 2 equations", correct: true },
      { id: "c", label: "Signing two messages in one function leaks device_id via memory cache", correct: false },
      { id: "d", label: "ECDSA requires encrypting the signature with AES-GCM before returning", correct: false },
    ],
    explanation: "Identical $k$ yields identical $r = ([k]G)_x$. From $(r, s_1)$ and $(r, s_2)$, anyone computes $k \\equiv (h_1 - h_2)(s_1 - s_2)^{-1} \\pmod q$ and extracts $d \\equiv r^{-1}(s_1 k - h_1) \\pmod q$ (just like the PlayStation 3 ECDSA break — and nonce reuse similarly destroys AES-GCM via the Forbidden Attack).",
  },
  {
    id: "unauth-dh",
    title: "Audit #3 · Peer-to-Peer Session Handshake",
    file: "kex_handshake.ts",
    surface: "Key Exchange Protocol",
    vulnLine: 4,
    code: [
      "const a = randomScalar();",
      "const A = modPow(G, a, P);",
      "await net.send({ pub: A });",
      "const { pub: B } = await net.recv(); // raw untrusted wire value",
      "const sessionKey = hkdfSha256(modPow(B, a, P), 'chat-v1');",
    ],
    fixLine: "Sign ephemeral shares with verified identity keys (TLS 1.3 cert / Signal X3DH).",
    promptMd: "Alice and Bob negotiate a 2048-bit ephemeral Diffie-Hellman key over public Wi-Fi using this code. Which active attack breaks confidentiality completely?",
    choices: [
      { id: "a", label: "HKDF cannot derive symmetric keys from modular Diffie-Hellman outputs", correct: false },
      { id: "b", label: "Passive Eve multiplies A·B mod P to recover the shared secret gᵃᵇ", correct: false },
      { id: "c", label: "Active Man-in-the-Middle: Mallory substitutes her own M = gᵐ to both peers and decrypts all traffic", correct: true },
      { id: "d", label: "Ephemeral scalars break Forward Secrecy compared to static server keys", correct: false },
    ],
    explanation: "**Unauthenticated Diffie-Hellman** binds public shares to nobody. Mallory intercepts `A` and `B`, sends `M = g^m` to both Alice and Bob, negotiates $K_{AM}$ with Alice and $K_{BM}$ with Bob, and silently reads or alters every packet.",
  },
  {
    id: "length-ext",
    title: "Audit #4 · Signed Query-String API Token",
    file: "api_token.py",
    surface: "Message Authentication",
    vulnLine: 2,
    code: [
      "def issue_token(query: str) -> str:",
      "    sig = hashlib.sha256(SECRET_KEY + query.encode()).hexdigest()",
      "    return f'{query}&sig={sig}'",
      "// Example: 'user=alice&role=viewer&sig=8c4f...'",
    ],
    fixLine: "Use hmac.new(SECRET_KEY, query.encode(), hashlib.sha256) or keyed BLAKE3.",
    promptMd: "An attacker captures a valid token for `user=alice&role=viewer` and knows `len(SECRET_KEY) = 32`. How can they forge `&role=admin` without `SECRET_KEY`?",
    choices: [
      { id: "a", label: "Merkle-Damgård length extension: seed SHA-256 with sig and hash '&role=admin' after padding", correct: true },
      { id: "b", label: "Find a SHA-256 preimage of sig in 2³² operations", correct: false },
      { id: "c", label: "Swap '&role=viewer' bytes in place because SHA-256 is XOR-homomorphic", correct: false },
      { id: "d", label: "Truncate the hex digest to 8 bytes so collisions occur in 2¹⁶ queries", correct: false },
    ],
    explanation: "SHA-256 outputs its full internal Merkle-Damgård chaining state directly. Given `H(K || m)` and `len(K || m)`, an attacker initializes SHA-256 at `sig` and appends `pad || '&role=admin'` to produce a 100% valid digest — completely defeated by nested **HMAC** or sponge hashes (SHA-3/BLAKE3).",
  },
  {
    id: "timing-mac",
    title: "Audit #5 · Webhook HMAC Verification",
    file: "webhook_auth.ts",
    surface: "Side-Channel Resistance",
    vulnLine: 3,
    code: [
      "function verifyWebhook(body: Uint8Array, gotMac: Uint8Array): boolean {",
      "  const expected = hmacSha256(WEBHOOK_SECRET, body);",
      "  for (let i = 0; i < expected.length; i++) {",
      "    if (gotMac[i] !== expected[i]) return false;",
      "  }",
      "  return true;",
      "}",
    ],
    fixLine: "Use constant-time comparison: crypto.timingSafeEqual(gotMac, expected).",
    promptMd: "The developer properly switched to **HMAC-SHA256**, yet an attacker still forges a valid 32-byte webhook MAC in under $10{,}000$ requests. Why?",
    choices: [
      { id: "a", label: "HMAC-SHA256 is vulnerable to length-extension attacks on JSON bodies", correct: false },
      { id: "b", label: "Comparing 32 bytes leaks WEBHOOK_SECRET directly via integer overflow", correct: false },
      { id: "c", label: "Early-return byte loop creates a timing oracle, letting attackers forge the MAC one byte at a time", correct: true },
      { id: "d", label: "Uint8Array indexing runs in reverse endianness on ARM servers", correct: false },
    ],
    explanation: "Returning on the first mismatch takes slightly longer each time prefix bytes match. Measuring response latency lets an attacker guess byte $0$, then byte $1$, up to byte $31$ in at most $32 \\times 256 = 8{,}192$ queries instead of $2^{256}$! Constant-time XOR-folding (`timingSafeEqual`) visits every byte unconditionally.",
  },
  {
    id: "textbook-rsa",
    title: "Audit #6 · Encrypted Wire Transfer Amount",
    file: "wire_transfer.py",
    surface: "Public-Key Encryption (RSA)",
    vulnLine: 2,
    code: [
      "def encrypt_amount(amount_cents: int, pub_e: int, pub_N: int) -> int:",
      "    return pow(amount_cents, pub_e, pub_N)",
      "// Wire carries c = m^e mod N; bank decrypts m = c^d mod N",
    ],
    fixLine: "Use randomized RSA-OAEP padding (or hybrid ECDHE + AES-GCM).",
    promptMd: "A client encrypts a $\\$100$ wire amount with **raw textbook RSA** (no padding). What can an active attacker do to ciphertext $c$ in transit without the private key?",
    choices: [
      { id: "a", label: "Factor the 2048-bit modulus N immediately from a single ciphertext c", correct: false },
      { id: "b", label: "Multiply c by 2ᵉ mod N to silently double the decrypted wire amount to $200 (malleability)", correct: true },
      { id: "c", label: "Recover the bank's private exponent d by computing gcd(c, e)", correct: false },
      { id: "d", label: "Cause a CBC padding-oracle leak by flipping the final byte of c", correct: false },
    ],
    explanation: "Textbook RSA is **multiplicatively homomorphic**: $(2^e \\bmod N) \\cdot c \\equiv (2^e m^e) = (2m)^e \\pmod N$, so decrypting yields $2m$! It is also deterministic, allowing dictionary tests on small amounts. **RSA-OAEP** adds random masking and integrity structure to destroy malleability.",
  },
];

export function CryProtocolAuditorGame({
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
  const [streak, setStreak] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const item = AUDIT_CASES[roundIdx];
  const maxScore = AUDIT_CASES.length;

  useEffect(() => {
    setPickedId(null);
    setSubmitted(null);
  }, [roundIdx]);

  const handlePick = (ch: AuditChoice) => {
    if (submitted) return;
    setPickedId(ch.id);
    setSubmitted({ correct: ch.correct });
    setScore((s) => (ch.correct ? s + 1 : s));
    setStreak((st) => (ch.correct ? st + 1 : 0));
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
    setStreak(0);
    setPickedId(null);
    setSubmitted(null);
    setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><ShieldAlert size={13} aria-hidden /><span>Cryptography Mini-Game · Protocol Auditor</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Audit {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest} onRestart={handleRestart}
          summary="You audited ECB leakage, ECDSA nonce reuse, unauthenticated DH MITM, Merkle-Damgård length extension, MAC timing oracles, and textbook RSA malleability."
        />
      ) : (
        <>
          <div className="cb-game-stage">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, paddingBottom: 8, marginBottom: 8, borderBottom: "1px solid var(--et-hairline)" }}>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 12.5, fontWeight: 600, color: "var(--foreground)" }}>
                {item.title} · <span style={{ color: "var(--cb-teal)" }}>{item.file}</span>
              </span>
              <span className={`cb-pill ${submitted ? "cb-pill-warn" : ""}`}>
                {submitted ? `Flaw on line ${item.vulnLine}` : item.surface}
              </span>
            </div>

            <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
              <pre style={{ margin: 0, fontFamily: "var(--font-mono)", fontSize: 12.5, lineHeight: 1.65, color: "var(--foreground)" }}>
                {item.code.map((line, i) => {
                  const lineNo = i + 1;
                  const isVuln = Boolean(submitted) && lineNo === item.vulnLine;
                  return (
                    <div
                      key={lineNo}
                      style={{
                        display: "flex",
                        gap: 12,
                        padding: "2px 8px",
                        borderRadius: 4,
                        background: isVuln ? "var(--cb-rose-soft)" : "transparent",
                        color: isVuln ? "var(--cb-rose)" : "var(--foreground)",
                        fontWeight: isVuln ? 600 : 400,
                      }}
                    >
                      <span style={{ minWidth: 18, textAlign: "right", color: isVuln ? "var(--cb-rose)" : "var(--muted-foreground)", userSelect: "none" }}>{lineNo}</span>
                      <span style={{ whiteSpace: "pre" }}>{line}</span>
                    </div>
                  );
                })}
              </pre>
            </div>

            {submitted && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid var(--et-hairline)", fontSize: 12.5, color: "var(--cb-sage)", fontWeight: 550 }}>
                Safe fix: <span style={{ color: "var(--foreground)", fontWeight: 450 }}>{item.fixLine}</span>
              </div>
            )}
          </div>

          <div className="cb-game-prompt"><Markdown className="cb-md">{item.promptMd}</Markdown></div>

          <div className="cb-ex-options" role="group" aria-label="Security audit diagnosis choices">
            {item.choices.map((ch, idx) => {
              const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
              return (
                <button key={ch.id} type="button" className="cb-ex-option" style={TAP} data-state={state} disabled={Boolean(submitted)} onClick={() => handlePick(ch)}>
                  <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                  <span className="cb-ex-option-body">{ch.label}</span>
                  {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                  {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                </button>
              );
            })}
          </div>

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body">
                  <Markdown className="cb-md cb-md-inline">{item.explanation}</Markdown>
                </div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Audit Score" : "Next Audit Snippet"}</span>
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
