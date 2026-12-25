import { useEffect, useState } from "react";
import { Lock, Pause, Play, RotateCcw, ShieldAlert, ShieldCheck, SkipBack, SkipForward } from "lucide-react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

type SecurityMode = "honest" | "mitm-ecdhe" | "mitm-aead";

interface TlsStepInfo {
  step: number;
  y: number;
  dir: "c2s" | "s2c" | "local-c" | "bi";
  label: string;
  encrypted: boolean;
  keyState: string;
  phase: string;
  honestNote: string;
}

const STEPS: TlsStepInfo[] = [
  {
    step: 0,
    y: 68,
    dir: "c2s",
    label: "ClientHello + key_share(A = gᵃ)",
    encrypted: false,
    keyState: "Ephemeral a generated",
    phase: "Flight 1 · 0.0 RTT",
    honestNote: "Alice picks fresh X25519 private scalar a, sends public share A = gᵃ, cipher suite TLS_AES_256_GCM_SHA384, and random nonce Nc in plaintext.",
  },
  {
    step: 1,
    y: 106,
    dir: "s2c",
    label: "ServerHello + key_share(B = gᵇ)",
    encrypted: false,
    keyState: "K = gᵃᵇ → Handshake Keys",
    phase: "Flight 1 · 0.5 RTT",
    honestNote: "Server picks ephemeral b, computes shared secret K = Aᵇ = gᵃᵇ, and runs HKDF-Extract/Expand with transcript hash H(CH||SH) to derive Handshake Traffic Keys immediately.",
  },
  {
    step: 2,
    y: 144,
    dir: "s2c",
    label: "{Certificate, CertVerify(σ), Finished}",
    encrypted: true,
    keyState: "Handshake AEAD active",
    phase: "Flight 1 · Same RTT",
    honestNote: "Still inside the first server flight, Server encrypts its X.509 cert chain (bank.example), signs SHA-384 transcript hash H(CH||SH||Cert) with its ECDSA key, and appends HMAC Finished.",
  },
  {
    step: 3,
    y: 182,
    dir: "local-c",
    label: "Verify CA + CertVerify(σ) → HKDF App Keys",
    encrypted: true,
    keyState: "App Traffic Keys derived",
    phase: "Server Auth · 1.0 RTT",
    honestNote: "Alice derives K = Bᵃ = gᵃᵇ, verifies bank.example's CA chain and CertVerify signature over her exact handshake transcript, and derives Application Traffic Keys via HKDF.",
  },
  {
    step: 4,
    y: 220,
    dir: "c2s",
    label: "{Finished} + {HTTP GET /account}",
    encrypted: true,
    keyState: "AES-256-GCM (nonce=0)",
    phase: "1-RTT Data Sent",
    honestNote: "Handshake completes in strictly 1 RTT! Alice pipelines Client Finished together with her first AES-256-GCM authenticated encrypted HTTP request.",
  },
  {
    step: 5,
    y: 258,
    dir: "bi",
    label: "{HTTP 200 OK} · Ephemeral (a, b) Wiped",
    encrypted: true,
    keyState: "Forward Secrecy Locked",
    phase: "Encrypted Stream",
    honestNote: "Bidirectional AEAD records protect confidentiality and integrity with per-record nonces. Both endpoints wipe ephemeral (a, b) so future private-key theft cannot decrypt recorded traffic.",
  },
];

function arrowHead(x: number, y: number, pointsRight: boolean): string {
  const s = pointsRight ? -1 : 1;
  return `${x},${y} ${x + s * 8},${y - 4.5} ${x + s * 8},${y + 4.5}`;
}

