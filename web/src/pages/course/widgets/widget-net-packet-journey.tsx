import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { clamp, type WidgetProps } from "./calc-plot";

interface TopoNode {
  id: string;
  label: string;
  sub: string;
  x: number;
  maxLayer: string;
}

interface HopState {
  hop: number;
  shortLabel: string;
  title: string;
  activeNode: number;
  activeLink: number;
  packetX: number;
  depth: string;
  srcMac: string;
  dstMac: string;
  macStatus: "created" | "unchanged" | "rewritten" | "stripped";
  ttl: number;
  ttlChanged: boolean;
  note: string;
}

const NODES: TopoNode[] = [
  { id: "laptop", label: "Laptop", sub: "198.51.100.42", x: 68, maxLayer: "L1–L7" },
  { id: "switch", label: "L2 Switch", sub: "MAC table", x: 194, maxLayer: "L1–L2" },
  { id: "home-rtr", label: "Home Router", sub: "Gateway", x: 320, maxLayer: "L1–L3" },
  { id: "isp-rtr", label: "ISP Router", sub: "Core LPM", x: 446, maxLayer: "L1–L3" },
  { id: "server", label: "Web Server", sub: "93.184.216.34", x: 572, maxLayer: "L1–L7" },
];

const HOPS: HopState[] = [
  {
    hop: 1, shortLabel: "1 · Laptop", title: "Encapsulation at Laptop (Post-DHCP / ARP / DNS)",
    activeNode: 0, activeLink: -1, packetX: 68, depth: "L7 → L4 → L3 → L2",
    srcMac: "AA:11:01", dstMac: "BB:22:01", macStatus: "created", ttl: 64, ttlChanged: false,
    note: "After DNS resolves web.example → 93.184.216.34 and ARP resolves the gateway MAC, the Laptop wraps HTTP in TCP (:51420→:80), IPv4, and Ethernet targeted to the Home Router's LAN MAC (BB:22:01).",
  },
  {
    hop: 2, shortLabel: "2 · Switch", title: "L2 Switch Self-Learning Forward (Zero Header Rewrites)",
    activeNode: 1, activeLink: 0, packetX: 194, depth: "L1–L2 only",
    srcMac: "AA:11:01", dstMac: "BB:22:01", macStatus: "unchanged", ttl: 64, ttlChanged: false,
    note: "The L2 Switch records AA:11:01 on Port 1 and forwards dst MAC BB:22:01 out Port 4. Because switches stop at Layer 2, neither MAC addresses nor IPv4 TTL change!",
  },
  {
    hop: 3, shortLabel: "3 · Home Rtr", title: "Home Router L3 Forwarding & First L2 MAC Rewrite",
    activeNode: 2, activeLink: 1, packetX: 320, depth: "L1–L3 (TTL −1)",
    srcMac: "BB:22:FF", dstMac: "CC:33:01", macStatus: "rewritten", ttl: 63, ttlChanged: true,
    note: "The Home Router strips the LAN Ethernet header, checks IPv4 destination 93.184.216.34, decrements TTL 64→63, and builds a brand-new L2 frame (BB:22:FF → CC:33:01) for the ISP link. IPv4 endpoints stay unchanged!",
  },
  {
    hop: 4, shortLabel: "4 · ISP Rtr", title: "ISP Core Router LPM Lookup & Second L2 MAC Rewrite",
    activeNode: 3, activeLink: 2, packetX: 446, depth: "L1–L3 (TTL −1)",
    srcMac: "CC:33:FF", dstMac: "DD:44:01", macStatus: "rewritten", ttl: 62, ttlChanged: true,
    note: "The ISP Router matches 93.184.216.0/24 via LPM, decrements TTL 63→62, and rewrites L2 MACs again (CC:33:FF → DD:44:01) for the datacenter link while preserving L3 IPv4 and L4 TCP end-to-end.",
  },
  {
    hop: 5, shortLabel: "5 · Delivery", title: "Datacenter Wire Frame Arrival at Server NIC",
    activeNode: 4, activeLink: 3, packetX: 509, depth: "L1–L2 wire frame",
    srcMac: "CC:33:FF", dstMac: "DD:44:01", macStatus: "unchanged", ttl: 62, ttlChanged: false,
    note: "The frame crosses the final Ethernet segment with the ISP Router's egress MAC and the Web Server's NIC MAC (DD:44:01); the original IPv4 source/destination and TCP ports arrive completely intact.",
  },
  {
    hop: 6, shortLabel: "6 · Server", title: "Web Server Decapsulation (L2 → L3 → L4 → L7)",
    activeNode: 4, activeLink: 3, packetX: 572, depth: "L2 → L3 → L4 → L7",
    srcMac: "Stripped", dstMac: "DD:44:01 ✓", macStatus: "stripped", ttl: 62, ttlChanged: false,
    note: "The Web Server NIC verifies MAC DD:44:01 and strips L2; IP checks 93.184.216.34 and strips L3; TCP demultiplexes the 4-tuple socket (:80) and hands GET /index.html to the HTTP daemon.",
  },
];