export function NetTlsHandshakeLabWidget({ config }: WidgetProps) {
  const initStep = typeof config?.defaultStep === "number" ? clamp(config.defaultStep, 0, STEPS.length - 1) : 3;
  const [mode, setMode] = useState<SecurityMode>("honest");
  const [step, setStep] = useState<number>(initStep);
  const [playing, setPlaying] = useState<boolean>(false);

  const maxStep = STEPS.length - 1;
  const safeStep = clamp(step, 0, maxStep);
  const cur = STEPS[safeStep];
  const mitmOn = mode !== "honest";

  const ecdheAborted = mode === "mitm-ecdhe" && safeStep >= 3;
  const aeadAborted = mode === "mitm-aead" && safeStep >= 4;
  const isAborted = ecdheAborted || aeadAborted;

  useEffect(() => {
    if (!playing) return;
    if (safeStep >= maxStep) {
      setPlaying(false);
      return;
    }
    const timer = window.setInterval(() => {
      setStep((prev) => {
        if (prev + 1 >= maxStep) {
          setPlaying(false);
          return maxStep;
        }
        return prev + 1;
      });
    }, 1500);
    return () => window.clearInterval(timer);
  }, [playing, safeStep, maxStep]);

  const verdict = ecdheAborted
    ? "FATAL: decrypt_error (CertVerify)"
    : aeadAborted
      ? "FATAL: bad_record_mac (AEAD)"
      : safeStep >= 3
        ? "Authenticated · 1-RTT Verified"
        : "Negotiating ECDHE Keys";

  const liveNote =
    mode === "mitm-ecdhe" && safeStep === 0
      ? "MITM Active: Mallory intercepts Alice's ClientHello and substitutes her own ECDHE public share M = gᵐ before forwarding to bank.example."
      : mode === "mitm-ecdhe" && safeStep === 1
        ? "MITM Active: bank.example signs a transcript containing Mallory's share M, while Alice's local transcript holds her original share A — the hashes diverge!"
        : mode === "mitm-ecdhe" && safeStep === 2
          ? "MITM Active: Mallory forwards the server's CertificateVerify (or attempts a fake self-signed cert) without possessing bank.example's CA-trusted ECDSA private key."
          : ecdheAborted
            ? "TAMPER CAUGHT AT STEP 4: Alice verifies CertificateVerify against her transcript hash H(CH_A || SH_M). Signature fails (or rogue CA rejected) → TLS aborts BEFORE any HTTP request leaves Alice!"
            : mode === "mitm-aead" && safeStep === 4
              ? "TAMPER CAUGHT IN AEAD: Handshake succeeded honestly, but Mallory flipped 1 bit in the encrypted HTTP record. Server recomputes the 128-bit GCM auth tag, triggers bad_record_mac, and drops the packet!"
              : aeadAborted
                ? "Connection terminated after bad_record_mac: AEAD binds ciphertext + record sequence number + header into an unforgeable tag so active bit-flips and replays are rejected instantly."
                : cur.honestNote;

  const clientX = 112;
  const mitmX = 320;
  const serverX = 528;

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="TLS security scenario">
        {[
          { id: "honest" as const, label: "Honest 1-RTT" },
          { id: "mitm-ecdhe" as const, label: "MITM: Swap ECDHE Key" },
          { id: "mitm-aead" as const, label: "MITM: Flip Ciphertext Bit" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className="cw-tab"
            style={{ minHeight: 44 }}
            aria-selected={mode === t.id}
            onClick={() => {
              setPlaying(false);
              setMode(t.id);
              if (t.id === "mitm-ecdhe" && safeStep < 3) setStep(3);
              if (t.id === "mitm-aead" && safeStep < 4) setStep(4);
            }}
          >
            {t.id === "honest" ? <ShieldCheck size={14} aria-hidden /> : <ShieldAlert size={14} aria-hidden />}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Handshake step</span>
            <span className="cw-control-val">{safeStep + 1} / {STEPS.length} ({cur.phase})</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={0}
            max={maxStep}
            step={1}
            value={safeStep}
            aria-label="TLS 1.3 handshake step"
            onChange={(e) => {
              setPlaying(false);
              setStep(Number(e.target.value));
            }}
          />
        </div>

        <div className="cw-row" style={{ justifyContent: "flex-end" }} role="group" aria-label="Handshake playback">
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Previous step" disabled={safeStep <= 0} onClick={() => { setPlaying(false); setStep((s) => Math.max(0, s - 1)); }}>
            <SkipBack size={14} aria-hidden />
          </button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={playing} onClick={() => { if (safeStep >= maxStep) setStep(0); setPlaying((p) => !p); }}>
            {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            <span>{playing ? "Pause" : safeStep >= maxStep ? "Replay" : "Play"}</span>
          </button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Next step" disabled={safeStep >= maxStep} onClick={() => { setPlaying(false); setStep((s) => Math.min(maxStep, s + 1)); }}>
            <SkipForward size={14} aria-hidden />
          </button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset handshake" onClick={() => { setPlaying(false); setStep(0); }}>
            <RotateCcw size={14} aria-hidden />
          </button>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 282" className="cw-svg" role="img" aria-label={`TLS 1.3 sequence diagram at step ${safeStep + 1}`}>
          {/* 1-RTT latency bracket on far left */}
          <path d="M 38 68 L 28 68 L 28 220 L 38 220" fill="none" stroke="var(--cw-accent)" strokeWidth={1.4} />
          <rect x={6} y={134} width={44} height={18} rx={3} fill="var(--cw-stage-bg)" />
          <text x={28} y={146.5} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontFamily: "var(--font-mono)", fontSize: 10, fontWeight: 700 }}>
            1-RTT
          </text>

          {/* Lifelines */}
          <line x1={clientX} x2={clientX} y1={42} y2={274} stroke="var(--cw-axis)" strokeWidth={1.5} strokeDasharray="4 4" />
          <line x1={serverX} x2={serverX} y1={42} y2={274} stroke="var(--cw-axis)" strokeWidth={1.5} strokeDasharray="4 4" />
          {mitmOn && (
            <line x1={mitmX} x2={mitmX} y1={42} y2={274} stroke="var(--cw-negative)" strokeWidth={1.5} strokeDasharray="3 4" />
          )}

          {/* Actor headers (opaque) */}
          <rect x={clientX - 58} y={10} width={116} height={32} rx={6} fill="var(--card)" stroke="var(--cw-accent)" strokeWidth={1.5} />
          <text x={clientX} y={30} textAnchor="middle" className="cw-svg-label" style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 700 }}>
            Client (Alice)
          </text>

          <rect x={serverX - 66} y={10} width={132} height={32} rx={6} fill="var(--card)" stroke="var(--cw-accent)" strokeWidth={1.5} />
          <text x={serverX} y={30} textAnchor="middle" className="cw-svg-label" style={{ fill: "var(--foreground)", fontSize: 12, fontWeight: 700 }}>
            bank.example
          </text>

          {mitmOn && (
            <g>
              <rect x={mitmX - 56} y={10} width={112} height={32} rx={6} fill="color-mix(in oklab, var(--cw-negative) 18%, var(--card))" stroke="var(--cw-negative)" strokeWidth={1.6} />
              <text x={mitmX} y={30} textAnchor="middle" className="cw-svg-label" style={{ fill: "var(--cw-negative)", fontSize: 11.5, fontWeight: 700 }}>
                MITM (Mallory)
              </text>
            </g>
          )}

          {/* Render visible steps up to safeStep */}
          {STEPS.map((st, idx) => {
            if (idx > safeStep) return null;
            const isCurrent = idx === safeStep;
            const blockedAfterEcdhe = mode === "mitm-ecdhe" && idx >= 4;
            const blockedAfterAead = mode === "mitm-aead" && idx >= 5;
            const isFailRow = (mode === "mitm-ecdhe" && idx === 3) || (mode === "mitm-aead" && idx === 4);
            const isTamperedFlight = (mode === "mitm-ecdhe" && (idx === 0 || idx === 1)) || (mode === "mitm-aead" && idx === 4);

            if (blockedAfterEcdhe || blockedAfterAead) {
              return (
                <g key={st.step} opacity={isCurrent ? 1 : 0.7}>
                  <rect x={160} y={st.y - 11} width={320} height={22} rx={4} fill="color-mix(in oklab, var(--cw-negative) 14%, var(--card))" stroke="var(--cw-negative)" strokeWidth={1.2} strokeDasharray="4 3" />
                  <text x={320} y={st.y + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-negative)", fontFamily: "var(--font-mono)", fontSize: 10.5, fontWeight: 700 }}>
                    {blockedAfterEcdhe ? "BLOCKED — Aborted before HTTP data sent" : "TERMINATED — AEAD integrity violation"}
                  </text>
                </g>
              );
            }

            if (st.dir === "local-c") {
              const fail = mode === "mitm-ecdhe";
              const stroke = fail ? "var(--cw-negative)" : "var(--cw-positive)";
              const fill = fail
                ? "color-mix(in oklab, var(--cw-negative) 18%, var(--card))"
                : "color-mix(in oklab, var(--cw-positive) 16%, var(--card))";
              return (
                <g key={st.step}>
                  <rect x={60} y={st.y - 12} width={336} height={24} rx={5} fill={fill} stroke={stroke} strokeWidth={isCurrent ? 2 : 1.3} />
                  <text x={228} y={st.y + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: stroke, fontFamily: "var(--font-mono)", fontSize: 10.5, fontWeight: 700 }}>
                    {fail ? "✗ CertVerify FAIL: H_client ≠ H_server → ABORT!" : "✓ X.509 CA + CertVerify OK → HKDF App Keys"}
                  </text>
                </g>
              );
            }

            const stroke = isFailRow || isTamperedFlight
              ? "var(--cw-negative)"
              : st.encrypted
                ? "var(--cw-accent)"
                : "var(--cw-contrast)";
            const fromX = st.dir === "s2c" ? serverX - 4 : clientX + 4;
            const toX = st.dir === "s2c" ? clientX + 4 : serverX - 4;
            const labelText =
              mode === "mitm-ecdhe" && idx === 0
                ? "ClientHello: A ⇢ [Mallory swaps M = gᵐ]"
                : mode === "mitm-ecdhe" && idx === 1
                  ? "ServerHello + B [Server hashes M ≠ A]"
                  : mode === "mitm-aead" && idx === 4
                    ? "✗ {HTTP GET} [1 bit flipped] → bad_record_mac!"
                    : st.label;

            return (
              <g key={st.step} opacity={isCurrent ? 1 : 0.82}>
                <line x1={fromX} y1={st.y} x2={toX} y2={st.y} stroke={stroke} strokeWidth={isCurrent ? 2.4 : 1.7} strokeDasharray={st.encrypted ? undefined : "5 3"} />
                <polygon points={arrowHead(toX, st.y, toX > fromX)} fill={stroke} />
                {st.dir === "bi" && <polygon points={arrowHead(fromX, st.y, false)} fill={stroke} />}
                <rect x={164} y={st.y - 11} width={312} height={22} rx={4} fill="var(--card)" stroke={stroke} strokeWidth={isCurrent ? 1.5 : 1} />
                <text x={320} y={st.y + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: isFailRow || isTamperedFlight ? "var(--cw-negative)" : "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 10.5, fontWeight: isCurrent ? 700 : 500 }}>
                  {labelText}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Key schedule (<CourseMath tex={"K = g^{ab}"} />)</span>
          <span className="cw-metric-v cw-accent">{isAborted ? "Session keys zeroized" : cur.keyState}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Verification verdict</span>
          <span className={`cw-metric-v ${isAborted ? "cw-negative" : safeStep >= 3 ? "cw-positive" : "cw-contrast"}`}>
            {verdict}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Cipher &amp; Forward Secrecy</span>
          <span className="cw-metric-v" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Lock size={13} aria-hidden />
            <span>ECDHE + AES-256-GCM</span>
          </span>
        </div>
      </div>

      <p className="cw-note">{liveNote}</p>
    </div>
  );
}