const NODE_TO_HOP = [0, 1, 2, 3, 5];

export function NetPacketJourneyLabWidget({ config }: WidgetProps) {
  const initHop = typeof config?.defaultStep === "number" ? clamp(config.defaultStep, 0, HOPS.length - 1) : 2;
  const [step, setStep] = useState<number>(initHop);
  const [playing, setPlaying] = useState<boolean>(false);

  const maxStep = HOPS.length - 1;
  const safeStep = clamp(step, 0, maxStep);
  const cur = HOPS[safeStep];

  useEffect(() => {
    if (!playing) return;
    if (safeStep >= maxStep) { setPlaying(false); return; }
    const timer = window.setInterval(() => {
      setStep((prev) => {
        if (prev + 1 >= maxStep) { setPlaying(false); return maxStep; }
        return prev + 1;
      });
    }, 1450);
    return () => window.clearInterval(timer);
  }, [playing, safeStep, maxStep]);

  const macHighlight = cur.macStatus === "rewritten";
  const macBadge =
    cur.macStatus === "rewritten" ? "REWRITTEN" : cur.macStatus === "created" ? "ARP BUILT" : cur.macStatus === "stripped" ? "STRIPPED" : "UNCHANGED";

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-row" role="group" aria-label="Select packet journey hop">
          {HOPS.map((h, idx) => (
            <button key={h.hop} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={idx === safeStep} onClick={() => { setPlaying(false); setStep(idx); }}>
              {h.shortLabel}
            </button>
          ))}
        </div>

        <div className="cw-row" role="group" aria-label="Journey playback controls">
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Previous hop" disabled={safeStep <= 0} onClick={() => { setPlaying(false); setStep((s) => Math.max(0, s - 1)); }}>
            <SkipBack size={14} aria-hidden />
          </button>
          <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={playing} onClick={() => { if (safeStep >= maxStep) setStep(0); setPlaying((p) => !p); }}>
            {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            <span>{playing ? "Pause" : safeStep >= maxStep ? "Replay" : "Play"}</span>
          </button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Next hop" disabled={safeStep >= maxStep} onClick={() => { setPlaying(false); setStep((s) => Math.min(maxStep, s + 1)); }}>
            <SkipForward size={14} aria-hidden />
          </button>
          <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} aria-label="Reset journey" onClick={() => { setPlaying(false); setStep(0); }}>
            <RotateCcw size={14} aria-hidden />
          </button>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 640 264" className="cw-svg" role="img" aria-label={`5-layer packet state at hop ${cur.hop}: ${cur.title}`}>
          {[0, 1, 2, 3].map((linkIdx) => {
            const passed = linkIdx <= cur.activeLink;
            const active = linkIdx === cur.activeLink;
            return (
              <line key={linkIdx} x1={NODES[linkIdx].x + 46} x2={NODES[linkIdx + 1].x - 46} y1={52} y2={52} stroke={active ? "var(--cw-contrast)" : passed ? "var(--cw-accent)" : "var(--cw-axis)"} strokeWidth={active ? 3 : passed ? 2.2 : 1.5} />
            );
          })}

          {NODES.map((n, idx) => {
            const isCurrent = idx === cur.activeNode && safeStep !== 4;
            const isVisited = idx < cur.activeNode || (safeStep === 4 && idx <= 3);
            const fill = isCurrent ? "var(--cw-accent)" : isVisited ? "color-mix(in oklab, var(--cw-accent) 16%, var(--card))" : "var(--card)";
            const stroke = isCurrent || isVisited ? "var(--cw-accent)" : "var(--cw-axis)";
            return (
              <g
                key={n.id}
                role="button"
                tabIndex={0}
                aria-label={`Jump to ${n.label} (${n.maxLayer})`}
                style={{ cursor: "pointer" }}
                onClick={() => { setPlaying(false); setStep(NODE_TO_HOP[idx]); }}
                onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setPlaying(false); setStep(NODE_TO_HOP[idx]); } }}
              >
                <rect x={n.x - 46} y={28} width={92} height={48} rx={6} fill={fill} stroke={stroke} strokeWidth={isCurrent ? 2 : 1.3} />
                <text x={n.x} y={48} textAnchor="middle" className="cw-svg-label" style={{ fill: isCurrent ? "var(--card)" : "var(--foreground)", fontSize: 12, fontWeight: 700 }}>{n.label}</text>
                <text x={n.x} y={64} textAnchor="middle" className="cw-svg-tag" style={{ fill: isCurrent ? "var(--card)" : "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 9.5 }}>{n.sub}</text>
                <rect x={n.x - 24} y={81} width={48} height={15} rx={3} fill="var(--cw-stage-bg)" stroke="var(--cw-hairline)" strokeWidth={1} />
                <text x={n.x} y={91.5} textAnchor="middle" className="cw-svg-tag" style={{ fill: isCurrent ? "var(--cw-accent)" : "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 9.5, fontWeight: 600 }}>{n.maxLayer}</text>
              </g>
            );
          })}

          <line x1={cur.packetX} x2={cur.packetX} y1={104} y2={128} stroke="var(--cw-contrast)" strokeWidth={1.6} strokeDasharray="3 3" />
          <circle cx={cur.packetX} cy={104} r={6} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={2} />

          {/* Live 5-Layer Wire Frame Inspector */}
          <rect x={14} y={128} width={612} height={124} rx={8} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1.2} />
          <text x={26} y={146} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>
            Hop {cur.hop}/6 · {cur.title}
          </text>

          {/* L2 Ethernet */}
          <rect x={24} y={156} width={158} height={84} rx={5} fill={macHighlight ? "color-mix(in oklab, var(--cw-contrast) 16%, var(--card))" : "var(--cw-stage-bg)"} stroke={macHighlight ? "var(--cw-contrast)" : "var(--cw-axis)"} strokeWidth={macHighlight ? 2 : 1.2} />
          <text x={33} y={173} className="cw-svg-tag" style={{ fill: macHighlight ? "var(--cw-contrast)" : "var(--foreground)", fontSize: 10.5, fontWeight: 700 }}>L2 ETHERNET</text>
          <text x={33} y={191} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 10.5 }}>Src: {cur.srcMac}</text>
          <text x={33} y={207} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 10.5 }}>Dst: {cur.dstMac}</text>
          <rect x={33} y={216} width={86} height={16} rx={3} fill={macHighlight ? "var(--cw-contrast)" : "var(--cw-axis)"} />
          <text x={76} y={227.5} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--card)", fontSize: 9.5, fontWeight: 700 }}>{macBadge}</text>

          {/* L3 IPv4 */}
          <rect x={188} y={156} width={176} height={84} rx={5} fill="color-mix(in oklab, var(--cw-accent) 13%, var(--card))" stroke="var(--cw-accent)" strokeWidth={1.6} />
          <text x={197} y={173} className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 10.5, fontWeight: 700 }}>L3 IPv4 (END-TO-END)</text>
          <text x={197} y={191} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 10.5 }}>Src: 198.51.100.42</text>
          <text x={197} y={207} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 10.5 }}>Dst: 93.184.216.34</text>
          <rect x={197} y={216} width={66} height={16} rx={3} fill={cur.ttlChanged ? "var(--cw-contrast)" : "var(--cw-accent)"} />
          <text x={230} y={227.5} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--card)", fontFamily: "var(--font-mono)", fontSize: 9.5, fontWeight: 700 }}>TTL = {cur.ttl}</text>
          <text x={270} y={227.5} className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 9.5, fontWeight: 600 }}>IPs preserved</text>

          {/* L4 TCP */}
          <rect x={370} y={156} width={116} height={84} rx={5} fill="var(--cw-stage-bg)" stroke="var(--cw-axis)" strokeWidth={1.2} />
          <text x={379} y={173} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontSize: 10.5, fontWeight: 700 }}>L4 TCP</text>
          <text x={379} y={191} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 10.5 }}>Src :51420</text>
          <text x={379} y={207} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 10.5 }}>Dst :80</text>
          <text x={379} y={227} className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontSize: 9.5, fontWeight: 600 }}>End-to-end</text>

          {/* L7 HTTP */}
          <rect x={492} y={156} width={124} height={84} rx={5} fill="var(--cw-stage-bg)" stroke="var(--cw-axis)" strokeWidth={1.2} />
          <text x={501} y={173} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontSize: 10.5, fontWeight: 700 }}>L7 HTTP</text>
          <text x={501} y={191} className="cw-svg-tag" style={{ fill: "var(--foreground)", fontFamily: "var(--font-mono)", fontSize: 10 }}>GET /index.html</text>
          <text x={501} y={207} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontFamily: "var(--font-mono)", fontSize: 9.5 }}>Host: web.example</text>
          <text x={501} y={227} className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontSize: 9.5, fontWeight: 600 }}>App payload</text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Active layer depth</span>
          <span className="cw-metric-v cw-accent">{cur.depth}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">L2 MAC (hop-by-hop)</span>
          <span className={`cw-metric-v ${macHighlight ? "cw-contrast" : ""}`} style={{ fontFamily: "var(--font-mono)" }}>
            {cur.srcMac} → {cur.dstMac}
          </span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">L3 IPv4 (end-to-end)</span>
          <span className="cw-metric-v cw-positive" style={{ fontFamily: "var(--font-mono)" }}>198.51.100.42 → 93.184.216.34</span>
        </div>
      </div>

      <p className="cw-note">{cur.note}</p>
    </div>
  );
}
